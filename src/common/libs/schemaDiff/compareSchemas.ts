import { ClientCode } from 'common/interfaces/antares';
import {
   DiffChange, DiffItem, DiffObject, DiffOptions, DiffProperty, DiffRename, DiffRisk, DiffRiskReason, SchemaDiff, SchemaSnapshot, SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex,
   SnapshotObject, SnapshotObjectType, SnapshotTable
} from 'common/interfaces/schemaDiff';

import { canonicalDefault, canonicalExpression, canonicalText, canonicalType, isGeneratedName, TextContext } from './normalize';
import { applyRenames, RenamedSnapshot } from './renames';
import { Risk, typeRisk } from './typeRisk';

export const DEFAULT_DIFF_OPTIONS: DiffOptions = { columnOrder: false, comments: false, collation: false, definer: false, tableOptions: false };

/** The order they are created in: types before what uses them */
const OBJECT_TYPES: SnapshotObjectType[] = ['type', 'domain', 'sequence', 'exception', 'function', 'procedure', 'aggregate', 'view', 'materializedView', 'trigger', 'scheduler', 'synonym'];

const isMySQL = (client: ClientCode) => client === 'mysql' || client === 'maria';

/** MySQL and MariaDB are compared with each other, any other engine only with itself */
export const areComparable = (a: ClientCode, b: ClientCode) => a === b || (isMySQL(a) && isMySQL(b));

interface Pair<T> { source?: T; target?: T }

/** Pairs in the order of the source, then what is only in the destination. Each of `keys` is tried on what the ones before left alone */
function pairUp<T> (sources: T[], targets: T[], ...keys: ((item: T, isTarget: boolean) => string | null)[]): Pair<T>[] {
   const matches = new Map<T, T>();
   const free = new Set(targets);
   for (const keyOf of keys) {
      const byKey = new Map<string, T[]>();
      for (const target of free) {
         const key = keyOf(target, true);
         if (key !== null) byKey.set(key, [...byKey.get(key) ?? [], target]);
      }
      for (const source of sources) {
         if (matches.has(source)) continue;
         const key = keyOf(source, false);
         const target = key === null ? undefined : byKey.get(key)?.shift();
         if (!target) continue;
         matches.set(source, target);
         free.delete(target);
      }
   }
   return [...sources.map(source => ({ source, target: matches.get(source) })), ...[...free].map(target => ({ target }))];
}

const present = <T>(source?: T, target?: T): Pair<T> => ({ ...(source ? { source } : {}), ...(target ? { target } : {}) });

const RISKS: DiffRisk[] = ['safe', 'mayFail', 'losesData'];

function worst (risks: (Risk | null | undefined)[]): { risk: DiffRisk; reasons: DiffRiskReason[] } {
   const found = risks.filter(Boolean);
   return {
      risk: RISKS[Math.max(0, ...found.map(({ risk }) => RISKS.indexOf(risk)))],
      reasons: [...new Set(found.map(({ reason }) => reason))]
   };
}

const mayFail = (reason: DiffRiskReason): Risk => ({ risk: 'mayFail', reason });
const losesData = (reason: DiffRiskReason): Risk => ({ risk: 'losesData', reason });

