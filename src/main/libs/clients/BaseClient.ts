import * as antares from 'common/interfaces/antares';
import { querySplitter } from 'common/libs/sqlUtils';
import { featuresVersion, isVersionInRange, VersionRange } from 'common/libs/versionUtils';
import mysql from 'mysql2/promise';
import * as pg from 'pg';

import { DdlGenerator } from '../db/core/DdlGenerator';
import { QueryBuilder } from '../db/core/QueryBuilder';
import { Clause, QueryDialect } from '../db/core/QueryDialect';
import { ipcLogger, LoggerLevel } from '../misc/ipcLogger';

export abstract class BaseClient {
   _client: antares.ClientCode;
   protected _cUid: string
   protected _params: mysql.ConnectionOptions | pg.ClientConfig | { databasePath: string; readonly: boolean; memoryId?: string };
   protected _poolSize: number;
   protected _logger: (args: {content: string; cUid: string; level: LoggerLevel}) => void;
   protected _querySplitter: (sql: string, client: antares.ClientCode) => string[];
   /** Renders query builder objects to this engine's SQL */
   protected abstract readonly _dialect: QueryDialect;
   /** Builds this engine's DDL */
   protected abstract readonly _ddl: DdlGenerator;
   /** Server of the connection, read on connect (loadServerVersion) */
   protected _serverVersion?: antares.ServerVersion;

   constructor (args: antares.ClientParams) {
      this._client = args.client;
      this._cUid = args.uid;
      this._params = args.params;
      this._poolSize = args.poolSize || undefined;
      this._logger = args.logger || ipcLogger;
      this._querySplitter = args.querySplitter || querySplitter;
   }

   /** Server host (undefined for file databases) */
   get host (): string | undefined {
      return 'host' in this._params ? this._params.host as string : undefined;
   }

   get isReadOnly (): boolean {
      return 'readonly' in this._params && !!this._params.readonly;
   }

   /** Whether a script of the tab, run with autocommit, left its transaction open: the tab keeps its connection until it ends */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   hasOpenTransaction (_tabUid: string): boolean {
      return false;
   }

   get dialect () {
      return this._dialect;
   }

   /** Server of the connection: undefined until loadServerVersion() succeeds */
   get serverVersion (): antares.ServerVersion | undefined {
      return this._serverVersion;
   }

   abstract getVersion (): Promise<antares.ServerVersion>;

   /** Reads the server version and keeps it as a property of the connection (throws if it can't be read) */
   async loadServerVersion (): Promise<antares.ServerVersion> {
      this._serverVersion = await this.getVersion();
      this._ddl.serverVersion = featuresVersion(this._serverVersion);
      this._onServerVersion(this._serverVersion);
      return this._serverVersion;
   }

   /** Engines adapt to the server here (e.g. MySQL/MariaDB dialect); nothing by default */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _onServerVersion (_version: antares.ServerVersion): void {
      // Engines without server differences
   }

   /** Whether the connected server is in a version range; false if the version is unknown and the range is not empty */
   isServerVersionInRange (range: VersionRange): boolean {
      return isVersionInRange(featuresVersion(this._serverVersion), range);
   }

   /** A new, independent query builder bound to this connection */
   query () {
      return new QueryBuilder(this._dialect, this);
   }

   // Fluent shortcuts: every chain starts a new QueryBuilder, so no state is shared between queries

   schema (schema: string) {
      return this.query().schema(schema);
   }

   select (...args: Clause[]) {
      return this.query().select(...args);
   }

   from (table: string) {
      return this.query().from(table);
   }

   into (table: string) {
      return this.query().into(table);
   }

   delete (table: string) {
      return this.query().delete(table);
   }

   where (...args: Clause[]) {
      return this.query().where(...args);
   }

   update (...args: Clause[]) {
      return this.query().update(...args);
   }

   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   insert (rows: Record<string, any>[]) {
      return this.query().insert(rows);
   }

   abstract raw<T = antares.QueryResult> (sql: string, args?: antares.QueryParams): Promise<T>;
}
