
import { ClientsFactory } from '../../src/main/libs/ClientsFactory';

/** Name of the DuckDB database the fixtures are recorded from: it's in the introspection queries */
export const OFFLINE_DUCKDB_CATALOG = 'antares-it';

/** A client that is never connected: queries are served by a fake raw() (see rawRecorder) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function offlineClient (engine: 'mysql' | 'maria' | 'pg' | 'sqlite' | 'firebird' | 'mssql' | 'duckdb'): any {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const client: any = ClientsFactory.getClient({ client: engine, uid: 'offline', params: {} as never });
   if (engine === 'duckdb') client.dialect.catalog = OFFLINE_DUCKDB_CATALOG;
   return client;
}

/** Rebuilds params serialized in fixtures (Sets are stored as { $set: [...] }) */
export const deserializeParams = (params: unknown[]) =>
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   params.map((p: any) => p && Array.isArray(p.$set) ? new Set(p.$set) : p);
