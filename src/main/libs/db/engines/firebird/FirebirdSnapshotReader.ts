import { SnapshotObject } from 'common/interfaces/schemaDiff';

import type { FirebirdSQLClient } from '../../../clients/FirebirdSQLClient';
import { filled, noticesOf, SnapshotContent, SnapshotReader, TableSet, words } from '../../core/SnapshotReader';
import { defaultExpression, FIELD_TYPE_COLUMNS, FieldType, ParameterType, parameterTypeSql, sqlSecurity, triggerEvent, typeSql } from './fieldTypes';

interface FirebirdRows {
   tables: { name: string; kind: number | null; comment: string | null; view: string | null; external: string | null; security: boolean | null };
   columns: FieldType & { tab: string; name: string; source: string; notnull: number | null; domainNotnull: number | null; default: string | null; computed: string | null; identity: number | null; increment: number | null; comment: string | null };
   indexes: { tab: string; name: string; constraint: string | null; kind: string | null; unique: number | null; descending: number | null; inactive: number | null; expression: string | null; condition: string | null; col: string | null };
   foreigns: { tab: string; name: string; col: string; refTable: string; refCol: string; onUpdate: string; onDelete: string };
   checks: { tab: string; name: string; source: string };
   domains: FieldType & { name: string; default: string | null; notnull: number | null; check: string | null; comment: string | null };
   sequences: { name: string; start: number | null; increment: number | null; comment: string | null };
   exceptions: { name: string; message: string | null; comment: string | null };
   triggers: { name: string; tab: string | null; type: number; position: number | null; inactive: number | null; security: boolean | null; source: string | null; comment: string | null };
   procedures: { name: string; security: boolean | null; source: string | null; comment: string | null };
   parameters: ParameterType & { procedure: string; name: string; output: number; default: string | null };
   others: { code: 'functions' | 'packages'; name: string };
}

const CHARSET_JOINS = `
   LEFT JOIN RDB$CHARACTER_SETS cs ON cs.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
   LEFT JOIN RDB$COLLATIONS co ON co.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID`;

const isUser = (alias: string) => `COALESCE(${alias}.RDB$SYSTEM_FLAG, 0) = 0`;
/** Without the keyword the server keeps with the expression */
const withoutKeyword = (text: string, keyword: RegExp) => text.trim().replace(keyword, '').trim();
const isSystemName = (name: string) => name.startsWith('RDB$');

export class FirebirdSnapshotReader extends SnapshotReader<FirebirdSQLClient> {
   /** On the connections of the app: the long texts are read after the query, outside its transaction */
   protected async _query<T> (sql: string): Promise<T[]> {
      this._throwIfStopped();
      const { rows } = await this._client.raw(sql, { split: false });
      this._throwIfStopped();
      for (const row of rows)
         for (const key in row) if (row[key] instanceof Uint8Array) row[key] = Buffer.from(row[key]).toString('utf8');
      return rows as T[];
   }

   private _collation ({ collation, charset }: FieldType) {
      return collation && collation !== charset ? collation : undefined;
   }

   private _fullType (field: FieldType) {
      const collation = this._collation(field);
      return words(typeSql(field), collation && `COLLATE ${collation}`);
   }

