import * as antares from 'common/interfaces/antares';

import type { PostgreSQLClient } from '../../../clients/PostgreSQLClient';

/** Types and aggregates of a schema (not of extensions): the structure has neither. As `type name` and definition */
export async function getSharedObjects (client: PostgreSQLClient, schema: string): Promise<Record<string, string>> {
   const { rows } = await client.raw<antares.QueryResult<{ name: string }>>(`
      SELECT t.typname AS name
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = ${client.dialect.quoteString(schema)}
      AND (t.typtype IN ('e', 'd', 'r') OR (t.typtype = 'c' AND EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c')))
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e')
   `);

   // Names in the schema are written with it or not, depending on the search_path
   const unqualified = (text: string) => text
      .split(`${client.dialect.quoteIdentifier(schema)}.`).join('')
      .split(`${schema}.`).join('');

   const objects: Record<string, string> = {};
   for (const { name } of rows) {
      const details = { ...await client.getUserTypeInformations({ schema, userType: name }), schema: '' };
      objects[`type ${name}`] = JSON.stringify(details, (_key, value) => typeof value === 'string' ? unqualified(value) : value);
   }

   const { rows: aggregates } = await client.raw<antares.QueryResult<{ name: string; arguments: string; definition: string }>>(`
      SELECT p.proname AS name, pg_get_function_identity_arguments(p.oid) AS arguments,
         concat_ws(' ', a.aggtransfn, format_type(a.aggtranstype, NULL), a.aggfinalfn, a.aggsortop, a.agginitval) AS definition
      FROM pg_aggregate a
      JOIN pg_proc p ON p.oid = a.aggfnoid
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = ${client.dialect.quoteString(schema)}
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
   `);
   for (const aggregate of aggregates)
      objects[`aggregate ${aggregate.name}(${unqualified(aggregate.arguments)})`] = unqualified(aggregate.definition);
   return objects;
}
