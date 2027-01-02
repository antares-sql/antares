import { SnapshotObject } from 'common/interfaces/schemaDiff';

import type { MySQLClient } from '../../../clients/MySQLClient';
import { filled, noticesOf, SnapshotContent, SnapshotReader, TableSet, words } from '../../core/SnapshotReader';

/* eslint-disable camelcase */
interface MySQLRows {
   vars: { lower_case: number };
   tables: { name: string; kind: string; comment: string; engine: string | null; row_format: string | null; collation: string | null; options: string | null };
   columns: { tab: string; name: string; type: string; nullable: string; value: string | null; extra: string; charset: string | null; collation: string | null; comment: string; expression: string | null; srid: number | null };
   indexes: { tab: string; name: string; non_unique: number; col: string | null; expression: string | null; sub_part: number | null; direction: string | null; method: string; comment: string; visible: string | null; ignored: string | null };
   foreigns: { tab: string; name: string; col: string; ref_schema: string; ref_table: string; ref_col: string; on_update: string; on_delete: string };
   checks: { tab: string | null; name: string; clause: string; level: string | null };
   checkTables: { tab: string; name: string; enforced: string | null };
   views: { name: string; definition: string; definer: string; security: string; check_option: string };
   triggers: { name: string; tab: string; timing: string; event: string; statement: string; position: number; definer: string };
   routines: { name: string; type: string; returns: string | null; body: string | null; is_deterministic: string; data_access: string; security: string; comment: string; definer: string };
   parameters: { routine: string; type: string; mode: string | null; name: string | null; dtd: string; position: number };
   events: { name: string; body: string; type: string; execute_at: string | null; every: string | null; unit: string | null; starts: string | null; ends: string | null; completion: string; status: string; definer: string; comment: string };
}
/* eslint-enable camelcase */

const DATE_TYPE = /^(?:timestamp|datetime)/i;
const NUMBER_TYPE = /^(?:tinyint|smallint|mediumint|int|bigint|decimal|float|double|year)\b/i;

export class MySQLSnapshotReader extends SnapshotReader<MySQLClient> {
   private get _isMaria () {
      return this._client._client === 'maria';
   }

   /** MySQL 8 writes its expressions as the content of a text: with a backslash before the quotes and the other backslashes */
   private _expression (text: string) {
      return this._isMaria || !this._client.isServerVersionInRange({ minVersion: '8.0' }) ? text : text.replace(/\\(.)/gs, (_escape, char) => char === 'n' ? '\n' : char);
   }

   /** MariaDB answers with SQL, MySQL with the text of the constant */
   private _default ({ value, type, extra }: MySQLRows['columns']): string | undefined {
      if (value === null) return undefined;
      if (this._isMaria) return value;
      if (/\bDEFAULT_GENERATED\b/i.test(extra)) return this._expression(value);
      if (DATE_TYPE.test(type) && /^current_timestamp/i.test(value)) return value;
      if (NUMBER_TYPE.test(type) || /^b'[01]*'$/.test(value)) return value;
      return `'${value.replaceAll('\\', '\\\\').replaceAll('\'', '\'\'')}'`;
   }

