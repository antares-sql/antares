import { SnapshotIndex, SnapshotObject, SnapshotObjectType } from 'common/interfaces/schemaDiff';

import type { SQLServerClient } from '../../../clients/SQLServerClient';
import { filled, noticesOf, SnapshotContent, SnapshotReader, TableSet, words } from '../../core/SnapshotReader';
import { referentialAction, typeLength } from './SQLServerParsers';
import { ViewIndex, viewIndexesQuery, viewIndexesText } from './viewIndexes';

/* eslint-disable camelcase */
interface TypeRow { type_name: string; type_schema: string | null; length: number; precision: number; scale: number }

interface SQLServerRows {
   settings: { collation: string };
   tables: { name: string; comment: string | null; temporal: string | null; in_memory: boolean; is_partitioned: boolean };
   columns: TypeRow & {
      tab: string; name: string; nullable: boolean; value: string | null; seed: string | null; increment: string | null; expression: string | null; persisted: boolean | null; collation: string | null; comment: string | null;
      sparse: boolean; rowguid: boolean; mask: string | null;
   };
   indexes: { tab: string; name: string; type: string; is_primary: boolean; is_unique: boolean; is_constraint: boolean; is_generated: boolean; is_disabled: boolean; predicate: string | null; col: string; descending: boolean; included: boolean };
   viewIndexes: ViewIndex;
   foreigns: { tab: string; name: string; is_generated: boolean; is_disabled: boolean; col: string; ref_schema: string; ref_table: string; ref_col: string; on_update: string; on_delete: string };
   checks: { tab: string; name: string; is_generated: boolean; is_disabled: boolean; definition: string };
   modules: { name: string; type: string; definition: string | null; tab: string | null; is_disabled: boolean | null; comment: string | null };
   sequences: TypeRow & { name: string; start: string; increment: string; min: string; max: string; cycle: boolean };
   types: TypeRow & { name: string; nullable: boolean };
   others: { code: 'synonym' | 'tableTypes' | 'external'; name: string; definition: string | null };
}
/* eslint-enable camelcase */

const MODULE_TYPES: Record<string, SnapshotObjectType> = { V: 'view', P: 'procedure', TR: 'trigger', FN: 'function', IF: 'function', TF: 'function' };

/** The CLR types of the server (GEOMETRY, HIERARCHYID) have no name for their system type */
const typeColumns = (alias: string) => `
   CASE WHEN t.is_user_defined = 1 AND t.is_table_type = 0 THEN t.name ELSE COALESCE(TYPE_NAME(${alias}.system_type_id), t.name) END AS type_name, CASE WHEN t.is_user_defined = 1 THEN SCHEMA_NAME(t.schema_id) END AS type_schema`;

export class SQLServerSnapshotReader extends SnapshotReader<SQLServerClient> {
   private _type (row: TypeRow, isBase = false) {
      if (row.type_schema && !isBase) return `${this._id(row.type_schema)}.${this._id(row.type_name)}`;
      const length = typeLength(row.type_name, Number(row.length), Number(row.precision), Number(row.scale));
      return length ? `${row.type_name}(${length})` : row.type_name;
   }

