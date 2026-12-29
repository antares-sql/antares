import * as antares from 'common/interfaces/antares';
import * as exporter from 'common/interfaces/exporter';
import * as importer from 'common/interfaces/importer';

import { DatabaseClient } from './core/contracts';
import type { MigrationInput, MigrationWriter } from './core/MigrationWriter';
import type { QueryDialect } from './core/QueryDialect';
import type { RowCheckInput, RowCheckWriter } from './core/RowCheckWriter';
import type { SchemaReader } from './core/SchemaReader';
import type { SchemaWriter, SchemaWriterOptions } from './core/SchemaWriter';
import type { SnapshotReader, SnapshotReaderOptions } from './core/SnapshotReader';

/** Implementation of a database engine (engines/<engine>/index.ts) */
export interface Engine {
   createClient (args: antares.ClientParams): DatabaseClient;
   /** SQL dump (export worker). The client is connected */
   createExporter? (client: DatabaseClient, tables: exporter.TableParams[], options: exporter.ExportOptions): antares.Exporter;
   /** SQL file import (import worker) */
   createImporter? (client: DatabaseClient, options: importer.ImportOptions): Promise<antares.Importer>;
   /** Tables of a schema for a copy to another engine */
   createSchemaReader (client: DatabaseClient): SchemaReader;
   /** Structure of a schema, to compare it with another one */
   createSnapshotReader (client: DatabaseClient, options: SnapshotReaderOptions): SnapshotReader;
   /** SQL of the tables converted from another engine */
   createSchemaWriter (options: SchemaWriterOptions): SchemaWriter;
   /** Schema of the names without one in a script, where the current schema can't be changed: the user can't choose it */
   getScriptSchema? (client: DatabaseClient): Promise<string>;
   /**
    * What a dump creates besides the objects of the structure (types, domains, sequences), as `type name` and definition,
    * empty if it doesn't matter: a copy uses the ones already in the destination, if they are the same
    */
   getSharedObjects? (client: DatabaseClient, schema: string): Promise<Record<string, string>>;
   /** Roles the security policies of a schema are for, that the server of the destination doesn't have */
   getMissingRoles? (source: DatabaseClient, schema: string, target: DatabaseClient): Promise<string[]>;
   /** Throws if a copy can't create the security policies of its tables. `replaced`: the ones it drops in the destination */
   checkPolicies? (source: DatabaseClient, target: DatabaseClient, params: { schema: string; targetSchema: string; tables: string[]; replaced: string[]; hasFunctions: boolean }): Promise<void>;
   /** Sequences of the structure of a schema, with the tables that number their rows with them */
   getSequenceUsers? (client: DatabaseClient, schema: string): Promise<Record<string, string[]>>;
   /** Creates an empty database file, where there is none yet */
   createDatabaseFile? (databasePath: string): Promise<void>;
}

/** What writes a script for an engine, without connecting to it: its driver is not loaded (engines/<engine>/script.ts) */
export interface ScriptEngine {
   createDialect (client: antares.ClientCode): QueryDialect;
   createSchemaWriter (options: SchemaWriterOptions): SchemaWriter;
   /** Script with the differences between two schemas (customization `schemaMigration`) */
   createMigrationWriter? (input: MigrationInput): MigrationWriter;
   /** Queries that count the rows the script would stop for. With the one above */
   createRowCheckWriter? (input: RowCheckInput): RowCheckWriter;
}

/**
 * What the app knows about an engine before using it.
 * Adding an engine = implementing its client (+ optional exporter/importer) and registering it here.
 */
export interface EngineDefinition {
   /** Client codes served by this engine (e.g. mysql + maria) */
   codes: antares.ClientCode[];
   /** Exports and imports run in the main process: a worker thread could not open the database file again */
   transfersInMain?: boolean;
   /** Drivers take tens of MB: an engine is loaded at its first use, never import one statically outside its folder */
   load (): Promise<{ engine: Engine }>;
   loadScript (): Promise<{ script: ScriptEngine }>;
}

const engines: EngineDefinition[] = [
   { codes: ['mysql', 'maria'], load: () => import('./engines/mysql'), loadScript: () => import('./engines/mysql/script') },
   { codes: ['pg'], load: () => import('./engines/postgresql'), loadScript: () => import('./engines/postgresql/script') },
   { codes: ['sqlite'], load: () => import('./engines/sqlite'), loadScript: () => import('./engines/sqlite/script') },
   { codes: ['firebird'], load: () => import('./engines/firebird'), loadScript: () => import('./engines/firebird/script') },
   { codes: ['mssql'], load: () => import('./engines/sqlserver'), loadScript: () => import('./engines/sqlserver/script') },
   { codes: ['duckdb'], load: () => import('./engines/duckdb'), loadScript: () => import('./engines/duckdb/script'), transfersInMain: true }
];

export function getEngine (code: antares.ClientCode): EngineDefinition {
   const engine = engines.find(e => e.codes.includes(code));
   if (!engine)
      throw new Error(`Unknown database client: ${code}`);
   return engine;
}

/** The implementation of an engine, with its driver */
export async function loadEngine (code: antares.ClientCode): Promise<Engine> {
   return (await getEngine(code).load()).engine;
}

export async function loadScriptEngine (code: antares.ClientCode): Promise<ScriptEngine> {
   return (await getEngine(code).loadScript()).script;
}

export async function createClient (args: antares.ClientParams): Promise<DatabaseClient> {
   return (await loadEngine(args.client)).createClient(args);
}

export const registeredClientCodes = (): antares.ClientCode[] => engines.flatMap(e => e.codes);