   protected async _read (schema: string): Promise<SnapshotContent> {
      const catalog = await this._query<{ tab: string; col: string }>(`
         SELECT TABLE_NAME AS tab, COLUMN_NAME AS col FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = 'information_schema' AND TABLE_NAME IN ('COLUMNS', 'STATISTICS', 'CHECK_CONSTRAINTS', 'TABLE_CONSTRAINTS')
      `);
      const known = new Set(catalog.map(({ tab, col }) => `${tab}.${col}`.toUpperCase()));
      /** A column of the catalog that not all the versions have */
      const optional = (table: string, column: string) => known.has(`${table}.${column}`) ? column : 'NULL';
      const name = this._str(schema);

      const rows = await this._all<MySQLRows>({
         vars: 'SELECT @@lower_case_table_names AS lower_case',
         tables: `
            SELECT TABLE_NAME AS name, TABLE_TYPE AS kind, TABLE_COMMENT AS comment, ENGINE AS engine, ROW_FORMAT AS row_format, TABLE_COLLATION AS collation, CREATE_OPTIONS AS options
            FROM information_schema.TABLES WHERE TABLE_SCHEMA = ${name} AND TABLE_TYPE NOT LIKE '%VIEW' ORDER BY TABLE_NAME
         `,
         columns: `
            SELECT TABLE_NAME AS tab, COLUMN_NAME AS name, COLUMN_TYPE AS type, IS_NULLABLE AS nullable, COLUMN_DEFAULT AS value, EXTRA AS extra, CHARACTER_SET_NAME AS charset,
               COLLATION_NAME AS collation, COLUMN_COMMENT AS comment, GENERATION_EXPRESSION AS expression, ${optional('COLUMNS', 'SRS_ID')} AS srid
            FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ${name} ORDER BY TABLE_NAME, ORDINAL_POSITION
         `,
         indexes: `
            SELECT TABLE_NAME AS tab, INDEX_NAME AS name, NON_UNIQUE AS non_unique, COLUMN_NAME AS col, ${optional('STATISTICS', 'EXPRESSION')} AS expression, SUB_PART AS sub_part, COLLATION AS direction,
               INDEX_TYPE AS method, INDEX_COMMENT AS comment, ${optional('STATISTICS', 'IS_VISIBLE')} AS visible, ${optional('STATISTICS', 'IGNORED')} AS ignored
            FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ${name} ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX
         `,
         foreigns: `
            SELECT k.TABLE_NAME AS tab, k.CONSTRAINT_NAME AS name, k.COLUMN_NAME AS col, k.REFERENCED_TABLE_SCHEMA AS ref_schema, k.REFERENCED_TABLE_NAME AS ref_table, k.REFERENCED_COLUMN_NAME AS ref_col,
               r.UPDATE_RULE AS on_update, r.DELETE_RULE AS on_delete
            FROM information_schema.KEY_COLUMN_USAGE k
            JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME
            WHERE k.TABLE_SCHEMA = ${name} AND k.REFERENCED_TABLE_NAME IS NOT NULL ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION
         `,
         checks: known.has('CHECK_CONSTRAINTS.CHECK_CLAUSE')
            ? `SELECT CONSTRAINT_NAME AS name, CHECK_CLAUSE AS clause, ${optional('CHECK_CONSTRAINTS', 'TABLE_NAME')} AS tab, ${optional('CHECK_CONSTRAINTS', 'LEVEL')} AS level
               FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ${name} ORDER BY CONSTRAINT_NAME`
            : null,
         // MySQL has the table of a check here. Not a join: with a thousand checks it takes seconds
         checkTables: known.has('CHECK_CONSTRAINTS.CHECK_CLAUSE') && !known.has('CHECK_CONSTRAINTS.TABLE_NAME')
            ? `SELECT TABLE_NAME AS tab, CONSTRAINT_NAME AS name, ${optional('TABLE_CONSTRAINTS', 'ENFORCED')} AS enforced
               FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ${name} AND CONSTRAINT_TYPE = 'CHECK'`
            : null,
         views: `
            SELECT TABLE_NAME AS name, VIEW_DEFINITION AS definition, DEFINER AS definer, SECURITY_TYPE AS security, CHECK_OPTION AS check_option
            FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ${name} ORDER BY TABLE_NAME
         `,
         triggers: `
            SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tab, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event, ACTION_STATEMENT AS statement, ACTION_ORDER AS position, DEFINER AS definer
            FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ${name} ORDER BY EVENT_OBJECT_TABLE, TRIGGER_NAME
         `,
         routines: `
            SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS type, DTD_IDENTIFIER AS returns, ROUTINE_DEFINITION AS body, IS_DETERMINISTIC AS is_deterministic, SQL_DATA_ACCESS AS data_access,
               SECURITY_TYPE AS security, ROUTINE_COMMENT AS comment, DEFINER AS definer
            FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ${name} ORDER BY ROUTINE_NAME
         `,
         parameters: `
            SELECT SPECIFIC_NAME AS routine, ROUTINE_TYPE AS type, PARAMETER_MODE AS mode, PARAMETER_NAME AS name, DTD_IDENTIFIER AS dtd, ORDINAL_POSITION AS position
            FROM information_schema.PARAMETERS WHERE SPECIFIC_SCHEMA = ${name} ORDER BY SPECIFIC_NAME, ORDINAL_POSITION
         `,
         events: `
            SELECT EVENT_NAME AS name, EVENT_DEFINITION AS body, EVENT_TYPE AS type, CAST(EXECUTE_AT AS CHAR) AS execute_at, INTERVAL_VALUE AS every, INTERVAL_FIELD AS unit,
               CAST(STARTS AS CHAR) AS starts, CAST(ENDS AS CHAR) AS ends, ON_COMPLETION AS completion, STATUS AS status, DEFINER AS definer, EVENT_COMMENT AS comment
            FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ${name} ORDER BY EVENT_NAME
         `
      });

      const isSequence = ({ kind }: MySQLRows['tables']) => kind === 'SEQUENCE';
      const isPartitioned = ({ options }: MySQLRows['tables']) => /\bpartitioned\b/i.test(options ?? '');
      const tables = new TableSet(rows.tables.filter(table => !isSequence(table)).map(table => ({
         name: table.name,
         comment: table.comment,
         properties: table.kind === 'SYSTEM VERSIONED' ? { versioning: 'SYSTEM' } : undefined,
         options: filled({ engine: table.engine,
            rowFormat: table.row_format,
            collation: table.collation,
            // The row format is there only if someone wrote it: the one it has is `rowFormat`
            createOptions: (table.options ?? '').replace(/\bpartitioned\b|\brow_format=\w+/ig, '').replace(/ +/g, ' ').trim()
         })
      })));
      // The oldest versions of MariaDB don't say whether a check is of the column with the same name: their CREATE TABLE does
      const isUnsure = ({ tab, name, level }: MySQLRows['checks']) => this._isMaria && level === null && rows.columns.some(column => column.tab === tab && column.name === name);
      for (const table of new Set(rows.checks.filter(isUnsure).map(({ tab }) => tab))) {
         const [row] = await this._query<Record<string, string>>(`SHOW CREATE TABLE ${this._id(schema)}.${this._id(table)}`);
         const create = String(row['Create Table']);
         for (const check of rows.checks.filter(item => item.tab === table && isUnsure(item))) check.level = create.includes(`\n  CONSTRAINT ${this._id(check.name)} CHECK (`) ? 'Table' : 'Column';
      }
      this._addTableItems(tables, rows);

      const sequences: SnapshotObject[] = [];
      for (const { name: sequence } of rows.tables.filter(isSequence)) {
         const [row] = await this._query<Record<string, string>>(`SHOW CREATE SEQUENCE ${this._id(schema)}.${this._id(sequence)}`);
         sequences.push({ type: 'sequence', name: sequence, definition: String(Object.values(row)[1]).replace(/^.*?(?=\bstart with\b)/i, '') });
      }

      const unreadable = [
         ...rows.routines.filter(({ body }) => body === null),
         ...rows.views.filter(({ definition }) => !definition),
         ...rows.triggers.filter(({ statement }) => statement === null)
      ].map(({ name }) => name);
      return {
         caseSensitive: { objects: !Number(rows.vars[0].lower_case), columns: false },
         tables: tables.list,
         objects: [...sequences, ...this._objects(rows)],
         notices: noticesOf({ partitions: rows.tables.filter(isPartitioned).map(({ name }) => name), unreadable })
      };
   }

