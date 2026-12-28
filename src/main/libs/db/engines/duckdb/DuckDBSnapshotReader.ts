import { SnapshotObject } from 'common/interfaces/schemaDiff';

import type { DuckDBClient } from '../../../clients/DuckDBClient';
import { filled, SnapshotContent, SnapshotReader, TableSet, words } from '../../core/SnapshotReader';
import { parseCollations, parseGeneratedExpression, parseIndexExpression, parseTriggerBody, parseViewSelect } from './DuckDBParsers';

interface DuckDBRows {
   tables: { name: string; comment: string | null; sql: string | null };
   columns: { tab: string; name: string; type: string; value: string | null; nullable: boolean; isGenerated: boolean; expression: string | null; comment: string | null };
   constraints: { tab: string; name: string; type: string; expression: string | null; columns: string; refTable: string | null; refColumns: string | null };
   indexes: { tab: string; name: string; isUnique: boolean; expressions: string; comment: string | null };
   views: { name: string; sql: string; comment: string | null };
   types: { name: string; kind: string; labels: string | null; comment: string | null };
   sequences: { name: string; increment: string; min: string; max: string; cycle: boolean; comment: string | null };
   triggers: { name: string; tab: string; timing: string; event: string; columns: string | null; sql: string };
}

const listOf = (json: string | null) => JSON.parse(json ?? '[]') as string[];

export class DuckDBSnapshotReader extends SnapshotReader<DuckDBClient> {
   /** On the connections of the app: a transaction could not go on after an attached database that can't be reached */
   protected async _query<T> (sql: string): Promise<T[]> {
      this._throwIfStopped();
      const rows = await this._client.catalogRows<T>(sql);
      this._throwIfStopped();
      return rows;
   }

   protected async _read (schema: string): Promise<SnapshotContent> {
      const inSchema = `database_name = ${this._str(this._client.catalog)} AND schema_name = ${this._str(schema)}`;
      const rows = await this._all<DuckDBRows>({
         tables: `SELECT table_name AS name, comment, sql FROM duckdb_tables() WHERE ${inSchema} AND NOT internal ORDER BY table_name`,
         columns: `
            SELECT table_name AS tab, column_name AS name, data_type AS type, column_default AS value, is_nullable AS nullable, is_generated AS "isGenerated", generation_expression AS expression, comment
            FROM duckdb_columns() WHERE ${inSchema} AND NOT internal ORDER BY table_name, column_index
         `,
         constraints: `
            SELECT table_name AS tab, constraint_name AS name, constraint_type AS type, expression, to_json(constraint_column_names)::VARCHAR AS columns, referenced_table AS "refTable",
               to_json(referenced_column_names)::VARCHAR AS "refColumns"
            FROM duckdb_constraints() WHERE ${inSchema} AND constraint_type <> 'NOT NULL' ORDER BY table_name, constraint_index
         `,
         indexes: `
            SELECT table_name AS tab, index_name AS name, is_unique AS "isUnique", to_json(expressions::VARCHAR[])::VARCHAR AS expressions, comment
            FROM duckdb_indexes() WHERE ${inSchema} ORDER BY table_name, index_name
         `,
         views: `SELECT view_name AS name, sql, comment FROM duckdb_views() WHERE ${inSchema} AND NOT internal ORDER BY view_name`,
         types: `SELECT type_name AS name, logical_type AS kind, to_json(labels)::VARCHAR AS labels, comment FROM duckdb_types() WHERE ${inSchema} AND NOT internal ORDER BY type_name`,
         sequences: `
            SELECT sequence_name AS name, increment_by::VARCHAR AS increment, min_value::VARCHAR AS min, max_value::VARCHAR AS max, cycle, comment
            FROM duckdb_sequences() WHERE ${inSchema} AND NOT temporary ORDER BY sequence_name
         `,
         triggers: `
            SELECT trigger_name AS name, table_name AS tab, action_timing AS timing, event_manipulation AS event, array_to_string(columns, ', ') AS columns, sql
            FROM duckdb_triggers() WHERE ${inSchema} ORDER BY table_name, trigger_name
         `
      });
      this._throwIfStopped();
      // The catalog has the content only of the ENUM ones
      const others = rows.types.filter(({ kind }) => kind !== 'ENUM');
      const [texts = {}] = others.length
         ? await this._query<Record<string, string>>(`SELECT ${others.map(({ name }, i) => `typeof(NULL::${this._client.dialect.objectRef(schema, name)}) AS t${i}`).join(', ')}`)
         : [];
      const typeTexts = new Map(others.map(({ name }, i) => [name, texts[`t${i}`]]));
      const macros = await this._client.getMacros(schema);

      const tables = new TableSet(rows.tables.map(({ name, comment }) => ({ name, comment: comment ?? undefined })));
      this._addTableItems(tables, rows);
      const comment = ({ comment }: { comment: string | null }) => comment ?? undefined;

      return {
         caseSensitive: { objects: false, columns: false },
         tables: tables.list,
         objects: [
            ...rows.types.map((type): SnapshotObject => filled({
               type: 'type', name: type.name, comment: comment(type), definition: type.kind === 'ENUM' ? `ENUM (${listOf(type.labels).map(label => this._str(label)).join(', ')})` : typeTexts.get(type.name) ?? type.kind
            })),
            // Not the value it starts from: the catalog has only the next one
            ...rows.sequences.map((sequence): SnapshotObject => filled({
               type: 'sequence',
               name: sequence.name,
               comment: comment(sequence),
               definition: words(`INCREMENT ${sequence.increment} MINVALUE ${sequence.min} MAXVALUE ${sequence.max}`, sequence.cycle && 'CYCLE')
            })),
            ...macros.map((macro): SnapshotObject => ({
               ...filled({ type: 'function', name: macro.name, definition: macro.sql, comment: macro.comment }),
               ...(macro.isTable ? { signature: 'TABLE' } : {}) // It can have the name of another one
            })),
            ...rows.views.map((view): SnapshotObject => filled({ type: 'view', name: view.name, definition: parseViewSelect(view.sql, view.name), comment: comment(view) })),
            ...rows.triggers.map((trigger): SnapshotObject => ({
               type: 'trigger', name: trigger.name, table: trigger.tab, definition: `${words(trigger.timing, trigger.event, trigger.columns && `OF ${trigger.columns}`)}\n${parseTriggerBody(trigger.sql)}`
            }))
         ],
         notices: []
      };
   }

