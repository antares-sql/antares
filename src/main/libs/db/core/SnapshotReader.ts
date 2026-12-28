import * as antares from 'common/interfaces/antares';
import { SchemaSnapshot, SnapshotNotice, SnapshotNoticeCode, SnapshotTable } from 'common/interfaces/schemaDiff';

import { DatabaseClient } from './contracts';

export interface SnapshotReaderOptions {
   /** The queries run as if they were of this tab: they can be cancelled, and have a connection (and a transaction) of their own. Who asks closes it */
   tabUid: string;
   signal?: AbortSignal;
   /** Queries read so far */
   onProgress?: (done: number, total: number) => void;
}

type Queries<T> = { [K in keyof T]: string | null };
type Rows<T> = { [K in keyof T]: T[K][] };

/** What an engine reads: the rest is the same for all of them */
export type SnapshotContent = Omit<SchemaSnapshot, 'format' | 'client' | 'version' | 'name'>;

/**
 * Structure of a schema for a comparison, with the texts of the server. A few queries for the whole schema, never one for
 * each table: there can be thousands. Every engine extends it (engines/<engine>/<Engine>SnapshotReader.ts).
 */
export abstract class SnapshotReader<C extends DatabaseClient = DatabaseClient> {
   protected readonly _client: C;
   private readonly _options: SnapshotReaderOptions;

   constructor (client: C, options: SnapshotReaderOptions) {
      this._client = client;
      this._options = options;
   }

   protected _str (value: string) {
      return this._client.dialect.quoteString(value);
   }

   protected _id (name: string) {
      return this._client.dialect.quoteIdentifier(name);
   }

   protected _throwIfStopped () {
      this._options.signal?.throwIfAborted();
   }

   protected async _query<T> (sql: string): Promise<T[]> {
      this._throwIfStopped();
      const { rows } = await this._client.raw<antares.QueryResult<T>>(sql, { split: false, autocommit: false, tabUid: this._options.tabUid });
      this._throwIfStopped();
      return rows;
   }

   /** Rows of each query, none for the ones this server can't answer (null) */
   protected async _all<T> (queries: Queries<T>): Promise<Rows<T>> {
      const entries = Object.entries(queries) as [keyof T, string | null][];
      const result = {} as Rows<T>;
      for (const [i, [key, sql]] of entries.entries()) {
         result[key] = sql === null ? [] : await this._query<T[typeof key]>(sql);
         this._options.onProgress?.(i + 1, entries.length);
      }
      return result;
   }

   protected abstract _read (schema: string): Promise<SnapshotContent>;

   async read (schema: string): Promise<SchemaSnapshot> {
      const version = this._client.serverVersion ?? await this._client.getVersion();
      return { format: 1, client: this._client._client, version: version.number, name: schema, ...await this._read(schema) };
   }
}

/** Only the keys with a value: a snapshot can be saved, and most of them are empty */
export function filled<T extends object> (object: T): T {
   return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== '')) as T;
}

/** Texts one after the other, without the empty ones */
export const words = (...texts: (string | false | null | undefined)[]) => texts.filter(Boolean).join(' ');

/** Empty tables, to fill with the rows of the other queries */
export class TableSet {
   readonly list: SnapshotTable[];
   private readonly _byName: Map<string, SnapshotTable>;

   constructor (tables: Omit<SnapshotTable, 'columns' | 'indexes' | 'foreigns' | 'checks'>[]) {
      this.list = tables.map((table): SnapshotTable => ({ ...filled(table), columns: [], indexes: [], foreigns: [], checks: [] }));
      this._byName = new Map(this.list.map(table => [table.name, table]));
   }

   /** undefined for the rows of what is not a table (views, partitions) */
   get (name: string) {
      return this._byName.get(name);
   }

   /** Rows with one column each, as one item of the table: an index, a foreign key */
   group<R extends { tab: string; name: string }> (rows: R[], add: (table: SnapshotTable, group: R[]) => void) {
      const groups = new Map<string, R[]>();
      for (const row of rows) {
         const key = JSON.stringify([row.tab, row.name]);
         const group = groups.get(key);
         if (group) group.push(row);
         else groups.set(key, [row]);
      }
      for (const group of groups.values()) {
         const table = this.get(group[0].tab);
         if (table) add(table, group);
      }
   }
}

/** Only the ones with something in them */
export const noticesOf = (names: Partial<Record<SnapshotNoticeCode, string[]>>): SnapshotNotice[] =>
   (Object.entries(names) as [SnapshotNoticeCode, string[]][]).filter(([, list]) => list.length).map(([code, list]) => ({ code, names: list }));