   protected async _read (schema: string): Promise<SnapshotContent> {
      const id = `SCHEMA_ID(${this._str(schema)})`;
      const comment = (object: string, column = '0') =>
         `(SELECT CONVERT(nvarchar(max), p.value) FROM sys.extended_properties p WHERE p.class = 1 AND p.major_id = ${object} AND p.minor_id = ${column} AND p.name = 'MS_Description')`;

      const rows = await this._all<SQLServerRows>({
         settings: 'SELECT CONVERT(varchar(128), DATABASEPROPERTYEX(DB_NAME(), \'Collation\')) AS collation',
         tables: `
            SELECT o.name, ${comment('o.object_id')} AS comment, NULLIF(o.temporal_type_desc, 'NON_TEMPORAL_TABLE') AS temporal, o.is_memory_optimized AS in_memory,
               CONVERT(bit, CASE WHEN EXISTS (SELECT 1 FROM sys.partitions p WHERE p.object_id = o.object_id AND p.partition_number > 1) THEN 1 ELSE 0 END) AS is_partitioned
            FROM sys.tables o WHERE o.schema_id = ${id} AND o.is_ms_shipped = 0 ORDER BY o.name
         `,
         columns: `
            SELECT o.name AS tab, c.name, ${typeColumns('c')}, c.max_length AS length, c.precision, c.scale, c.is_nullable AS nullable, d.definition AS value,
               CONVERT(varchar(40), i.seed_value) AS seed, CONVERT(varchar(40), i.increment_value) AS increment, k.definition AS expression, k.is_persisted AS persisted,
               c.collation_name AS collation, ${comment('c.object_id', 'c.column_id')} AS comment, c.is_sparse AS sparse, c.is_rowguidcol AS rowguid, m.masking_function AS mask
            FROM sys.columns c
            JOIN sys.tables o ON o.object_id = c.object_id
            JOIN sys.types t ON t.user_type_id = c.user_type_id
            LEFT JOIN sys.default_constraints d ON d.object_id = c.default_object_id
            LEFT JOIN sys.identity_columns i ON i.object_id = c.object_id AND i.column_id = c.column_id
            LEFT JOIN sys.computed_columns k ON k.object_id = c.object_id AND k.column_id = c.column_id
            LEFT JOIN sys.masked_columns m ON m.object_id = c.object_id AND m.column_id = c.column_id AND m.is_masked = 1
            WHERE o.schema_id = ${id} ORDER BY o.name, c.column_id
         `,
         indexes: `
            SELECT o.name AS tab, x.name, x.type_desc AS type, x.is_primary_key AS is_primary, x.is_unique, CONVERT(bit, CASE WHEN k.object_id IS NULL THEN 0 ELSE 1 END) AS is_constraint,
               ISNULL(k.is_system_named, 0) AS is_generated, x.is_disabled, x.filter_definition AS predicate, c.name AS col, ic.is_descending_key AS descending, ic.is_included_column AS included
            FROM sys.indexes x
            JOIN sys.objects o ON o.object_id = x.object_id
            LEFT JOIN sys.key_constraints k ON k.parent_object_id = x.object_id AND k.unique_index_id = x.index_id
            LEFT JOIN sys.index_columns ic ON ic.object_id = x.object_id AND ic.index_id = x.index_id AND (ic.key_ordinal > 0 OR ic.is_included_column = 1 OR x.type NOT IN (1, 2))
            LEFT JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
            WHERE o.schema_id = ${id} AND o.type = 'U' AND o.is_ms_shipped = 0 AND x.type > 0 AND x.is_hypothetical = 0 ORDER BY o.name, x.name, ic.is_included_column, ic.key_ordinal, ic.index_column_id
         `,
         viewIndexes: viewIndexesQuery(`i.object_id IN (SELECT v.object_id FROM sys.views v WHERE v.schema_id = ${id})`),
         foreigns: `
            SELECT o.name AS tab, f.name, f.is_system_named AS is_generated, f.is_disabled, c.name AS col, SCHEMA_NAME(r.schema_id) AS ref_schema, r.name AS ref_table, rc.name AS ref_col,
               f.update_referential_action_desc AS on_update, f.delete_referential_action_desc AS on_delete
            FROM sys.foreign_keys f
            JOIN sys.tables o ON o.object_id = f.parent_object_id
            JOIN sys.tables r ON r.object_id = f.referenced_object_id
            JOIN sys.foreign_key_columns k ON k.constraint_object_id = f.object_id
            JOIN sys.columns c ON c.object_id = k.parent_object_id AND c.column_id = k.parent_column_id
            JOIN sys.columns rc ON rc.object_id = k.referenced_object_id AND rc.column_id = k.referenced_column_id
            WHERE o.schema_id = ${id} ORDER BY o.name, f.name, k.constraint_column_id
         `,
         checks: `
            SELECT o.name AS tab, k.name, k.is_system_named AS is_generated, k.is_disabled, k.definition
            FROM sys.check_constraints k JOIN sys.tables o ON o.object_id = k.parent_object_id WHERE o.schema_id = ${id} ORDER BY o.name, k.name
         `,
         modules: `
            SELECT o.name, RTRIM(o.type) AS type, m.definition, CASE WHEN o.type = 'TR' THEN OBJECT_NAME(o.parent_object_id) END AS tab, t.is_disabled, ${comment('o.object_id')} AS comment
            FROM sys.objects o
            JOIN sys.sql_modules m ON m.object_id = o.object_id
            LEFT JOIN sys.triggers t ON t.object_id = o.object_id
            WHERE o.schema_id = ${id} AND o.is_ms_shipped = 0 AND o.type IN (${Object.keys(MODULE_TYPES).map(type => this._str(type)).join(', ')}) ORDER BY o.name
         `,
         sequences: `
            SELECT s.name, ${typeColumns('s')}, 0 AS length, s.precision, ISNULL(s.scale, 0) AS scale, CONVERT(varchar(40), s.start_value) AS start, CONVERT(varchar(40), s.increment) AS increment,
               CONVERT(varchar(40), s.minimum_value) AS min, CONVERT(varchar(40), s.maximum_value) AS max, s.is_cycling AS cycle
            FROM sys.sequences s JOIN sys.types t ON t.user_type_id = s.user_type_id WHERE s.schema_id = ${id} ORDER BY s.name
         `,
         types: `
            SELECT t.name, TYPE_NAME(t.system_type_id) AS type_name, NULL AS type_schema, t.max_length AS length, t.precision, t.scale, t.is_nullable AS nullable
            FROM sys.types t WHERE t.schema_id = ${id} AND t.is_user_defined = 1 AND t.is_table_type = 0 AND t.is_assembly_type = 0 ORDER BY t.name
         `,
         others: `
            SELECT 'synonym' AS code, name, base_object_name AS definition FROM sys.synonyms WHERE schema_id = ${id}
            UNION ALL SELECT 'tableTypes', name, NULL FROM sys.table_types WHERE schema_id = ${id}
            UNION ALL SELECT 'external', name, NULL FROM sys.objects WHERE schema_id = ${id} AND type IN ('PC', 'FS', 'FT', 'TA', 'AF')
            ORDER BY 1, 2
         `
      });

      const tables = new TableSet(rows.tables.map(table => ({
         name: table.name,
         comment: table.comment ?? undefined,
         properties: filled({ temporal: table.temporal ?? undefined, inMemory: table.in_memory ? 'yes' : undefined })
      })));
      this._addTableItems(tables, rows);

      const others = (code: string) => rows.others.filter(row => row.code === code);
      const isSensitive = /_(?:CS|BIN|BIN2)(?:_|$)/i.test(rows.settings[0].collation);
      return {
         caseSensitive: { objects: isSensitive, columns: isSensitive },
         tables: tables.list,
         objects: this._objects(rows),
         notices: noticesOf({
            partitions: [
               ...rows.tables.filter(({ is_partitioned: isPartitioned }) => isPartitioned).map(({ name }) => name),
               ...new Set(rows.viewIndexes.filter(({ partition_column: column }) => column !== null).map(({ view }) => view))
            ],
            tableTypes: others('tableTypes').map(({ name }) => name),
            external: others('external').map(({ name }) => name),
            unreadable: rows.modules.filter(({ definition }) => definition === null).map(({ name }) => name)
         })
      };
   }

