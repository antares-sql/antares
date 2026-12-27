import * as antares from 'common/interfaces/antares';

import type { FirebirdSQLClient } from '../../../clients/FirebirdSQLClient';

/** Domains, sequences and exceptions of a database, as `type name` and definition */
export async function getSharedObjects (client: FirebirdSQLClient): Promise<Record<string, string>> {
   const read = async (sql: string) => (await client.raw<antares.QueryResult<Record<string, unknown>>>(sql)).rows;
   const objects: Record<string, string> = {};

   const domains = await read(`
      SELECT TRIM(f.RDB$FIELD_NAME) AS NAME, f.RDB$FIELD_TYPE AS T, f.RDB$FIELD_SUB_TYPE AS ST, f.RDB$FIELD_LENGTH AS L,
         f.RDB$FIELD_PRECISION AS P, f.RDB$FIELD_SCALE AS S, f.RDB$NULL_FLAG AS N, f.RDB$CHARACTER_SET_ID AS CS, f.RDB$COLLATION_ID AS CO,
         f.RDB$DEFAULT_SOURCE AS D, f.RDB$VALIDATION_SOURCE AS V
      FROM RDB$FIELDS f
      WHERE COALESCE(f.RDB$SYSTEM_FLAG, 0) = 0 AND f.RDB$FIELD_NAME NOT STARTING WITH 'RDB$'
   `);
   for (const { NAME, ...definition } of domains)
      objects[`domain ${NAME}`] = JSON.stringify(Object.values(definition).map(value => value === null ? null : String(value).trim()));

   // The value of a sequence is not its definition: the copy moves it forward
   for (const { NAME } of await read('SELECT TRIM(RDB$GENERATOR_NAME) AS NAME FROM RDB$GENERATORS WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0'))
      objects[`sequence ${NAME}`] = '';

   for (const { NAME, MESSAGE } of await read('SELECT TRIM(RDB$EXCEPTION_NAME) AS NAME, RDB$MESSAGE AS MESSAGE FROM RDB$EXCEPTIONS WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0'))
      objects[`exception ${NAME}`] = String(MESSAGE ?? '');

   return objects;
}