   protected async _read (): Promise<SnapshotContent> {
      const since = (minVersion: string) => this._client.isServerVersionInRange({ minVersion });
      const security = since('4.0') ? 'RDB$SQL_SECURITY' : 'NULL';
      const rows = await this._all<FirebirdRows>({
         tables: `
            SELECT TRIM(r.RDB$RELATION_NAME) AS "name", r.RDB$RELATION_TYPE AS "kind", r.RDB$DESCRIPTION AS "comment", r.RDB$VIEW_SOURCE AS "view", r.RDB$EXTERNAL_FILE AS "external", ${security} AS "security"
            FROM RDB$RELATIONS r WHERE ${isUser('r')} ORDER BY r.RDB$RELATION_NAME
         `,
         columns: `
            SELECT TRIM(rf.RDB$RELATION_NAME) AS "tab", TRIM(rf.RDB$FIELD_NAME) AS "name", TRIM(rf.RDB$FIELD_SOURCE) AS "source", rf.RDB$NULL_FLAG AS "notnull", f.RDB$NULL_FLAG AS "domainNotnull",
               rf.RDB$DEFAULT_SOURCE AS "default", f.RDB$COMPUTED_SOURCE AS "computed", rf.RDB$IDENTITY_TYPE AS "identity", g.RDB$GENERATOR_INCREMENT AS "increment", rf.RDB$DESCRIPTION AS "comment",
               TRIM(co.RDB$COLLATION_NAME) AS "collation", ${FIELD_TYPE_COLUMNS}
            FROM RDB$RELATION_FIELDS rf
            JOIN RDB$RELATIONS r ON r.RDB$RELATION_NAME = rf.RDB$RELATION_NAME
            JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = rf.RDB$FIELD_SOURCE
            LEFT JOIN RDB$GENERATORS g ON g.RDB$GENERATOR_NAME = rf.RDB$GENERATOR_NAME
            ${CHARSET_JOINS} AND co.RDB$COLLATION_ID = COALESCE(rf.RDB$COLLATION_ID, f.RDB$COLLATION_ID)
            WHERE ${isUser('r')} ORDER BY rf.RDB$RELATION_NAME, rf.RDB$FIELD_POSITION
         `,
         // The ones of the foreign keys come with them
         indexes: `
            SELECT TRIM(i.RDB$RELATION_NAME) AS "tab", TRIM(i.RDB$INDEX_NAME) AS "name", TRIM(rc.RDB$CONSTRAINT_NAME) AS "constraint", TRIM(rc.RDB$CONSTRAINT_TYPE) AS "kind", i.RDB$UNIQUE_FLAG AS "unique",
               i.RDB$INDEX_TYPE AS "descending", i.RDB$INDEX_INACTIVE AS "inactive", i.RDB$EXPRESSION_SOURCE AS "expression", ${since('5.0') ? 'i.RDB$CONDITION_SOURCE' : 'NULL'} AS "condition",
               TRIM(s.RDB$FIELD_NAME) AS "col"
            FROM RDB$INDICES i
            LEFT JOIN RDB$RELATION_CONSTRAINTS rc ON rc.RDB$INDEX_NAME = i.RDB$INDEX_NAME
            LEFT JOIN RDB$INDEX_SEGMENTS s ON s.RDB$INDEX_NAME = i.RDB$INDEX_NAME
            WHERE ${isUser('i')} AND COALESCE(rc.RDB$CONSTRAINT_TYPE, '') <> 'FOREIGN KEY' ORDER BY i.RDB$RELATION_NAME, i.RDB$INDEX_NAME, s.RDB$FIELD_POSITION
         `,
         foreigns: `
            SELECT TRIM(rc.RDB$RELATION_NAME) AS "tab", TRIM(rc.RDB$CONSTRAINT_NAME) AS "name", TRIM(s.RDB$FIELD_NAME) AS "col", TRIM(uq.RDB$RELATION_NAME) AS "refTable", TRIM(us.RDB$FIELD_NAME) AS "refCol",
               TRIM(ref.RDB$UPDATE_RULE) AS "onUpdate", TRIM(ref.RDB$DELETE_RULE) AS "onDelete"
            FROM RDB$RELATION_CONSTRAINTS rc
            JOIN RDB$REF_CONSTRAINTS ref ON ref.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
            JOIN RDB$RELATION_CONSTRAINTS uq ON uq.RDB$CONSTRAINT_NAME = ref.RDB$CONST_NAME_UQ
            JOIN RDB$INDEX_SEGMENTS s ON s.RDB$INDEX_NAME = rc.RDB$INDEX_NAME
            JOIN RDB$INDEX_SEGMENTS us ON us.RDB$INDEX_NAME = uq.RDB$INDEX_NAME AND us.RDB$FIELD_POSITION = s.RDB$FIELD_POSITION
            ORDER BY rc.RDB$RELATION_NAME, rc.RDB$CONSTRAINT_NAME, s.RDB$FIELD_POSITION
         `,
         // Each one has a trigger for the inserts and one for the updates, with the same text
         checks: `
            SELECT TRIM(rc.RDB$RELATION_NAME) AS "tab", TRIM(rc.RDB$CONSTRAINT_NAME) AS "name", t.RDB$TRIGGER_SOURCE AS "source"
            FROM RDB$RELATION_CONSTRAINTS rc
            JOIN RDB$CHECK_CONSTRAINTS cc ON cc.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
            JOIN RDB$TRIGGERS t ON t.RDB$TRIGGER_NAME = cc.RDB$TRIGGER_NAME
            WHERE rc.RDB$CONSTRAINT_TYPE = 'CHECK' AND t.RDB$TRIGGER_TYPE = 1 ORDER BY rc.RDB$RELATION_NAME, rc.RDB$CONSTRAINT_NAME
         `,
         domains: `
            SELECT TRIM(f.RDB$FIELD_NAME) AS "name", f.RDB$DEFAULT_SOURCE AS "default", f.RDB$NULL_FLAG AS "notnull", f.RDB$VALIDATION_SOURCE AS "check", f.RDB$DESCRIPTION AS "comment",
               TRIM(co.RDB$COLLATION_NAME) AS "collation", ${FIELD_TYPE_COLUMNS}
            FROM RDB$FIELDS f ${CHARSET_JOINS} AND co.RDB$COLLATION_ID = f.RDB$COLLATION_ID
            WHERE ${isUser('f')} AND f.RDB$FIELD_NAME NOT STARTING WITH 'RDB$' ORDER BY f.RDB$FIELD_NAME
         `,
         sequences: `
            SELECT TRIM(g.RDB$GENERATOR_NAME) AS "name", g.RDB$INITIAL_VALUE AS "start", g.RDB$GENERATOR_INCREMENT AS "increment", g.RDB$DESCRIPTION AS "comment"
            FROM RDB$GENERATORS g WHERE ${isUser('g')} ORDER BY g.RDB$GENERATOR_NAME
         `,
         exceptions: `
            SELECT TRIM(e.RDB$EXCEPTION_NAME) AS "name", e.RDB$MESSAGE AS "message", e.RDB$DESCRIPTION AS "comment" FROM RDB$EXCEPTIONS e WHERE ${isUser('e')} ORDER BY e.RDB$EXCEPTION_NAME
         `,
         triggers: `
            SELECT TRIM(t.RDB$TRIGGER_NAME) AS "name", TRIM(t.RDB$RELATION_NAME) AS "tab", t.RDB$TRIGGER_TYPE AS "type", t.RDB$TRIGGER_SEQUENCE AS "position", t.RDB$TRIGGER_INACTIVE AS "inactive",
               ${security} AS "security", t.RDB$TRIGGER_SOURCE AS "source", t.RDB$DESCRIPTION AS "comment"
            FROM RDB$TRIGGERS t WHERE ${isUser('t')} AND NOT EXISTS (SELECT 1 FROM RDB$CHECK_CONSTRAINTS cc WHERE cc.RDB$TRIGGER_NAME = t.RDB$TRIGGER_NAME) ORDER BY t.RDB$TRIGGER_NAME
         `,
         procedures: `
            SELECT TRIM(p.RDB$PROCEDURE_NAME) AS "name", p.RDB$PROCEDURE_SOURCE AS "source", ${security} AS "security", p.RDB$DESCRIPTION AS "comment"
            FROM RDB$PROCEDURES p WHERE ${isUser('p')} AND p.RDB$PACKAGE_NAME IS NULL ORDER BY p.RDB$PROCEDURE_NAME
         `,
         parameters: `
            SELECT TRIM(p.RDB$PROCEDURE_NAME) AS "procedure", TRIM(p.RDB$PARAMETER_NAME) AS "name", p.RDB$PARAMETER_TYPE AS "output", TRIM(p.RDB$FIELD_SOURCE) AS "source", p.RDB$PARAMETER_MECHANISM AS "mechanism",
               TRIM(p.RDB$RELATION_NAME) AS "relation", TRIM(p.RDB$FIELD_NAME) AS "field", p.RDB$DEFAULT_SOURCE AS "default", p.RDB$NULL_FLAG AS "notnull", TRIM(co.RDB$COLLATION_NAME) AS "collation",
               ${FIELD_TYPE_COLUMNS}
            FROM RDB$PROCEDURE_PARAMETERS p
            JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = p.RDB$FIELD_SOURCE
            ${CHARSET_JOINS} AND co.RDB$COLLATION_ID = COALESCE(p.RDB$COLLATION_ID, f.RDB$COLLATION_ID)
            WHERE ${isUser('p')} AND p.RDB$PACKAGE_NAME IS NULL ORDER BY p.RDB$PROCEDURE_NAME, p.RDB$PARAMETER_TYPE, p.RDB$PARAMETER_NUMBER
         `,
         others: `
            SELECT CAST('functions' AS VARCHAR(20)) AS "code", TRIM(RDB$FUNCTION_NAME) AS "name" FROM RDB$FUNCTIONS WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0 AND RDB$PACKAGE_NAME IS NULL
            UNION ALL SELECT 'packages', TRIM(RDB$PACKAGE_NAME) FROM RDB$PACKAGES WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         `
      });

      const tables = new TableSet(rows.tables.filter(({ view }) => view === null).map(table => ({
         name: table.name,
         comment: table.comment ?? undefined,
         properties: filled({ temporary: { 4: 'PRESERVE ROWS', 5: 'DELETE ROWS' }[table.kind], externalFile: table.external?.trim(), security: sqlSecurity(table.security) })
      })));
      this._addTableItems(tables, rows);

      const others = (code: string) => rows.others.filter(row => row.code === code).map(({ name }) => name);
      // External procedures and triggers on the structure have nothing to compare
      const unreadable = [...rows.procedures.filter(({ source }) => !source), ...rows.triggers.filter(({ source, type }) => !source || !triggerEvent(Number(type)))].map(({ name }) => name);
      return {
         caseSensitive: { objects: true, columns: true },
         tables: tables.list,
         objects: this._objects(rows),
         notices: noticesOf({ functions: others('functions'), packages: others('packages'), unreadable })
      };
   }