   private _addTableItems (tables: TableSet, rows: { [K in keyof DuckDBRows]: DuckDBRows[K][] }) {
      const collations = new Map(rows.tables.map(({ name, sql }) => [name, parseCollations(sql ?? '')]));
      for (const column of rows.columns) {
         tables.get(column.tab)?.columns.push(filled({
            name: column.name,
            type: column.type,
            nullable: column.nullable,
            default: column.isGenerated ? undefined : column.value ?? undefined,
            generated: column.isGenerated ? { expression: parseGeneratedExpression(column.expression, column.type), stored: false } : undefined,
            collation: collations.get(column.tab)?.get(column.name),
            comment: column.comment ?? undefined
         }));
      }

      for (const constraint of rows.constraints) {
         const table = tables.get(constraint.tab);
         if (!table) continue;
         const columns = listOf(constraint.columns);
         // DuckDB chooses all of these names
         const base = { name: constraint.name, isGeneratedName: true };
         if (constraint.type === 'CHECK') table.checks.push({ ...base, clause: constraint.expression });
         else if (constraint.type === 'FOREIGN KEY')
            table.foreigns.push({ ...base, columns, refTable: constraint.refTable, refColumns: listOf(constraint.refColumns), onUpdate: 'NO ACTION', onDelete: 'NO ACTION' });
         else table.indexes.push({ ...base, type: constraint.type === 'PRIMARY KEY' ? 'PRIMARY' : 'UNIQUE', parts: columns.map(column => ({ column })), isConstraint: true });
      }

      for (const index of rows.indexes) {
         const table = tables.get(index.tab);
         table?.indexes.push(filled({
            name: index.name,
            type: index.isUnique ? 'UNIQUE' : 'INDEX',
            parts: listOf(index.expressions).map(parseIndexExpression).map(text => table.columns.some(({ name }) => name === text) ? { column: text } : { expression: text }),
            comment: index.comment ?? undefined
         }));
      }
   }
}
