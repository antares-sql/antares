import { SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';
import { canAlterType } from 'common/libs/schemaDiff/firebirdTypes';
import { isSymbol, isWord, tokenize } from 'common/libs/schemaDiff/tokens';

import { asComments, ColumnChange, MigrationInput, MigrationStatement, MigrationWriter, ObjectWork, riskComments, TableWork, words } from '../../core/MigrationWriter';
import { FirebirdDialect } from './FirebirdDialect';

const NEW_COLUMN = 'ANTARES_NEW_COLUMN';
const MODULES = ['procedure', 'trigger'];

interface DomainParts {
   type: string;
   default?: string;
   notNull: boolean;
   check?: string;
}

/** `VARCHAR(20) DEFAULT 'x' NOT NULL CHECK (VALUE <> '')`, as the snapshot has it */
export function parseDomain (definition: string): DomainParts {
   const tokens = tokenize(definition, 'firebird').filter(({ type }) => type !== 'comment');
   let depth = 0;
   const outside = tokens.filter(token => {
      if (isSymbol(token, ')')) depth--;
      const isOutside = depth === 0;
      if (isSymbol(token, '(')) depth++;
      return isOutside;
   });
   const start = (index: number) => index < 0 ? definition.length : outside[index].start;
   const checkAt = outside.findIndex(token => isWord(token, 'check'));
   const last = outside.slice(0, checkAt < 0 ? undefined : checkAt);
   const notNull = isWord(last[last.length - 2], 'not') && isWord(last[last.length - 1], 'null');
   const notNullAt = notNull ? last[last.length - 2].start : start(checkAt);
   const defaultAt = last.findIndex(token => isWord(token, 'default') || isSymbol(token, '='));
   const type = definition.slice(0, Math.min(start(defaultAt), notNullAt)).trim();
   return {
      type,
      notNull,
      ...(defaultAt < 0 ? {} : { default: definition.slice(outside[defaultAt].end, notNullAt).trim() }),
      ...(checkAt < 0 ? {} : { check: definition.slice(outside[checkAt].end).trim() })
   };
}

/**
 * Script for Firebird, where every statement is final. ALTER COLUMN changes only a few types: for the others the values are
 * copied in a new column, that takes the place of the old one. Nothing that uses a column can stay while its name changes or it
 * goes away.
 */
export class FirebirdMigrationWriter extends MigrationWriter {
   protected readonly _rebuildsGenerated = 'changed';

   constructor (input: MigrationInput) {
      super(input, new FirebirdDialect());
   }

   /** There are no schemas */
   protected _ref (name: string) {
      return this._id(name);
   }

   // What has to step aside

   protected _isDisturbed ({ before, after, oldName }: ColumnChange) {
      return oldName !== after.name || before.type !== after.type || !canAlterType(before, after) || !before.generated !== !after.generated;
   }

   protected _isReplacedColumn (before: SnapshotColumn, after: SnapshotColumn) {
      return !!after.generated && (before.generated?.expression !== after.generated.expression || before.type !== after.type || (before.charset ?? '') !== (after.charset ?? ''));
   }

   /** Its values go in a new column */
   private _isCopied ({ before, after, isReplaced, isRetyped }: ColumnChange) {
      return !isReplaced && !after.generated && (!!isRetyped || !!before.generated || !canAlterType(before, after));
   }

   private _uncomputed ({ changed }: TableWork) {
      return changed.filter(({ before, after, isReplaced }) => !isReplaced && before.generated && !after.generated);
   }

   protected _stepsAside (item: SnapshotIndex | SnapshotCheck, { changed }: TableWork) {
      if ('parts' in item && item.isConstraint) return true;
      const copied = changed.filter(change => this._isCopied(change)).map(({ after }) => this._fold(after.name));
      const names = 'parts' in item
         ? [...item.parts.flatMap(({ column, expression }) => column === undefined ? [...this._names(expression).all] : [this._fold(column)]), ...this._names(item.where ?? '').all]
         : [...this._names(item.clause).all];
      return names.some(name => copied.includes(name));
   }

   protected _foreignStepsAside () {
      return false;
   }

   protected _holdsWhatItUses ({ type }: SnapshotObject) {
      return ['view', ...MODULES].includes(type);
   }

   /** The code only looks for its columns, it doesn't mind their type */
   protected _isInTheWay ({ type }: SnapshotObject, change: ColumnChange) {
      return type === 'view' || change.isReplaced || change.oldName !== change.after.name || this._isCopied(change);
   }

   protected _replacedTypes () {
      return this._objects.filter(({ type, object, before, after }) => type === 'domain' && object && before && after && parseDomain(before.definition).type !== parseDomain(after.definition).type)
         .map(({ after }) => after.name);
   }

   /** A view that loses a column can be in use, as a procedure with other parameters: what uses them steps aside too */
   protected _isReplacedObject (before: SnapshotObject, after: SnapshotObject) {
      const parameters = ({ definition }: SnapshotObject) => definition.split('\n', 1)[0];
      return before.definition !== after.definition && (before.type === 'view' || (before.type === 'procedure' && parameters(before) !== parameters(after)));
   }

   /** The code too is compiled when it's created */
   protected _namesToCreate ({ definition }: SnapshotObject) {
      return this._names(definition).objects;
   }

   // Objects

   private _comment (kind: string, ref: string, comment: string | undefined): MigrationStatement {
      return { sql: `COMMENT ON ${kind} ${ref} IS ${comment ? this._str(comment) : 'NULL'}` };
   }

   protected _dropObject ({ type, before }: ObjectWork) {
      return [`DROP ${type.toUpperCase()} ${this._ref(before.name)}`];
   }

   private _alterDomain (name: string, before: DomainParts, after: DomainParts) {
      const actions = [
         (before.default ?? '') !== (after.default ?? '') && (after.default === undefined ? 'DROP DEFAULT' : `SET DEFAULT ${after.default}`),
         before.notNull !== after.notNull && `${after.notNull ? 'SET' : 'DROP'} NOT NULL`,
         before.check !== after.check && before.check && 'DROP CONSTRAINT',
         before.check !== after.check && after.check && `ADD CHECK ${after.check}`
      ];
      return actions.filter(Boolean).map(action => `ALTER DOMAIN ${this._ref(name)} ${action}`);
   }

   protected _writeObject ({ before, after, isReplaced }: ObjectWork): MigrationStatement[] {
      const { type, name, table, definition, comment, properties = {} } = after;
      const ref = this._ref(name);
      const isKept = before && !isReplaced;
      const isSame = isKept && before.definition === definition && ['state', 'security'].every(property => (before.properties?.[property] ?? '') === (properties[property] ?? ''));
      const security = properties.security && `SQL SECURITY ${properties.security}`;
      const isNew = !isKept || this._replacedTypes().includes(name);
      const comments = (isNew ? comment : (comment ?? '') !== (before.comment ?? '')) ? [this._comment(type.toUpperCase(), ref, comment)] : [];
      if (isSame) return comments;
      const statements = (): string[] => {
         switch (type) {
            case 'domain':
               if (isKept && !isNew) return this._alterDomain(name, parseDomain(before.definition), parseDomain(definition));
               return [...(isKept ? [`ALTER DOMAIN ${ref} TO ${this._id(this._oldTypeName(name))}`] : []), `CREATE DOMAIN ${ref} AS ${definition}`];
            case 'sequence': return [isKept ? `ALTER SEQUENCE ${ref} ${definition.replace(/^START WITH \S+ /, '')}` : `CREATE SEQUENCE ${ref} ${definition}`];
            case 'trigger': {
               const [, event, body] = /^(.*?)\n(.*)$/s.exec(definition);
               return [
                  // CREATE OR ALTER leaves the one it had
                  ...(isKept && before.properties?.security && !security ? [`ALTER TRIGGER ${ref} DROP SQL SECURITY`] : []),
                  `${words(`CREATE OR ALTER TRIGGER ${ref}`, table && `FOR ${this._ref(table)}`, properties.state ? 'INACTIVE' : 'ACTIVE', event, security)}\n${body}`
               ];
            }
            case 'procedure': {
               const [, parameters, body] = /^(.*?) AS\n(.*)$/s.exec(definition);
               return [`${words(`CREATE OR ALTER PROCEDURE ${ref}`, parameters, security)} AS\n${body}`];
            }
            default: return [`CREATE OR ALTER ${type.toUpperCase()} ${ref} ${definition}`];
         }
      };
      return [...statements().map(sql => ({ sql, isModule: MODULES.includes(type) })), ...comments];
   }

   // Constraints and indexes

   private _alter (table: string, action: string) {
      return `ALTER TABLE ${this._ref(table)} ${action}`;
   }

   private _named (name: string) {
      return name && `CONSTRAINT ${this._id(name)}`;
   }

   protected _dropForeign (table: string, { name }: SnapshotForeign) {
      return [this._alter(table, `DROP CONSTRAINT ${this._id(name)}`)];
   }

   protected _addForeign (table: string, { name, columns, refTable, refColumns, onUpdate, onDelete }: SnapshotForeign) {
      return [this._alter(table, words(
         'ADD', this._named(name), `FOREIGN KEY (${this._ids(columns)}) REFERENCES ${this._ref(refTable)} (${this._ids(refColumns)})`,
         onUpdate !== 'NO ACTION' && `ON UPDATE ${onUpdate}`, onDelete !== 'NO ACTION' && `ON DELETE ${onDelete}`
      ))];
   }

   protected _dropChecks (table: string, checks: SnapshotCheck[]) {
      return checks.map(({ name }) => this._alter(table, `DROP CONSTRAINT ${this._id(name)}`));
   }

   protected _dropIndexes (table: string, indexes: SnapshotIndex[]) {
      return indexes.map(({ name, isConstraint }) => isConstraint ? this._alter(table, `DROP CONSTRAINT ${this._id(name)}`) : `DROP INDEX ${this._ref(name)}`);
   }

   private _check ({ name, clause }: SnapshotCheck) {
      return words(this._named(name), `CHECK ${clause}`);
   }

   private _keyConstraint (table: string, { name, type, parts, method }: SnapshotIndex) {
      const columns = parts.map(({ column }) => column);
      return words(
         this._named(name), type === 'PRIMARY' ? 'PRIMARY KEY' : 'UNIQUE', `(${this._ids(columns)})`,
         // The direction is of its index, that must have a name to have one
         method === 'DESCENDING' && `USING DESCENDING INDEX ${this._id(name || `${type === 'PRIMARY' ? 'PK' : 'UQ'}_${[table, ...columns].join('_')}`.slice(0, 31))}`
      );
   }

   private _createIndex (table: string, { name, type, parts, method, where, extra }: SnapshotIndex) {
      const [{ expression }] = parts;
      return [
         words(
            'CREATE', type === 'UNIQUE' && 'UNIQUE', method === 'DESCENDING' && 'DESCENDING', `INDEX ${this._ref(name)} ON ${this._ref(table)}`,
            expression === undefined ? `(${this._ids(parts.map(({ column }) => column))})` : `COMPUTED BY ${expression}`, where && `WHERE ${where}`
         ),
         ...(extra ? [`ALTER INDEX ${this._ref(name)} INACTIVE`] : [])
      ];
   }

   // Tables

   private _type ({ type, charset }: SnapshotColumn) {
      return words(type, charset && `CHARACTER SET ${charset}`);
   }

   private _column (column: SnapshotColumn) {
      const { name, nullable, default: value, autoIncrement, generated, collation } = column;
      // Only a type that comes from the expression has a collation, and there is no way to write one here
      if (generated) return words(this._id(name), !collation && this._type(column), `COMPUTED BY ${generated.expression}`);
      return words(
         this._id(name), this._type(column), autoIncrement && `GENERATED ${autoIncrement.replace(/INCREMENT (\S+)$/, '(INCREMENT $1)')}`, value !== undefined && `DEFAULT ${value}`,
         !nullable && 'NOT NULL', collation && `COLLATE ${collation}`
      );
   }

   private _columnComment (table: string, { name, comment }: SnapshotColumn) {
      return this._comment('COLUMN', `${this._ref(table)}.${this._id(name)}`, comment);
   }

   protected _createTable ({ name, columns, indexes, checks, comment, properties = {} }: SnapshotTable) {
      const lines = [
         ...columns.map(column => this._column(column)),
         ...indexes.filter(({ isConstraint }) => isConstraint).map(index => this._keyConstraint(name, index)),
         ...checks.map(check => this._check(check))
      ];
      return [
         words(
            'CREATE', properties.temporary && 'GLOBAL TEMPORARY', `TABLE ${this._ref(name)}`, properties.externalFile && `EXTERNAL FILE ${this._str(properties.externalFile)}`,
            `(\n   ${lines.join(',\n   ')}\n)`, [properties.temporary && `ON COMMIT ${properties.temporary}`, properties.security && `SQL SECURITY ${properties.security}`].filter(Boolean).join(', ')
         ),
         ...indexes.filter(({ isConstraint }) => !isConstraint).flatMap(index => this._createIndex(name, index)),
         ...(comment ? [this._comment('TABLE', this._ref(name), comment).sql] : []),
         ...columns.filter(column => column.comment).map(column => this._columnComment(name, column).sql)
      ];
   }

   /** Never asked: it can't be done */
   protected _renameTable (from: string, to: string): string {
      throw new Error(`Firebird can't change the name of a table: ${from}, ${to}`);
   }

   protected _renameColumn ({ name }: TableWork, { oldName, after }: ColumnChange) {
      return this._alter(name, `ALTER COLUMN ${this._id(oldName)} TO ${this._id(after.name)}`);
   }

   /** The values of a computed column are of the columns as they are now, with their names of before */
   protected _renameStatements () {
      return [
         ...this._tables.flatMap(work => this._uncomputed(work).flatMap(change => this._copyColumn(work, change, change.oldName))),
         ...super._renameStatements()
      ];
   }

   private _update (sql: string, risks: MigrationStatement['risks'] = []): MigrationStatement[] {
      return [{ sql, risks }, { sql: 'COMMIT' }];
   }

   private _copyColumn ({ name: table, before }: TableWork, change: ColumnChange, name = change.after.name): MigrationStatement[] {
      const { after } = change;
      let copy = NEW_COLUMN;
      for (let i = 2; before.columns.some(column => column.name === copy); i++) copy = `${NEW_COLUMN}_${i}`;
      return [
         { sql: this._alter(table, `ADD ${this._column({ ...after, name: copy, nullable: true })}`) },
         ...this._update(`UPDATE ${this._ref(table)} SET ${this._id(copy)} = CAST(${this._id(name)} AS ${this._type(after)})`, this._riskOf(change, table)),
         { sql: this._alter(table, `DROP ${this._id(name)}`) },
         { sql: this._alter(table, `ALTER COLUMN ${this._id(copy)} TO ${this._id(name)}`) },
         ...(after.nullable ? [] : [{ sql: this._alter(table, `ALTER COLUMN ${this._id(name)} SET NOT NULL`) }]),
         ...(after.comment ? [this._columnComment(table, { ...after, name })] : [])
      ];
   }

   private _changeColumn (work: TableWork, change: ColumnChange): MigrationStatement[] {
      const { before, after } = change;
      if (this._isCopied(change)) return this._copyColumn(work, change);
      const column = `ALTER COLUMN ${this._id(after.name)}`;
      const statements = [
         before.type !== after.type && `${column} TYPE ${this._type(after)}`,
         (before.default ?? '') !== (after.default ?? '') && `${column} ${after.default === undefined ? 'DROP DEFAULT' : `SET DEFAULT ${after.default}`}`,
         before.nullable !== after.nullable && `${column} ${after.nullable ? 'DROP' : 'SET'} NOT NULL`
      ].filter(Boolean).map((action): MigrationStatement => ({ sql: this._alter(work.name, action as string) }));
      if (statements.length) statements[statements.length - 1].risks = this._riskOf(change, work.name);
      return [...statements, ...((before.comment ?? '') === (after.comment ?? '') ? [] : [this._columnComment(work.name, after)])];
   }

   protected _alterTable (work: TableWork): MigrationStatement[] {
      const { name, source, added, changed, addIndexes, addChecks, properties, risks } = work;
      const commentOf = (column: SnapshotColumn) => column.comment ? [this._columnComment(name, column)] : [];
      const add = (column: SnapshotColumn, more: Partial<MigrationStatement> = {}): MigrationStatement[] => [{ sql: this._alter(name, `ADD ${this._column(column)}`), ...more }, ...commentOf(column)];
      const riskOf = (item: SnapshotIndex | SnapshotCheck) => risks.has(item) ? [risks.get(item)] : [];
      const uncomputed = this._uncomputed(work);
      const statements = [
         ...changed.filter(change => !change.isReplaced && !uncomputed.includes(change)).flatMap(change => this._changeColumn(work, change)),
         ...added.filter(({ column }) => !column.generated).flatMap(item => {
            const { column, fill } = item;
            if (!fill || !('value' in fill)) return add(column, { risks: this._addedRisks([item], name) });
            return [
               ...add({ ...column, nullable: true }),
               ...this._update(this._fillStatement(name, item)),
               ...(column.nullable ? [] : [{ sql: this._alter(name, `ALTER COLUMN ${this._id(column.name)} SET NOT NULL`) }])
            ];
         }),
         ...this._sortComputed([...changed.filter(({ isReplaced }) => isReplaced).map(({ after }) => after), ...added.map(({ column }) => column).filter(({ generated }) => generated)]).flatMap(column => {
            const change = changed.find(({ after }) => after === column);
            // The computed ones were dropped before the other changes
            const isThere = change && !change.before.generated;
            return [...(isThere ? [{ sql: this._alter(name, `DROP ${this._id(column.name)}`), risks: this._riskOf(change, name) }] : []), ...add(column)];
         }),
         ...addIndexes.flatMap((index): MigrationStatement[] => {
            const [first, ...others] = index.isConstraint ? [this._alter(name, `ADD ${this._keyConstraint(name, index)}`)] : this._createIndex(name, index);
            return [{ sql: first, risks: riskOf(index) }, ...others.map(sql => ({ sql }))];
         }),
         ...addChecks.map((check): MigrationStatement => ({ sql: this._alter(name, `ADD ${this._check(check)}`), risks: riskOf(check) }))
      ];
      if (properties.some(property => property.name === 'security')) {
         const security = source.properties?.security;
         statements.push({ sql: this._alter(name, security ? `ALTER SQL SECURITY ${security}` : 'DROP SQL SECURITY') });
      }
      if (properties.some(property => property.name === 'comment')) statements.push(this._comment('TABLE', this._ref(name), source.comment));
      return [...statements, ...this._moveColumns(work)];
   }

   /** One can use another */
   private _sortComputed (columns: SnapshotColumn[]) {
      const sorted: SnapshotColumn[] = [];
      const visit = (column: SnapshotColumn, path: SnapshotColumn[]) => {
         if (sorted.includes(column) || path.includes(column)) return;
         const names = this._names(column.generated.expression).all;
         columns.filter(other => other !== column && names.has(this._fold(other.name))).forEach(other => visit(other, [...path, column]));
         sorted.push(column);
      };
      columns.forEach(column => visit(column, []));
      return sorted;
   }

   /** The new columns are at the end, also the ones that take the place of others. The ones to remove are still there */
   private _moveColumns (work: TableWork): MigrationStatement[] {
      const { name, before, added, changed, removed, properties } = work;
      const isLast = (change: ColumnChange) => change.isReplaced || this._isCopied(change);
      if (!added.length && !changed.some(isLast) && !properties.some(property => property.name === 'columnOrder')) return [];
      const moved = [...this._uncomputed(work), ...changed.filter(change => this._isCopied(change) && !change.before.generated)].map(({ after }) => after.name);
      const computed = this._sortComputed([...changed.filter(({ isReplaced }) => isReplaced).map(({ after }) => after), ...added.map(({ column }) => column).filter(({ generated }) => generated)]);
      const last = [...moved, ...added.map(({ column }) => column).filter(({ generated }) => !generated).map(column => column.name), ...computed.map(column => column.name)];
      const current = [...before.columns.map(column => column.name).filter(column => !last.includes(column)), ...last];
      const removedNames = removed.map(({ column }) => column.name).filter(column => current.includes(column));
      const wanted = [...this._finalTable(work).columns.map(column => column.name), ...removedNames];
      return wanted.flatMap((column, i) => {
         if (current[i] === column) return [];
         current.splice(current.indexOf(column), 1);
         current.splice(i, 0, column);
         return [{ sql: this._alter(name, `ALTER COLUMN ${this._id(column)} POSITION ${i + 1}`) }];
      });
   }

   protected _dropColumns (name: string, removed: TableWork['removed']): MigrationStatement[] {
      return removed.map(({ change, column }) => ({ sql: this._alter(name, `DROP ${this._id(column.name)}`), risks: this._riskOf({ change, after: column }, name) }));
   }

   // Script

   protected _last () {
      return this._replacedTypes().map((name): MigrationStatement => ({ sql: `DROP DOMAIN ${this._ref(this._oldTypeName(name))}` }));
   }

   protected _noteReplaced () {
      super._noteReplaced();
      this.notes.push('Every statement is final: if one fails, the ones before it stay. Compare the schemas again to see what is left');
      this.notes.push('Outside Antares, run it with: isql -bail -ch UTF8 -i <file> <database>');
   }

   script (comments: string[]) {
      const { statements } = this;
      const lines: string[] = [];
      let end = ';';
      const terminate = (wanted: string) => {
         if (end !== wanted) lines.push(`SET TERM ${wanted} ${end}`);
         end = wanted;
      };
      for (const statement of statements) {
         terminate(statement.isModule ? ['^', '!!', '@@@'].find(mark => !statement.sql.includes(mark)) ?? '^^^^' : ';');
         lines.push(`${riskComments(statement)}${statement.sql}${end === ';' ? '' : '\n'}${end}`);
      }
      terminate(';');
      return [asComments([...comments, ...this.notes]), ...lines].join('\n\n') + '\n';
   }
}
