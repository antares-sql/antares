/**
 * The engines, loaded up front so tests can create clients without waiting.
 * The app loads them at first use (EngineRegistry, checked by tests/unit/db/registry.spec.ts)
 */
import { ClientCode, ClientParams } from '../../src/common/interfaces/antares';
import type { Engine } from '../../src/main/libs/db/EngineRegistry';
import { engine as duckdb } from '../../src/main/libs/db/engines/duckdb';
import { engine as firebird } from '../../src/main/libs/db/engines/firebird';
import { engine as mysql } from '../../src/main/libs/db/engines/mysql';
import { engine as postgresql } from '../../src/main/libs/db/engines/postgresql';
import { engine as sqlite } from '../../src/main/libs/db/engines/sqlite';
import { engine as sqlserver } from '../../src/main/libs/db/engines/sqlserver';

const engines: Record<ClientCode, Engine> = { mysql, maria: mysql, pg: postgresql, sqlite, firebird, mssql: sqlserver, duckdb };

export const getEngine = (code: ClientCode) => engines[code];
export const createClient = (args: ClientParams) => engines[args.client].createClient(args);