   private _addTableItems (tables: TableSet, rows: { [K in keyof FirebirdRows]: FirebirdRows[K][] }) {
      for (const column of rows.columns) {
         const isDomain = !isSystemName(column.source);
         const isIdentity = column.identity !== null && column.identity !== undefined;
         tables.get(column.tab)?.columns.push(filled({
            name: column.name,
            type: isDomain ? this._id(column.source) : typeSql(column, false),
            nullable: !column.notnull && !column.domainNotnull,
            default: column.default ? defaultExpression(column.default) : undefined,
            autoIncrement: isIdentity ? words(column.identity === 0 ? 'ALWAYS AS IDENTITY' : 'BY DEFAULT AS IDENTITY', Number(column.increment ?? 1) !== 1 && `INCREMENT ${column.increment}`) : undefined,
            generated: column.computed ? { expression: column.computed.trim(), stored: false } : undefined,
            charset: isDomain ? undefined : column.charset ?? undefined,
            collation: isDomain ? undefined : this._collation(column),
            comment: column.comment ?? undefined
         }));
      }

      tables.group(rows.indexes, (table, group) => {
         const [first] = group;
         table.indexes.push(filled({
            name: first.constraint ?? first.name,
            type: first.kind === 'PRIMARY KEY' ? 'PRIMARY' : first.unique ? 'UNIQUE' : 'INDEX',
            parts: first.expression ? [{ expression: withoutKeyword(first.expression, /^COMPUTED\s+BY\b/i) }] : group.map(({ col }) => ({ column: col })),
            method: first.descending ? 'DESCENDING' : 'ASCENDING',
            where: first.condition ? withoutKeyword(first.condition, /^WHERE\b/i) : undefined,
            isConstraint: !!first.constraint || undefined,
            isGeneratedName: /^INTEG_\d+$/.test(first.constraint ?? '') || undefined,
            extra: first.inactive ? 'INACTIVE' : undefined
         }));
      });

      tables.group(rows.foreigns, (table, group) => {
         const [first] = group;
         // RESTRICT is what the server keeps when nothing is written: it does the same thing
         const rule = (value: string) => value === 'RESTRICT' ? 'NO ACTION' : value;
         table.foreigns.push({
            name: first.name,
            columns: group.map(({ col }) => col),
            refTable: first.refTable,
            refColumns: group.map(({ refCol }) => refCol),
            onUpdate: rule(first.onUpdate),
            onDelete: rule(first.onDelete)
         });
      });

      for (const { tab, name, source } of rows.checks) tables.get(tab)?.checks.push({ name, clause: withoutKeyword(source, /^CHECK\b/i) });
   }