   private _index (group: SQLServerRows['indexes'][]): SnapshotIndex {
      const [first] = group;
      const include = group.filter(({ included, col }) => included && col).map(({ col }) => col);
      return filled<SnapshotIndex>({
         name: first.name,
         type: first.is_primary ? 'PRIMARY' : first.is_unique ? 'UNIQUE' : 'INDEX',
         parts: group.filter(({ included, col }) => !included && col).map(({ col, descending }) => filled({ column: col, modifiers: descending ? 'DESC' : undefined })),
         method: first.type,
         include: include.length ? include : undefined,
         where: first.predicate ?? undefined,
         isConstraint: first.is_constraint || undefined,
         isGeneratedName: first.is_generated || undefined,
         extra: first.is_disabled ? 'DISABLED' : undefined
      });
   }

   private _addTableItems (tables: TableSet, rows: { [K in keyof SQLServerRows]: SQLServerRows[K][] }) {
      for (const column of rows.columns) {
         tables.get(column.tab)?.columns.push(filled({
            name: column.name,
            type: this._type(column),
            nullable: column.nullable,
            default: column.value ?? undefined,
            autoIncrement: column.seed === null ? undefined : `IDENTITY(${column.seed},${column.increment})`,
            generated: column.expression === null ? undefined : { expression: column.expression, stored: !!column.persisted },
            collation: column.collation ?? undefined,
            comment: column.comment ?? undefined,
            extra: words(column.sparse && 'SPARSE', column.rowguid && 'ROWGUIDCOL', column.mask && `MASKED ${column.mask}`)
         }));
      }

      tables.group(rows.indexes, (table, group) => table.indexes.push(this._index(group)));

      tables.group(rows.foreigns, (table, group) => {
         const [first] = group;
         table.foreigns.push(filled({
            name: first.name,
            columns: group.map(({ col }) => col),
            refSchema: first.ref_schema,
            refTable: first.ref_table,
            refColumns: group.map(({ ref_col: column }) => column),
            onUpdate: referentialAction(first.on_update),
            onDelete: referentialAction(first.on_delete),
            isGeneratedName: first.is_generated || undefined,
            extra: first.is_disabled ? 'DISABLED' : undefined
         }));
      });

      for (const check of rows.checks) {
         tables.get(check.tab)?.checks.push(filled({
            name: check.name, clause: check.definition, isGeneratedName: check.is_generated || undefined, extra: check.is_disabled ? 'DISABLED' : undefined
         }));
      }
   }

