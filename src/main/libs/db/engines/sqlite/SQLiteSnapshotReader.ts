import { SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';

import type { SQLiteClient } from '../../../clients/SQLiteClient';
import { filled, noticesOf, SnapshotContent, SnapshotReader, TableSet, words } from '../../core/SnapshotReader';
import { conflictKey, findAutoIncrementColumn, parseGeneratedColumns, parseIndexParts, parseIndexWhere, parseTableDefinition, TableDetails } from './SQLiteParsers';

interface SQLiteRows {
   objects: { type: string; name: string; tab: string; sql: string | null };
   tables: { name: string; type: string; wr: number; strict: number };
   columns: { tab: string; name: string; type: string; notnull: number; value: string | null; pk: number; hidden: number };
   indexes: { tab: string; name: string; isUnique: number; origin: 'c' | 'u' | 'pk'; col: string | null; cid: number; desc: number; coll: string };
   foreigns: { tab: string; name: number; refTable: string; col: string; refCol: string | null; onUpdate: string; onDelete: string };
}

/** Columns SQLite shows in a table but that the user didn't write (the ones of the virtual tables) */
const HIDDEN = 1;

export class SQLiteSnapshotReader extends SnapshotReader<SQLiteClient> {
   protected async _read (schema: string): Promise<SnapshotContent> {
      const master = `${this._id(schema)}.sqlite_master`;
      const name = this._str(schema);
      const rows = await this._all<SQLiteRows>({
         objects: `SELECT type, name, tbl_name AS tab, sql FROM ${master} WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name`,
         tables: `SELECT name, type, wr, strict FROM pragma_table_list WHERE schema = ${name}`,
         columns: `
            SELECT m.name AS tab, c.name, c.type, c."notnull", c.dflt_value AS value, c.pk, c.hidden FROM ${master} m, pragma_table_xinfo(m.name, ${name}) c
            WHERE m.type = 'table' ORDER BY m.name, c.cid
         `,
         indexes: `
            SELECT m.name AS tab, i.name, i."unique" AS isUnique, i.origin, x.name AS col, x.cid, x."desc", x.coll
            FROM ${master} m, pragma_index_list(m.name, ${name}) i, pragma_index_xinfo(i.name, ${name}) x WHERE m.type = 'table' AND x.key = 1 ORDER BY m.name, i.name, x.seqno
         `,
         foreigns: `
            SELECT m.name AS tab, f.id AS name, f."table" AS refTable, f."from" AS col, f."to" AS refCol, f.on_update AS onUpdate, f.on_delete AS onDelete
            FROM ${master} m, pragma_foreign_key_list(m.name, ${name}) f WHERE m.type = 'table' ORDER BY m.name, f.id, f.seq
         `
      });

      const kinds = new Map(rows.tables.map(table => [table.name, table]));
      const ofKind = (kind: string) => rows.objects.filter(({ type, name }) => type === 'table' && kinds.get(name)?.type === kind);
      const sources = new Map(rows.objects.filter(({ type }) => type === 'table').map(({ name, sql }) => [name, sql]));
      const tables = new TableSet(ofKind('table').map(({ name }) => ({
         name,
         properties: filled({ strict: Number(kinds.get(name).strict) ? 'yes' : undefined, withoutRowid: Number(kinds.get(name).wr) ? 'yes' : undefined })
      })));
      this._addTableItems(tables, rows, sources);

      return {
         caseSensitive: { objects: false, columns: false },
         tables: tables.list,
         objects: rows.objects.filter(({ type }) => type === 'view' || type === 'trigger').map(({ type, name, tab, sql }): SnapshotObject => ({
            type: type as 'view' | 'trigger',
            name,
            ...(type === 'trigger' ? { table: tab } : {}),
            definition: sql ?? ''
         })),
         notices: noticesOf({ virtualTables: ofKind('virtual').map(({ name }) => name) })
      };
   }

   private _addTableItems (tables: TableSet, rows: { [K in keyof SQLiteRows]: SQLiteRows[K][] }, sources: Map<string, string | null>) {
      const columnsOf = new Map<string, SQLiteRows['columns'][]>();
      for (const column of rows.columns) columnsOf.set(column.tab, [...columnsOf.get(column.tab) ?? [], column]);
      const primaryKey = (table: string) => (columnsOf.get(table) ?? []).filter(({ pk }) => Number(pk)).sort((a, b) => Number(a.pk) - Number(b.pk)).map(({ name }) => name);
      const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
      const detailsOf = new Map<string, TableDetails>();
      /** ABORT is what it does anyway */
      const conflict = (table: string, ...key: Parameters<typeof conflictKey>) => detailsOf.get(table).conflicts[conflictKey(...key)]?.replace('ON CONFLICT ABORT', '') || undefined;
      const modifiersOf = (table: SnapshotTable, { col, desc, coll }: SQLiteRows['indexes']) => {
         const collation = table.columns.find(column => column.name === col)?.collation ?? 'BINARY';
         return words(!sameName(coll, collation) && `COLLATE ${coll}`, Number(desc) && 'DESC') || undefined;
      };

      for (const table of tables.list) {
         const sql = sources.get(table.name);
         const columns = columnsOf.get(table.name) ?? [];
         const details = parseTableDefinition(sql);
         const generated = parseGeneratedColumns(sql);
         const autoIncrement = findAutoIncrementColumn(sql, columns);
         detailsOf.set(table.name, details);
         table.columns.push(...columns.filter(({ hidden }) => Number(hidden) !== HIDDEN).map(column => filled({
            name: column.name,
            type: column.type,
            nullable: !Number(column.notnull),
            default: column.value ?? undefined,
            autoIncrement: column.name === autoIncrement ? 'AUTOINCREMENT' : undefined,
            generated: Number(column.hidden) ? { expression: generated[column.name] ?? '', stored: Number(column.hidden) === 3 } : undefined,
            collation: details.collations[column.name],
            extra: Number(column.notnull) && conflict(table.name, 'NOT NULL', [column.name]) ? `NOT NULL ${conflict(table.name, 'NOT NULL', [column.name])}` : undefined
         })));
         table.checks.push(...details.checks);
         const key = primaryKey(table.name);
         // The one that is the number of the row has no index
         const parts = rows.indexes.filter(({ tab, origin }) => tab === table.name && origin === 'pk');
         if (key.length) {
            table.indexes.push({
               name: '',
               type: 'PRIMARY',
               parts: key.map(column => {
                  const part = parts.find(({ col }) => col === column);
                  return filled({ column, modifiers: part && modifiersOf(table, part) });
               }),
               isConstraint: true,
               ...filled({ extra: conflict(table.name, 'PRIMARY', key) })
            });
         }
      }

      const indexSources = new Map(rows.objects.filter(({ type }) => type === 'index').map(({ name, sql }) => [name, sql]));
      tables.group(rows.indexes.filter(({ origin }) => origin !== 'pk'), (table, group) => {
         const [{ name, isUnique, origin }] = group;
         const sql = indexSources.get(name);
         const written = sql ? parseIndexParts(sql) : [];
         table.indexes.push(filled({
            name,
            type: Number(isUnique) ? 'UNIQUE' : 'INDEX',
            parts: group.map((part, i) => filled({
               column: Number(part.cid) >= 0 ? part.col : undefined,
               expression: Number(part.cid) >= 0 ? undefined : written[i] ?? 'rowid',
               modifiers: modifiersOf(table, part)
            })),
            where: sql ? parseIndexWhere(sql) ?? undefined : undefined,
            isConstraint: origin === 'u' || undefined,
            extra: origin === 'u' ? conflict(table.name, 'UNIQUE', group.map(({ col }) => col)) : undefined
         }));
      });

      const foreigns = rows.foreigns.map(row => ({ ...row, name: String(row.name) }));
      tables.group(foreigns, (table, group) => {
         const [first] = group;
         // Without columns it's the primary key of the other table
         const refColumns = first.refCol === null ? primaryKey([...columnsOf.keys()].find(name => sameName(name, first.refTable)) ?? '') : group.map(({ refCol }) => refCol);
         const written = detailsOf.get(table.name).deferrals;
         table.foreigns.push({
            name: '',
            ...filled({
               columns: group.map(({ col }) => col),
               refTable: first.refTable,
               refColumns,
               onUpdate: first.onUpdate,
               onDelete: first.onDelete,
               extra: written[written.length - 1 - Number(first.name)]?.replace(/^NOT DEFERRABLE.*/, '') // The last one written is the first
            })
         });
      });
   }
}