   private _addTableItems (tables: TableSet, rows: { [K in keyof MySQLRows]: MySQLRows[K][] }) {
      for (const column of rows.columns) {
         const onUpdate = /\bon update (\S+)/i.exec(column.extra)?.[1];
         const generated = /\b(VIRTUAL|STORED|PERSISTENT)\b(?: GENERATED)?/i.exec(column.extra);
         tables.get(column.tab)?.columns.push(filled({
            name: column.name,
            type: column.type,
            nullable: column.nullable === 'YES',
            default: generated ? undefined : this._default(column),
            autoIncrement: /\bauto_increment\b/i.test(column.extra) ? 'AUTO_INCREMENT' : undefined,
            generated: generated ? { expression: this._expression(column.expression ?? ''), stored: !/^VIRTUAL$/i.test(generated[1]) } : undefined,
            onUpdate,
            charset: column.charset,
            collation: column.collation,
            comment: column.comment,
            extra: words(
               column.extra.replace(/\b(?:auto_increment|DEFAULT_GENERATED|on update \S+|(?:VIRTUAL|STORED|PERSISTENT)(?: GENERATED)?)/gi, '').replace(/[\s,]+/g, ' ').trim(),
               column.srid !== null && `SRID ${column.srid}`
            )
         }));
      }

      tables.group(rows.indexes, (table, group) => {
         const [{ name, method, comment, visible, ignored }] = group;
         const isKeyed = ['FULLTEXT', 'SPATIAL'].includes(method);
         table.indexes.push(filled({
            name,
            type: name === 'PRIMARY' ? 'PRIMARY' : Number(group[0].non_unique) ? 'INDEX' : 'UNIQUE',
            parts: group.map(({ col, expression, sub_part: prefix, direction }) => filled({
               column: col ?? undefined,
               expression: col === null ? this._expression(expression ?? '') : undefined,
               prefix: prefix && !isKeyed ? Number(prefix) : undefined,
               modifiers: direction === 'D' ? 'DESC' : undefined
            })),
            method,
            comment,
            extra: visible === 'NO' || ignored === 'YES' ? 'INVISIBLE' : undefined
         }));
      });

      tables.group(rows.foreigns, (table, group) => {
         const [first] = group;
         table.foreigns.push({
            name: first.name,
            columns: group.map(({ col }) => col),
            refSchema: first.ref_schema,
            refTable: first.ref_table,
            refColumns: group.map(({ ref_col: column }) => column),
            onUpdate: first.on_update,
            onDelete: first.on_delete
         });
      });

      const checkTables = new Map(rows.checkTables.map(row => [row.name, row]));
      for (const { tab, name, clause, level } of rows.checks) {
         tables.get(tab ?? checkTables.get(name)?.tab)?.checks.push(filled({
            name,
            clause: this._expression(clause),
            // Written with the column: it has the name of that
            isGeneratedName: level === 'Column' || undefined,
            extra: checkTables.get(name)?.enforced === 'NO' ? 'NOT ENFORCED' : undefined
         }));
      }
   }

