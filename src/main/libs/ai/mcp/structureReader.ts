import { AiConnectionPolicy } from 'common/interfaces/ai';
import * as antares from 'common/interfaces/antares';
import { isTableExcluded } from 'common/libs/aiPolicy';

import { DatabaseClient, hasCapability } from '../../db/core/contracts';

/*
 * Read-only view of a connection's structure for the AI tools.
 * The only place that maps the clients' introspection results to what the agent sees.
 */

export interface AiTableSummary { schema: string; name: string; type: 'table' | 'view'; comment: string }
export interface AiColumn { name: string; type: string; nullable: boolean; default: string | null; key: string; comment: string }
export interface AiIndex { name: string; type: string; columns: string[] }
export interface AiForeignKey { name: string; columns: string[]; refSchema: string; refTable: string; refColumns: string[] }
export interface AiTableDescription extends AiTableSummary {
   columns: AiColumn[];
   indexes: AiIndex[];
   foreignKeys: AiForeignKey[];
   /** `null` when the engine can't produce the DDL */
   ddl: string | null;
}

export interface StructureReader {
   engine (): Promise<{ client: antares.ClientCode; version: string }>;
   listSchemas (): Promise<string[]>;
   listTables (schema: string): Promise<AiTableSummary[]>;
   /** `null` = not found */
   describeTable (schema: string, table: string): Promise<AiTableDescription | null>;
   /** Databases of other connections attached to this one (DuckDB): never shown to the agent */
   attachedDatabases? (): Promise<string[]>;
}

interface StructureRow { name: string; attached?: { name?: string }; tables: { name: string; type: string; comment?: string }[] }
interface IndexRow { name: string; column: string; type: string }

/** Groups rows by `key`, keeping first-seen order */
function groupBy<T> (rows: T[], key: (row: T) => string): Map<string, T[]> {
   const groups = new Map<string, T[]>();
   for (const row of rows) {
      const k = key(row);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(row);
   }
   return groups;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function clientStructureReader (client: DatabaseClient): StructureReader {
   let schemaNames: Promise<string[]> | null = null;
   let rootRows: Promise<StructureRow[]> | null = null;
   /** Schemas without their elements, read once */
   const roots = () => (rootRows ??= client.getStructure(new Set()).then(rows => (rows || []) as StructureRow[]));
   const tablesCache = new Map<string, Promise<AiTableSummary[]>>();

   const listSchemas = () => {
      if (!schemaNames) {
         schemaNames = (async () => {
            // An attached database belongs to another connection, with an AI policy of its own
            return (await roots()).filter(s => !s.attached).map(s => s.name);
         })();
      }
      return schemaNames;
   };

   const listTables = async (schema: string): Promise<AiTableSummary[]> => {
      // Names come from the agent: only schemas reported by the server ever reach the client (some build SQL with them)
      if (!(await listSchemas()).includes(schema)) return [];

      if (!tablesCache.has(schema)) {
         tablesCache.set(schema, (async () => {
            const structure = await client.getStructure(new Set([schema])) as StructureRow[];
            const found = (structure || []).find(s => s.name === schema);
            return (found?.tables || []).map(t => ({
               schema,
               name: t.name,
               type: (String(t.type).toLowerCase().includes('view') ? 'view' : 'table') as AiTableSummary['type'],
               comment: t.comment || ''
            }));
         })());
      }
      return tablesCache.get(schema);
   };

   return {
      async attachedDatabases () {
         return [...new Set((await roots()).filter(s => s.attached?.name).map(s => s.attached.name))];
      },

      async engine () {
         const version = await client.getVersion() as { name?: string; number?: string } | null;
         return {
            client: client._client,
            version: [version?.name, version?.number].filter(Boolean).join(' ').trim()
         };
      },

      listSchemas,

      listTables,

      async describeTable (schema, table) {
         const summary = (await listTables(schema)).find(t => sameName(t.name, table));
         if (!summary) return null;

         const ref = { schema, table: summary.name };
         const [columns, indexes, keys] = await Promise.all([
            client.getTableColumns(ref) as Promise<antares.TableField[]>,
            client.getTableIndexes(ref) as Promise<IndexRow[]>,
            client.getKeyUsage(ref) as Promise<antares.TableForeign[]>
         ]);

         let ddl: string | null = null;
         if (hasCapability(client, 'tableDdl')) {
            try {
               const result = await client.getTableDll(ref);
               ddl = typeof result === 'string' ? result : null;
            }
            catch (_) {}
         }

         return {
            ...summary,
            columns: (columns || []).map(c => ({
               name: c.name,
               type: c.type,
               nullable: !!c.nullable,
               default: c.default ?? null,
               key: c.key || '',
               comment: c.comment || ''
            })),
            indexes: [...groupBy(indexes || [], i => i.name)].map(([name, rows]) => ({
               name,
               type: rows[0].type,
               columns: rows.map(r => r.column)
            })),
            foreignKeys: [...groupBy(keys || [], k => String(k.constraintName))].map(([name, rows]) => ({
               name,
               columns: rows.map(r => r.field),
               refSchema: rows[0].refSchema || schema,
               refTable: rows[0].refTable,
               refColumns: rows.map(r => r.refField)
            })),
            ddl
         };
      }
   };
}

/** Applies the connection's exclusions: excluded tables don't exist for whoever uses the returned reader */
export function filteredReader (reader: StructureReader, policy: AiConnectionPolicy): StructureReader {
   if (!policy.excludedTables.length) return reader;

   return {
      engine: () => reader.engine(),
      listSchemas: () => reader.listSchemas(),
      attachedDatabases: () => reader.attachedDatabases?.() ?? Promise.resolve([]),
      async listTables (schema) {
         return (await reader.listTables(schema)).filter(t => !isTableExcluded(policy, t.schema, t.name));
      },
      async describeTable (schema, table) {
         if (isTableExcluded(policy, schema, table)) return null;
         const description = await reader.describeTable(schema, table);
         if (!description) return null;
         return {
            ...description,
            foreignKeys: description.foreignKeys.filter(fk => !isTableExcluded(policy, fk.refSchema || schema, fk.refTable))
         };
      }
   };
}