/** Columns of MariaDB declared as JSON: a text with a check that the server adds */
export function withJsonType (table: SnapshotTable, client: ClientCode): SnapshotTable {
   if (client !== 'maria') return table;
   const jsonChecks = new Map(table.columns
      .filter(({ type }) => /^longtext$/i.test(type))
      .map(({ name }) => [`json_valid(${name})`.toLowerCase(), name]));
   const isJson = ({ clause }: SnapshotCheck) => jsonChecks.get(clause.replace(/[`\s]/g, '').toLowerCase());
   const names = table.checks.map(isJson).filter(Boolean);
   if (!names.length) return table;
   return {
      ...table,
      columns: table.columns.map(column => names.includes(column.name) ? { ...column, type: 'json', charset: undefined, collation: undefined } : column),
      checks: table.checks.filter(check => !isJson(check))
   };
}

/**
 * Compares two snapshots: what has to change in `target` to have the structure of `source`. It reads and writes nothing.
 * With `renames` the things of the destination already have their new name in the result, the one of before is in `targetName`.
 */
export function compareSchemas (source: SchemaSnapshot, target: SchemaSnapshot, chosen: Partial<DiffOptions> = {}, renames: DiffRename[] = []): SchemaDiff {
   if (!areComparable(source.client, target.client)) throw new Error(`A schema of "${source.client}" can't be compared with one of "${target.client}"`);
   return new Comparison(source, applyRenames(target, source, renames), { ...DEFAULT_DIFF_OPTIONS, ...chosen }).run();
}

class Comparison {
   private readonly _ignored: Record<keyof DiffOptions, number> = { columnOrder: 0, comments: 0, collation: 0, definer: 0, tableOptions: 0 };
   private readonly _contexts: { source: TextContext; target: TextContext };

   private readonly _target: SchemaSnapshot;

   constructor (private readonly _source: SchemaSnapshot, private readonly _renamed: RenamedSnapshot, private readonly _options: DiffOptions) {
      this._target = _renamed.snapshot;
      const contextOf = ({ client, name, extensionNames }: SchemaSnapshot): TextContext => ({ client, schema: name, extensionNames });
      this._contexts = { source: contextOf(_source), target: contextOf(this._target) };
   }

   run (): SchemaDiff {
      const side = ({ client, version, name, notices }: SchemaSnapshot) => ({ client, version, schema: name, notices });
      return {
         source: side(this._source),
         target: side(this._target),
         objects: [
            ...pairUp(this._source.tables, this._target.tables, ({ name }) => name, ({ name }) => this._foldObject(name)).map(pair => this._table(pair)),
            ...OBJECT_TYPES.flatMap(type => {
               const ofType = ({ objects }: SchemaSnapshot) => objects.filter(object => object.type === type);
               return pairUp(ofType(this._source), ofType(this._target),
                  (object, isTarget) => this._objectKey(object, isTarget, name => name),
                  (object, isTarget) => this._objectKey(object, isTarget, name => this._foldObject(name))
               ).filter(pair => !this._isUnreadable(pair)).map(pair => this._object(pair));
            })
         ],
         ignored: this._ignored
      };
   }

   /**
    * The other schema has an object with this name whose definition can't be read: its notice tells it. It would look as if
    * it weren't there, and a script would drop the one of the destination, or create it over the one that is there.
    */
   private _isUnreadable ({ source, target }: Pair<SnapshotObject>) {
      if (source && target) return false;
      const { notices } = source ? this._target : this._source;
      const name = this._foldObject((source ?? target).name);
      return notices.some(({ code, names }) => code === 'unreadable' && names.some(other => this._foldObject(other) === name));
   }

   // Names, by the rules of the destination

   private _foldObject (name: string) {
      return this._target.caseSensitive.objects ? name : name.toLowerCase();
   }

   private _foldColumn (name: string) {
      return this._target.caseSensitive.columns ? name : name.toLowerCase();
   }

   private _context (isTarget: boolean) {
      return isTarget ? this._contexts.target : this._contexts.source;
   }

   private _objectKey ({ name, signature, table }: SnapshotObject, isTarget: boolean, fold: (name: string) => string) {
      return JSON.stringify([
         fold(name),
         signature === undefined ? null : canonicalText(signature, this._context(isTarget)),
         this._target.client === 'pg' && table ? table : null // Elsewhere two triggers can't have the same name
      ]);
   }

   // Properties

   /** The texts of a property, if `canonical` makes them different. The ones of an option not chosen are only counted */
   private _property (name: string, source: string | undefined | null, target: string | undefined | null, canonical: (value: string, isTarget: boolean) => string = value => value, option?: keyof DiffOptions): DiffProperty[] {
      const values = [source || null, target || null];
      const [a, b] = values.map((value, i) => value === null ? null : canonical(value, i === 1));
      if (a === b) return [];
      if (option && !this._options[option]) {
         this._ignored[option]++;
         return [];
      }
      return [{ name, source: values[0], target: values[1] }];
   }

   private _properties (source: Record<string, string> = {}, target: Record<string, string> = {}, option?: keyof DiffOptions): DiffProperty[] {
      return [...new Set([...Object.keys(source), ...Object.keys(target)])]
         .flatMap(name => this._property(name, source[name], target[name], (value, isTarget) => canonicalText(value, this._context(isTarget)), option));
   }

   private readonly _expression = (value: string, isTarget: boolean) => canonicalExpression(value, this._context(isTarget));

   // Tables

   private _table ({ source, target }: Pair<SnapshotTable>): DiffObject {
      const oldName = target && (this._renamed.tables.get(target.name) ?? target.name);
      const base = { type: 'table' as const, name: (source ?? target).name, ...(source && target && source.name !== oldName ? { targetName: oldName } : {}), ...present(source, target), changes: [] as DiffChange[], properties: [] as DiffProperty[] };
      if (!target) return { ...base, status: 'create', risk: 'safe', reasons: [] };
      if (!source) return { ...base, status: 'drop', ...worst([losesData('dropTable')]) };

      const tables: Required<Pair<SnapshotTable>> = { source: withJsonType(source, this._source.client), target: withJsonType(target, this._target.client) };
      const columns = pairUp(tables.source.columns, tables.target.columns, ({ name }) => name, ({ name }) => this._foldColumn(name));
      const changes = [
         ...columns.flatMap(pair => this._column(pair, pair.target && this._renamed.columns.get(target.name)?.get(pair.target.name))),
         ...this._indexes(tables),
         ...this._foreigns(tables),
         ...this._checks(tables),
         ...this._tableProperties(tables, columns)
      ];
      return {
         ...base,
         changes,
         status: changes.length ? 'change' : 'equal',
         ...worst(changes.flatMap(({ risk, reasons }) => risk === 'safe' ? [] : reasons.map(reason => ({ risk, reason }))))
      };
   }

   private _tableProperties ({ source, target }: Required<Pair<SnapshotTable>>, columns: Pair<SnapshotColumn>[]): DiffChange[] {
      const own = this._properties(source.properties, target.properties);
      const common = columns.filter(pair => pair.source && pair.target);
      const inTarget = [...common].sort((a, b) => target.columns.indexOf(a.target) - target.columns.indexOf(b.target));
      const orderOf = (pairs: Pair<SnapshotColumn>[]) => pairs.map(pair => pair.source.name).join(', ');
      const properties = [
         ...(this._renamed.tables.has(target.name) ? [{ name: 'name', source: source.name, target: this._renamed.tables.get(target.name) }] : []),
         ...own,
         ...this._property('comment', source.comment, target.comment, undefined, 'comments'),
         ...this._properties(source.options, target.options, 'tableOptions'),
         ...this._property('columnOrder', orderOf(common), orderOf(inTarget), undefined, 'columnOrder')
      ];
      if (!properties.length) return [];
      return [{ kind: 'table', status: 'change', name: source.name, properties, ...worst([own.some(({ name }) => name !== 'security') ? mayFail('tableRebuilt') : null]) }];
   }

   /** `oldName`: of the column in the destination, if the user says it's the same one */
   private _column ({ source, target }: Pair<SnapshotColumn>, oldName?: string): DiffChange[] {
      if (!target) {
         const isFilled = source.nullable || source.generated || source.autoIncrement || canonicalDefault(source, this._contexts.source) !== null;
         return [{ kind: 'column', status: 'create', name: source.name, source, properties: [], ...worst([isFilled ? null : mayFail('missingValues')]) }];
      }
      if (!source) return [{ kind: 'column', status: 'drop', name: target.name, target, properties: [], ...worst([target.generated ? null : losesData('dropColumn')]) }];

      const type = this._property('type', source.type, target.type, (value, isTarget) => canonicalType(value, this._context(isTarget)));
      const nullable = this._property('nullable', String(source.nullable), String(target.nullable));
      // The one of a numbered column is the sequence the server made for it
      const defaultOf = ({ default: value, autoIncrement }: SnapshotColumn) => autoIncrement ? undefined : value;
      const constants = [
         canonicalDefault({ type: source.type, default: defaultOf(source) }, this._contexts.source),
         canonicalDefault({ type: source.type, default: defaultOf(target) }, this._contexts.target)
      ];
      const generated = [
         ...this._property('generated', source.generated?.expression, target.generated?.expression, this._expression),
         ...(source.generated && target.generated ? this._property('stored', String(source.generated.stored), String(target.generated.stored)) : [])
      ];
      // A text that becomes a number has no character set anymore: it's the same difference
      const isTextOnly = (key: 'charset' | 'collation') => type.length && (!source[key] || !target[key]);
      const charset = isTextOnly('charset') ? [] : this._property('charset', source.charset, target.charset, value => value.toLowerCase().replace(/^utf8$/, 'utf8mb3'), 'collation');
      const collation = isTextOnly('collation') ? [] : this._property('collation', source.collation, target.collation, value => value.replace(/^utf8_/, 'utf8mb3_'), 'collation');

      const properties = [
         ...(oldName ? [{ name: 'name', source: source.name, target: oldName }] : []),
         ...type,
         ...nullable,
         ...(constants[0] === constants[1] ? [] : [{ name: 'default', source: defaultOf(source) ?? null, target: defaultOf(target) ?? null }]),
         ...this._property('autoIncrement', source.autoIncrement, target.autoIncrement),
         ...generated,
         ...this._property('onUpdate', source.onUpdate, target.onUpdate, (value, isTarget) => canonicalDefault({ type: source.type, default: value }, this._context(isTarget))),
         ...this._property('extra', source.extra, target.extra),
         ...charset,
         ...collation,
         ...this._property('comment', source.comment, target.comment, undefined, 'comments')
      ];
      if (!properties.length) return [];

      return [{
         kind: 'column',
         status: 'change',
         name: source.name,
         ...(source.name !== (oldName ?? target.name) ? { targetName: oldName ?? target.name } : {}),
         source,
         target,
         properties,
         ...worst([
            type.length && !target.generated ? typeRisk(this._target.client, target.type, source.type) : null,
            nullable.length && !source.nullable ? mayFail('nulls') : null,
            source.generated && !target.generated ? losesData('replacedValues') : null,
            charset.length || collation.length ? mayFail('encoding') : null
         ])
      }];
   }

   // Indexes and constraints

   /** The server chose the names of the destination when the table and the columns had the ones of before */
   private _isGeneratedName (kind: Parameters<typeof isGeneratedName>[1], table: SnapshotTable, columns: (string | null)[], name: string, isTarget: boolean) {
      const { client } = this._context(isTarget);
      if (isGeneratedName(client, kind, table.name, columns, name)) return true;
      const { tables, columns: renamed } = this._renamed;
      if (!isTarget || (!tables.has(table.name) && !renamed.has(table.name))) return false;
      return isGeneratedName(client, kind, tables.get(table.name) ?? table.name, columns.map(column => renamed.get(table.name)?.get(column) ?? column), name);
   }

   /** By name, then by definition: a name chosen by the server says nothing, it can be the one of something else there */
   private _constraints<T extends DiffItem> ({ kind, sources, targets, isGenerated, definition, compare, risk, isLeftOut }: {
      kind: DiffChange['kind'];
      sources: T[];
      targets: T[];
      isGenerated: (item: T, isTarget: boolean) => boolean;
      definition: (item: T, isTarget: boolean) => string;
      compare: (source: T, target: T) => DiffProperty[];
      risk: (item: T) => Risk | null;
      /** Told by something else, if it has no pair */
      isLeftOut?: (item: T, isTarget: boolean) => boolean;
   }): DiffChange[] {
      const isNumbered = (name: string) => /(?:^|_)\d+$/.test(name);
      const pairs = pairUp(sources, targets,
         (item, isTarget) => isGenerated(item, isTarget) ? null : this._foldObject(item.name),
         definition,
         (item, isTarget) => isGenerated(item, isTarget) && !isNumbered(item.name) ? this._foldObject(item.name) : null,
         item => (item as T & { type?: string }).type === 'PRIMARY' ? 'PRIMARY' : null
      );
      return pairs.flatMap(({ source, target }): DiffChange[] => {
         if (!source || !target) {
            const item = source ?? target;
            if (isLeftOut?.(item, !source)) return [];
            return [{ kind, status: source ? 'create' : 'drop', name: item.name, ...present(source, target), properties: [], ...worst([source ? risk(source) : null]) }];
         }
         const isRenamed = this._foldObject(source.name) !== this._foldObject(target.name) && !(isGenerated(source, false) && isGenerated(target, true));
         const properties = compare(source, target);
         if (!properties.length && !isRenamed) return [];
         return [{
            kind,
            status: 'change',
            name: source.name,
            ...(source.name !== target.name ? { targetName: target.name } : {}),
            source,
            target,
            properties: [...(isRenamed ? [{ name: 'name', source: source.name, target: target.name }] : []), ...properties],
            ...worst([properties.length ? risk(source) : null])
         }];
      });
   }

   private _indexes ({ source, target }: Required<Pair<SnapshotTable>>): DiffChange[] {
      const tableOf = (isTarget: boolean) => isTarget ? target : source;
      const partsOf = ({ parts }: SnapshotIndex, isTarget: boolean) => parts.map(({ column, expression, prefix, modifiers }) => [
         column === undefined ? `(${this._expression(expression ?? '', isTarget)})` : this._foldColumn(column), prefix ? `(${prefix})` : '', modifiers ? ` ${modifiers}` : ''
      ].join('')).join(', ');
      const shownParts = ({ parts }: SnapshotIndex) => parts.map(({ column, expression, prefix, modifiers }) => `${column ?? `(${expression})`}${prefix ? `(${prefix})` : ''}${modifiers ? ` ${modifiers}` : ''}`).join(', ');
      const isGenerated = (index: SnapshotIndex, isTarget: boolean) => index.isGeneratedName ||
         this._isGeneratedName(index.type === 'PRIMARY' ? 'primary' : 'index', tableOf(isTarget), index.parts.map(({ column }) => column ?? null), index.name, isTarget);
      const include = (index: SnapshotIndex) => (index.include ?? []).map(name => this._foldColumn(name)).sort().join(', ');

      return this._constraints<SnapshotIndex>({
         kind: 'index',
         sources: source.indexes,
         targets: target.indexes,
         isGenerated,
         definition: (index, isTarget) => JSON.stringify([
            index.type, partsOf(index, isTarget), index.method?.toLowerCase() ?? '', include(index), index.where ? this._expression(index.where, isTarget) : '', index.extra ?? ''
         ]),
         compare: (a, b) => [
            ...this._property('type', a.type, b.type),
            ...(partsOf(a, false) === partsOf(b, true) ? [] : [{ name: 'columns', source: shownParts(a), target: shownParts(b) }]),
            ...this._property('method', a.method, b.method, value => value.toLowerCase()),
            ...(include(a) === include(b) ? [] : [{ name: 'include', source: a.include?.join(', ') ?? null, target: b.include?.join(', ') ?? null }]),
            ...this._property('where', a.where, b.where, this._expression),
            ...this._property('constraint', String(!!a.isConstraint), String(!!b.isConstraint)),
            ...this._property('extra', a.extra, b.extra),
            ...this._property('comment', a.comment, b.comment, undefined, 'comments')
         ],
         risk: ({ type }) => type === 'INDEX' ? null : mayFail('duplicates'),
         // MySQL makes one for each foreign key that has none
         isLeftOut: (index, isTarget) => isMySQL(this._target.client) && index.type === 'INDEX' && tableOf(isTarget).foreigns.some(({ name, columns }) =>
            (index.name === name || isGenerated(index, isTarget)) && columns.join() === index.parts.map(({ column }) => column).join())
      });
   }

   private _foreigns ({ source, target }: Required<Pair<SnapshotTable>>): DiffChange[] {
      const references = ({ refSchema, refTable, refColumns }: SnapshotForeign, isTarget: boolean) => {
         const own = this._context(isTarget).schema;
         return `${refSchema && refSchema !== own ? `${refSchema}.` : ''}${refTable} (${refColumns.join(', ')})`;
      };
      const foldReferences = (foreign: SnapshotForeign, isTarget: boolean) =>
         references({ ...foreign, refTable: this._foldObject(foreign.refTable), refColumns: foreign.refColumns.map(name => this._foldColumn(name)) }, isTarget);
      const columnsOf = ({ columns }: SnapshotForeign) => columns.map(name => this._foldColumn(name)).join(', ');
      // The same thing in InnoDB
      const rule = (value: string) => isMySQL(this._target.client) && value === 'RESTRICT' ? 'NO ACTION' : value;

      return this._constraints<SnapshotForeign>({
         kind: 'foreign',
         sources: source.foreigns,
         targets: target.foreigns,
         isGenerated: ({ name, columns, isGeneratedName: isGenerated }, isTarget) => isGenerated || this._isGeneratedName('foreign', isTarget ? target : source, columns, name, isTarget),
         definition: (foreign, isTarget) => JSON.stringify([columnsOf(foreign), foldReferences(foreign, isTarget), rule(foreign.onUpdate), rule(foreign.onDelete), foreign.extra ?? '']),
         compare: (a, b) => [
            ...(columnsOf(a) === columnsOf(b) ? [] : [{ name: 'columns', source: a.columns.join(', '), target: b.columns.join(', ') }]),
            ...(foldReferences(a, false) === foldReferences(b, true) ? [] : [{ name: 'references', source: references(a, false), target: references(b, true) }]),
            ...this._property('onUpdate', a.onUpdate, b.onUpdate, rule),
            ...this._property('onDelete', a.onDelete, b.onDelete, rule),
            ...this._property('extra', a.extra, b.extra)
         ],
         risk: () => mayFail('orphans')
      });
   }

   private _checks ({ source, target }: Required<Pair<SnapshotTable>>): DiffChange[] {
      return this._constraints<SnapshotCheck>({
         kind: 'check',
         sources: source.checks,
         targets: target.checks,
         isGenerated: ({ name, isGeneratedName: isGenerated }, isTarget) => isGenerated || this._isGeneratedName('check', isTarget ? target : source, [], name, isTarget),
         definition: ({ clause, extra }, isTarget) => JSON.stringify([this._expression(clause, isTarget), extra ?? '']),
         compare: (a, b) => [
            ...this._property('clause', a.clause, b.clause, this._expression),
            ...this._property('extra', a.extra, b.extra)
         ],
         risk: () => mayFail('invalidRows')
      });
   }

   // Views, routines...

   private _object ({ source, target }: Pair<SnapshotObject>): DiffObject {
      const { type, name, signature, table } = source ?? target;
      const base = {
         type,
         name,
         ...(source && target && source.name !== target.name ? { targetName: target.name } : {}),
         ...(signature === undefined ? {} : { signature }),
         ...(table ? { table } : {}),
         ...present(source, target),
         changes: [] as DiffChange[],
         properties: [] as DiffProperty[]
      };
      // The columns, the defaults and the routines that use it stop the server
      const inUse = ['type', 'domain', 'sequence', 'exception', 'function', 'aggregate', 'view', 'materializedView'].includes(type) ? mayFail('inUse') : null;
      if (!target) return { ...base, status: 'create', risk: 'safe', reasons: [] };
      if (!source) return { ...base, status: 'drop', ...worst([inUse]) };

      const properties = [
         ...this._property('definition', source.definition, target.definition, (value, isTarget) => canonicalText(value, this._context(isTarget))),
         ...this._property('table', source.table, target.table, value => this._foldObject(value)),
         ...this._properties(source.properties, target.properties),
         ...this._property('definer', source.definer, target.definer, undefined, 'definer'),
         ...this._property('comment', source.comment, target.comment, undefined, 'comments')
      ];
      return {
         ...base,
         properties,
         status: properties.length ? 'change' : 'equal',
         ...worst([properties.length && ['type', 'domain'].includes(type) ? inUse : null])
      };
   }
}