   private _objects (rows: { [K in keyof FirebirdRows]: FirebirdRows[K][] }): SnapshotObject[] {
      const comment = ({ comment }: { comment: string | null }) => comment ?? undefined;
      const parameterSql = (parameter: FirebirdRows['parameters']) => {
         const type = parameterTypeSql(parameter, name => this._id(name));
         return words(this._id(parameter.name), type, parameter.default && `= ${defaultExpression(parameter.default)}`);
      };
      const parametersOf = (procedure: string, isOutput: boolean) => rows.parameters
         .filter(parameter => parameter.procedure === procedure && !!parameter.output === isOutput).map(parameterSql).join(', ');

      return [
         ...rows.domains.map((domain): SnapshotObject => filled({
            type: 'domain',
            name: domain.name,
            definition: words(this._fullType(domain), domain.default?.trim(), domain.notnull && 'NOT NULL', domain.check?.trim()),
            comment: comment(domain)
         })),
         ...rows.sequences.map((sequence): SnapshotObject => filled({
            type: 'sequence', name: sequence.name, definition: `START WITH ${sequence.start ?? 0} INCREMENT BY ${sequence.increment ?? 1}`, comment: comment(sequence)
         })),
         ...rows.exceptions.map((exception): SnapshotObject => filled({ type: 'exception', name: exception.name, definition: this._str(exception.message ?? ''), comment: comment(exception) })),
         ...rows.procedures.filter(({ source }) => source).map((procedure): SnapshotObject => {
            const outputs = parametersOf(procedure.name, true);
            return filled({
               type: 'procedure',
               name: procedure.name,
               // The text of the server starts after AS, or with it
               definition: `(${parametersOf(procedure.name, false)})${outputs ? ` RETURNS (${outputs})` : ''} AS\n${withoutKeyword(procedure.source, /^AS\b/i)}`,
               comment: comment(procedure),
               properties: filled({ security: sqlSecurity(procedure.security) })
            });
         }),
         ...rows.tables.filter(({ view }) => view !== null).map((view): SnapshotObject => filled({
            type: 'view',
            name: view.name,
            definition: `(${rows.columns.filter(({ tab }) => tab === view.name).map(({ name }) => this._id(name)).join(', ')}) AS ${view.view.trim()}`,
            comment: comment(view)
         })),
         ...rows.triggers.filter(({ source, type }) => source && triggerEvent(Number(type))).map((trigger): SnapshotObject => filled({
            type: 'trigger',
            name: trigger.name,
            table: trigger.tab ?? undefined,
            definition: `${triggerEvent(Number(trigger.type))} POSITION ${trigger.position ?? 0}\n${trigger.source.trim()}`,
            comment: comment(trigger),
            properties: filled({ state: trigger.inactive ? 'disabled' : undefined, security: sqlSecurity(trigger.security) })
         }))
      ];
   }
}
