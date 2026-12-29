import * as antares from 'common/interfaces/antares';

import type { PostgreSQLClient } from '../../../clients/PostgreSQLClient';

/** Roles named by the row-level security policies of a schema that the server of the destination doesn't have */
export async function getMissingRoles (source: PostgreSQLClient, schema: string, target: PostgreSQLClient): Promise<string[]> {
   const read = async (client: PostgreSQLClient, sql: string) =>
      (await client.raw<antares.QueryResult<{ name: string }>>(sql)).rows.map(({ name }) => name);

   const used = await read(source, `
      SELECT DISTINCT r.rolname AS name
      FROM pg_catalog.pg_policy p
      JOIN pg_catalog.pg_class c ON c.oid = p.polrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_catalog.pg_roles r ON r.oid = ANY(p.polroles)
      WHERE n.nspname = ${source.dialect.quoteString(schema)}
   `);
   if (!used.length) return [];
   const known = await read(target, 'SELECT rolname AS name FROM pg_catalog.pg_roles');
   return used.filter(role => !known.includes(role));
}