   private _objects (rows: { [K in keyof MySQLRows]: MySQLRows[K][] }): SnapshotObject[] {
      const parametersOf = (routine: MySQLRows['routines']) => rows.parameters
         .filter(parameter => parameter.routine === routine.name && parameter.type === routine.type && Number(parameter.position) > 0)
         .map(({ mode, name, dtd }) => words(routine.type === 'PROCEDURE' && mode, this._id(name), dtd))
         .join(', ');
      const orderKey = ({ tab, timing, event }: MySQLRows['triggers']) => JSON.stringify([tab, timing, event]);

      return [
         ...rows.routines.filter(({ body }) => body !== null).map((routine): SnapshotObject => filled({
            type: routine.type === 'FUNCTION' ? 'function' : 'procedure',
            name: routine.name,
            definition: words(`(${parametersOf(routine)})`, routine.returns && `RETURNS ${routine.returns}`, routine.is_deterministic === 'YES' && 'DETERMINISTIC', routine.data_access) + `\n${routine.body}`,
            definer: routine.definer,
            comment: routine.comment,
            properties: { security: routine.security }
         })),
         ...rows.views.filter(({ definition }) => definition).map((view): SnapshotObject => ({
            type: 'view',
            name: view.name,
            definition: view.definition,
            definer: view.definer,
            properties: { security: view.security, ...(view.check_option === 'NONE' ? {} : { checkOption: view.check_option }) }
         })),
         ...rows.triggers.filter(({ statement }) => statement !== null).map((trigger): SnapshotObject => filled({
            type: 'trigger',
            name: trigger.name,
            table: trigger.tab,
            definition: `${trigger.timing} ${trigger.event} FOR EACH ROW\n${trigger.statement}`,
            definer: trigger.definer,
            // It matters only with others for the same event
            properties: rows.triggers.filter(other => orderKey(other) === orderKey(trigger)).length > 1 ? { order: String(trigger.position) } : undefined
         })),
         ...rows.events.map((event): SnapshotObject => filled({
            type: 'scheduler',
            name: event.name,
            definition: words(
               event.type === 'ONE TIME' ? `AT '${event.execute_at}'` : `EVERY ${event.every} ${event.unit}`,
               event.starts && `STARTS '${event.starts}'`,
               event.ends && `ENDS '${event.ends}'`,
               `ON COMPLETION ${event.completion}`
            ) + `\nDO ${event.body}`,
            definer: event.definer,
            comment: event.comment,
            properties: { state: event.status }
         }))
      ];
   }
}