   private _objects (rows: { [K in keyof SQLServerRows]: SQLServerRows[K][] }): SnapshotObject[] {
      return [
         ...rows.types.map((type): SnapshotObject => ({ type: 'type', name: type.name, definition: `FROM ${this._type(type, true)} ${type.nullable ? 'NULL' : 'NOT NULL'}` })),
         ...rows.sequences.map((sequence): SnapshotObject => ({
            type: 'sequence',
            name: sequence.name,
            definition: words(
               `AS ${this._type(sequence)} START WITH ${sequence.start} INCREMENT BY ${sequence.increment} MINVALUE ${sequence.min} MAXVALUE ${sequence.max}`, sequence.cycle && 'CYCLE'
            )
         })),
         ...rows.modules.filter(({ definition }) => definition !== null).map((module): SnapshotObject => filled({
            indexComments: module.type === 'V' ? Object.fromEntries(rows.viewIndexes.filter(({ view }) => view === module.name).map(({ name, comment }) => [name, comment ?? ''])) : undefined,
            type: MODULE_TYPES[module.type],
            name: module.name,
            table: module.tab ?? undefined,
            definition: module.definition,
            comment: module.comment ?? undefined,
            properties: module.is_disabled ? { state: 'disabled' } : module.type === 'V' ? filled({ indexes: viewIndexesText(rows.viewIndexes.filter(({ view }) => view === module.name)) }) : undefined
         })),
         ...rows.others.filter(({ code }) => code === 'synonym').map(({ name, definition }): SnapshotObject => ({ type: 'synonym', name, definition }))
      ];
   }
}
