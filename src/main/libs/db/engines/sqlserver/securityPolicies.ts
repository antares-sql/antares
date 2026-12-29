import * as antares from 'common/interfaces/antares';

import type { SQLServerClient } from '../../../clients/SQLServerClient';
import { predicateObjects } from './SQLServerParsers';

export interface SecurityPredicate {
   table: string;
   /** FILTER or BLOCK */
   type: string;
   /** AFTER INSERT, BEFORE UPDATE... null for a filter, or a block of every operation */
   operation: string | null;
   /** Call of its function: ([schema].[function]([column])) */
   definition: string;
}

export interface SecurityPolicy {
   schema: string;
   name: string;
   isEnabled: boolean;
   isSchemaBound: boolean;
   isNotForReplication: boolean;
   predicates: SecurityPredicate[];
}

type PolicyRow = Omit<SecurityPolicy, 'predicates'> & SecurityPredicate & { isTaken: boolean };

/**
 * Security policies on the tables of a schema, with the predicates of `tables` only. A policy can be in another schema:
 * here it has the name for the one of its tables, where a dump writes it
 */
export async function readPolicies (client: SQLServerClient, schema: string, tables: string[]): Promise<SecurityPolicy[]> {
   const { rows } = await client.raw<antares.QueryResult<PolicyRow>>(`
      SELECT SCHEMA_NAME(s.schema_id) AS [schema], s.name, s.is_enabled AS isEnabled, s.is_schema_bound AS isSchemaBound, s.is_not_for_replication AS isNotForReplication,
         o.name AS [table], p.predicate_type_desc AS type, p.operation_desc AS operation, p.predicate_definition AS definition,
         CASE WHEN EXISTS (SELECT 1 FROM sys.objects x WHERE x.name = s.name AND x.schema_id = o.schema_id AND x.object_id <> s.object_id) THEN 1 ELSE 0 END AS isTaken
      FROM sys.security_policies s
      JOIN sys.security_predicates p ON p.object_id = s.object_id
      JOIN sys.objects o ON o.object_id = p.target_object_id
      WHERE o.schema_id = SCHEMA_ID(${client.dialect.quoteString(schema)})
      ORDER BY s.object_id, p.security_predicate_id
   `);

   const policies = new Map<string, SecurityPolicy>();
   for (const { table, type, operation, definition, isTaken, ...policy } of rows) {
      if (!tables.includes(table)) continue;
      const key = JSON.stringify([policy.schema, policy.name]);
      const isMoved = policy.schema !== schema;
      const isRepeated = [...policies].some(([other, { name }]) => other !== key && name.toLowerCase() === policy.name.toLowerCase());
      if (!policies.has(key)) policies.set(key, { ...policy, name: isMoved && (isTaken || isRepeated) ? `${policy.schema}_${policy.name}` : policy.name, predicates: [] });
      policies.get(key).predicates.push({ table, type, operation, definition });
   }
   return [...policies.values()];
}

/** False: the policies are not in the catalog this user sees, not even that there are some */
export async function canSeePolicies (client: SQLServerClient) {
   const { rows: [{ canSee }] } = await client.raw<antares.QueryResult<{ canSee: number }>>('SELECT COALESCE(HAS_PERMS_BY_NAME(DB_NAME(), \'DATABASE\', \'VIEW DEFINITION\'), 0) AS canSee');
   return !!canSee;
}

/** Tables, functions and name of the policies of a copy. `replaced`: tables of the destination it drops */
interface PolicyCopy { schema: string; targetSchema: string; tables: string[]; replaced: string[]; hasFunctions: boolean }

/**
 * Before a copy writes anything: a policy that can't be created in the destination would stop it at the end, and without
 * the policy the rows would be open to everyone
 */
export async function checkPolicies (source: SQLServerClient, target: SQLServerClient, { schema, targetSchema, tables, replaced, hasFunctions }: PolicyCopy) {
   const { dialect } = target;
   const isSource = (name: string) => name.toLowerCase() === schema.toLowerCase();

   for (const { name, predicates } of await readPolicies(source, schema, tables)) {
      for (const used of predicates.flatMap(({ definition }) => predicateObjects(definition))) {
         if (isSource(used.schema) && hasFunctions) continue;
         const ref = `${dialect.quoteIdentifier(isSource(used.schema) ? targetSchema : used.schema)}.${dialect.quoteIdentifier(used.name)}`;
         const { rows: [{ id }] } = await target.raw<antares.QueryResult<{ id: number | null }>>(`SELECT OBJECT_ID(${dialect.quoteString(ref)}) AS id`);
         if (id === null)
            throw new Error(`The security policy "${name}" uses the function ${ref}, that the destination doesn't have: ${isSource(used.schema) ? 'copy the functions too' : 'create it there first'}`);
      }

      // Left without predicates by the replaced tables, it's created again
      const { rows } = await target.raw<antares.QueryResult<{ table: string | null; schema: string | null }>>(`
         SELECT OBJECT_NAME(p.target_object_id) AS [table], OBJECT_SCHEMA_NAME(p.target_object_id) AS [schema]
         FROM sys.objects o LEFT JOIN sys.security_predicates p ON p.object_id = o.object_id
         WHERE o.object_id = OBJECT_ID(${dialect.quoteString(`${dialect.quoteIdentifier(targetSchema)}.${dialect.quoteIdentifier(name)}`)})
         AND (o.type <> 'SP' OR p.object_id IS NOT NULL)
      `);
      if (rows.some(row => !row.table || row.schema !== targetSchema || !replaced.some(table => table.toLowerCase() === row.table.toLowerCase())))
         throw new Error(`"${name}" is a security policy in the source, and the destination already has an object with this name: rename or remove one of them`);
   }
}
