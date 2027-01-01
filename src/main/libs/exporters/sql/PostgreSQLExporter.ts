import * as antares from 'common/interfaces/antares';
import * as exporter from 'common/interfaces/exporter';
import { PLAIN_NUMBER } from 'common/libs/sqlLiterals';
import * as pg from 'pg';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import QueryStream = require('pg-query-stream');

import { PostgreSQLClient } from '../../clients/PostgreSQLClient';
import { whileConnected } from '../../db/core/whileConnected';
import { unqualifiedRoutine } from '../../db/engines/postgresql/PostgreSQLParsers';
import { PostgreSQLTypes } from '../../db/engines/postgresql/PostgreSQLTypes';
import { DataColumn, SqlExporter, TableReference, ValueFormatter } from './SqlExporter';

interface ColumnInfo {
   name: string;
   type: string;
   notnull: boolean;
   default: string | null;
   /** '' | 'a' (ALWAYS) | 'd' (BY DEFAULT) */
   identity: string;
   /** '' | 's' (STORED) | 'v' (VIRTUAL) */
   generated: string;
   collation: string | null;
   /** pg_type.typcategory */
   category: string;
   comment: string | null;
}

interface SequenceInfo {
   /** Qualified, to read it */
   source: string;
   /** As written in the dump: qualified only if it is in another schema */
   name: string;
   type: string;
   start: string;
   increment: string;
   min: string;
   max: string;
   cache: string;
   cycle: boolean;
   /** Column owning the sequence (serial or identity) */
   owner: string | null;
   /** 'a': serial (OWNED BY), 'i': identity, null: sequence used by a default but not owned by the table */
   deptype: string | null;
   lastValue: string;
   isCalled: boolean;
}

/** Table a partition belongs to, or a table inherits from */
interface ParentTable {
   name: string;
   /** FOR VALUES ... of a partition */
   bound: string | null;
}

interface TableInfo {
   oid: number;
   /** RANGE (...), LIST (...) or HASH (...) of a partitioned table */
   partitionKey: string | null;
   /** Row-level security. `force`: for the owner of the table too */
   rowSecurity: { isEnabled: boolean; isForced: boolean };
   parents: ParentTable[];
   columns: ColumnInfo[];
   sequences: SequenceInfo[];
}

/** pg_get_indexdef() of an index of a partitioned table: with ONLY it would not reach the partitions */
const INDEX_ON_ONLY = /^(CREATE (?:UNIQUE )?INDEX (?:"(?:[^"]|"")*"|[^\s"]+) ON )ONLY /;

/**
 * SQL dump of a schema. The names of its objects are not qualified, so that it goes in the schema of the search_path
 * (the one chosen at import): only the ones of other schemas are.
 */
export default class PostgreSQLExporter extends SqlExporter {
   protected _client: PostgreSQLClient;
   private readonly _types = new PostgreSQLTypes();
   /**
    * Connection of the dump, like pg_dump: one REPEATABLE READ read only transaction (all the rows come from
    * the same snapshot). Its search_path is the exported schema: the definitions read from the catalog are qualified only
    * for the objects of the others
    */
   private _connection?: pg.Client;
   private readonly _tableInfos = new Map<string, Promise<TableInfo>>();
   /** Tables with GENERATED ALWAYS identity columns: their INSERT statements need OVERRIDING SYSTEM VALUE */
   private readonly _overridingTables = new Set<string>();
   /** The schema has objects of extensions (e.g. public): the dump uses them, but doesn't create them */
   private _hasExtensions = false;
   /**
    * After the rows of all the tables, in this order: the indexes, the partitions and the inheritance, the indexes of the
    * partitioned tables (the ones their partitions already have are recognized, and keep their names), the foreign keys
    */
   private readonly _postTables = { indexes: '', parents: '', partitionedIndexes: '', foreignKeys: '' };

   constructor (client: PostgreSQLClient, tables: exporter.TableParams[], options: exporter.ExportOptions) {
      super(tables, options);

      this._client = client;
   }

   get host () {
      return this._client.host;
   }

   quoteName (name: string) {
      return `"${name.replaceAll('"', '""')}"`;
   }

   quoteString (value: string) {
      return this._client.dialect.quoteString(value);
   }

   /** Qualified name, to read from the exported schema */
   private _source (name: string) {
      return `${this.quoteName(this.schemaName)}.${this.quoteName(name)}`;
   }

   async prepare () {
      this._connection = await this._client.getConnection() as pg.Client;
      // Without a listener, an error of the connection (e.g. server restart) would crash the worker
      this._connection.on('error', () => null);

      for (const sql of [
         'SET statement_timeout = 0',
         'SET lock_timeout = 0',
         'SET idle_in_transaction_session_timeout = 0',
         // Output formats that can be read back by any server (as pg_dump does)
         'SET DateStyle = ISO',
         'SET IntervalStyle = postgres',
         'SET extra_float_digits = 3',
         // An error, in place of a dump without the rows that the policies hide to this user (as pg_dump does)
         'SET row_security = off',
         `SELECT pg_catalog.set_config('search_path', ${this.quoteString(this.quoteName(this.schemaName))}, false)`,
         'BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY'
      ])
         await this._connection.query(sql);

      const [{ found }] = await this._query<{ found: boolean }>(`
         SELECT EXISTS (
            SELECT 1 FROM pg_catalog.pg_depend d
            JOIN pg_catalog.pg_namespace n ON n.nspname = $1
            LEFT JOIN pg_catalog.pg_type t ON d.classid = 'pg_catalog.pg_type'::pg_catalog.regclass AND t.oid = d.objid
            LEFT JOIN pg_catalog.pg_proc p ON d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND p.oid = d.objid
            LEFT JOIN pg_catalog.pg_class c ON d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND c.oid = d.objid
            LEFT JOIN pg_catalog.pg_opclass o ON d.classid = 'pg_catalog.pg_opclass'::pg_catalog.regclass AND o.oid = d.objid
            LEFT JOIN pg_catalog.pg_operator op ON d.classid = 'pg_catalog.pg_operator'::pg_catalog.regclass AND op.oid = d.objid
            WHERE d.deptype = 'e' AND n.oid IN (t.typnamespace, p.pronamespace, c.relnamespace, o.opcnamespace, op.oprnamespace)
         ) AS found
      `, [this.schemaName]);
      this._hasExtensions = found;
   }

   /**
    * SQL creating objects that can use the ones of extensions in the exported schema, whose names are not qualified:
    * the source schema is added to the search_path for these statements only. All the others (DROP, INSERT, ALTER...)
    * must never see it: a name missing in the destination would be found there, and they would change the source objects.
    */
   private _withExtensions (sql: string) {
      if (!this._hasExtensions || !sql) return sql;

      const current = 'pg_catalog.quote_ident(pg_catalog.current_schema())';
      const setPath = (value: string) => `SELECT pg_catalog.set_config('search_path', ${value}, false);\n`;
      return `${setPath(`${current} || ${this.quoteString(`, ${this.quoteName(this.schemaName)}`)}`)}${sql}${sql.endsWith('\n') ? '' : '\n'}${setPath(current)}`;
   }

   async cleanup () {
      const connection = this._connection;
      this._connection = undefined;
      await connection?.end().catch((): null => null);
   }

   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   private async _query<T = any> (sql: string, params: unknown[] = []): Promise<T[]> {
      const { rows } = await this._connection.query(sql, params);
      return rows;
   }

   /** The rows of a partitioned table are in its partitions: they are the ones that refer, and that are referred to */
   protected _readReferences () {
      return this._query<TableReference>(`
         WITH RECURSIVE referenced (root, oid) AS (
            SELECT confrelid, confrelid FROM pg_catalog.pg_constraint WHERE contype = 'f'
            UNION
            SELECT r.root, i.inhrelid
            FROM referenced r
            JOIN pg_catalog.pg_class p ON p.oid = r.oid AND p.relkind = 'p'
            JOIN pg_catalog.pg_inherits i ON i.inhparent = r.oid
         )
         SELECT DISTINCT t.relname AS table, rt.relname AS "refTable"
         FROM pg_catalog.pg_constraint c
         JOIN pg_catalog.pg_class t ON t.oid = c.conrelid AND t.relkind <> 'p'
         JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
         JOIN referenced r ON r.root = c.confrelid
         JOIN pg_catalog.pg_class rt ON rt.oid = r.oid AND rt.relkind <> 'p' AND rt.relnamespace = t.relnamespace
         WHERE c.contype = 'f' AND n.nspname = $1
         ORDER BY 1, 2
      `, [this.schemaName]);
   }

   async getSqlHeader () {
      let dump = await super.getSqlHeader();
      dump += `


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;\n\n\n`;

      if (this._options.includeSchema) {
         const name = this.quoteName(this.targetSchema);
         dump += `CREATE SCHEMA IF NOT EXISTS ${name};\nSELECT pg_catalog.set_config('search_path', ${this.quoteString(name)}, false);\n\n`;
      }

      dump += await this.getCreateTypes();

      return dump;
   }

   protected getPostTables () {
      const { indexes, parents, partitionedIndexes, foreignKeys } = this._postTables;
      return indexes + parents + partitionedIndexes + foreignKeys;
   }

   /** The dump creates the table */
   private _isCreated (tableName: string) {
      return this._tables.some(({ table, includeStructure }) => table === tableName && includeStructure);
   }

   /** Columns and sequences of a table, read once */
   private _tableInfo (tableName: string) {
      if (!this._tableInfos.has(tableName))
         this._tableInfos.set(tableName, this._readTableInfo(tableName));
      return this._tableInfos.get(tableName);
   }

   private async _readTableInfo (tableName: string): Promise<TableInfo> {
      const hasPartitions = this._serverSince('10');
      const [table] = await this._query<{ oid: number; partitionKey: string | null; bound: string | null; isEnabled: boolean; isForced: boolean }>(`
         SELECT c.oid, c.relrowsecurity AS "isEnabled", c.relforcerowsecurity AS "isForced",
            ${hasPartitions ? 'pg_catalog.pg_get_partkeydef(c.oid)' : 'NULL'} AS "partitionKey",
            ${hasPartitions ? 'pg_catalog.pg_get_expr(c.relpartbound, c.oid)' : 'NULL'} AS bound
         FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relname = $2
      `, [this.schemaName, tableName]);

      if (!table) throw new Error(`Table "${this.schemaName}"."${tableName}" not found`);

      // The ones of other schemas are not part of the dump
      const parents = await this._query<{ name: string }>(`
         SELECT c.relname AS name
         FROM pg_catalog.pg_inherits i
         JOIN pg_catalog.pg_class c ON c.oid = i.inhparent
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE i.inhrelid = $1 AND n.nspname = $2
         ORDER BY i.inhseqno
      `, [table.oid, this.schemaName]);

      const columns = await this._query<ColumnInfo>(`
         SELECT a.attname AS name,
            pg_catalog.format_type(a.atttypid, a.atttypmod) AS type,
            a.attnotnull AS notnull,
            pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS default,
            ${this._serverSince('10') ? 'a.attidentity' : '\'\''} AS identity,
            ${this._serverSince('12') ? 'a.attgenerated' : '\'\''} AS generated,
            CASE WHEN a.attcollation <> t.typcollation AND a.attcollation <> 0
               THEN pg_catalog.quote_ident(cn.nspname) || '.' || pg_catalog.quote_ident(co.collname)
            END AS collation,
            t.typcategory AS category,
            pg_catalog.col_description(a.attrelid, a.attnum) AS comment
         FROM pg_catalog.pg_attribute a
         JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
         LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
         LEFT JOIN pg_catalog.pg_collation co ON co.oid = a.attcollation
         LEFT JOIN pg_catalog.pg_namespace cn ON cn.oid = co.collnamespace
         WHERE a.attrelid = $1 AND a.attnum > 0 AND NOT a.attisdropped
         ORDER BY a.attnum
      `, [table.oid]);

      // Sequences owned by the columns (serial, identity) and sequences used by the defaults
      const sequences = !this._serverSince('10')
         ? []
         : await this._query<SequenceInfo>(`
         SELECT pg_catalog.quote_ident(sn.nspname) || '.' || pg_catalog.quote_ident(s.relname) AS source,
            CASE WHEN sn.nspname = $2 THEN '' ELSE pg_catalog.quote_ident(sn.nspname) || '.' END || pg_catalog.quote_ident(s.relname) AS name,
            pg_catalog.format_type(ps.seqtypid, NULL) AS type,
            ps.seqstart::text AS start,
            ps.seqincrement::text AS increment,
            ps.seqmin::text AS min,
            ps.seqmax::text AS max,
            ps.seqcache::text AS cache,
            ps.seqcycle AS cycle,
            owner.attname AS owner,
            owner.deptype
         FROM pg_catalog.pg_class s
         JOIN pg_catalog.pg_namespace sn ON sn.oid = s.relnamespace
         JOIN pg_catalog.pg_sequence ps ON ps.seqrelid = s.oid
         LEFT JOIN LATERAL (
            SELECT a.attname, d.deptype
            FROM pg_catalog.pg_depend d
            JOIN pg_catalog.pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
            WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = s.oid
            AND d.refobjid = $1 AND d.deptype IN ('a', 'i')
            LIMIT 1
         ) owner ON true
         WHERE s.relkind = 'S' AND (owner.attname IS NOT NULL OR s.oid IN (
            SELECT d.refobjid
            FROM pg_catalog.pg_depend d
            JOIN pg_catalog.pg_attrdef ad ON ad.oid = d.objid
            WHERE d.classid = 'pg_catalog.pg_attrdef'::pg_catalog.regclass AND ad.adrelid = $1
            AND d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
         ))
         ORDER BY s.oid
      `, [table.oid, this.schemaName]);

      for (const sequence of sequences) {
         const [state] = await this._query<{ lastValue: string; isCalled: boolean }>(
            `SELECT last_value::text AS "lastValue", is_called AS "isCalled" FROM ${sequence.source}`
         );
         sequence.lastValue = state.lastValue;
         sequence.isCalled = state.isCalled;
      }

      return {
         oid: table.oid,
         partitionKey: table.partitionKey,
         rowSecurity: { isEnabled: table.isEnabled, isForced: table.isForced },
         parents: parents.map(({ name }) => ({ name, bound: table.bound })),
         columns,
         sequences
      };
   }

   private _sequenceOptions (sequence: SequenceInfo) {
      return `START WITH ${sequence.start} INCREMENT BY ${sequence.increment} MINVALUE ${sequence.min} MAXVALUE ${sequence.max} CACHE ${sequence.cache}${sequence.cycle ? ' CYCLE' : ''}`;
   }

   async getCreateTable (tableName: string) {
      const { oid, columns, sequences, partitionKey, parents, rowSecurity } = await this._tableInfo(tableName);
      const attached = parents.filter(parent => this._isCreated(parent.name));
      const table = this.quoteName(tableName);
      const identities = new Map(sequences.filter(s => s.deptype === 'i').map(s => [s.owner, s]));
      let sql = '';

      for (const sequence of sequences.filter(s => s.deptype !== 'i'))
         sql += `CREATE SEQUENCE IF NOT EXISTS ${sequence.name} AS ${sequence.type} ${this._sequenceOptions(sequence)};\n`;
      if (sql) sql += '\n';

      const definitions = columns.map(column => {
         let definition = `${this.quoteName(column.name)} ${column.type}`;
         if (column.collation) definition += ` COLLATE ${column.collation}`;

         if (column.generated)
            definition += ` GENERATED ALWAYS AS (${column.default}) ${column.generated === 'v' ? 'VIRTUAL' : 'STORED'}`;
         else if (column.default !== null)
            definition += ` DEFAULT ${column.default}`;

         // Without a sequence it is the one of the partitioned table, that the partition gets when it is attached
         if (column.identity && (identities.has(column.name) || !attached.length)) {
            const sequence = identities.get(column.name);
            definition += ` GENERATED ${column.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY`;
            if (sequence) definition += ` (${this._sequenceOptions(sequence)})`;
         }

         if (column.notnull) definition += ' NOT NULL';
         return definition;
      });

      const constraints = await this._query<{ name: string; type: string; definition: string; refTable: string | null; isLocal: boolean }>(`
         SELECT conname AS name, conislocal AS "isLocal", contype AS type, pg_catalog.pg_get_constraintdef(oid) AS definition,
            (SELECT c.relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
               WHERE c.oid = confrelid AND n.nspname = $2) AS "refTable"
         FROM pg_catalog.pg_constraint
         WHERE conrelid = $1 AND contype IN ('p', 'u', 'c', 'x', 'f')
         ${this._serverSince('11')
      // A foreign key to a partitioned table has one more for each partition
      ? 'AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint p WHERE p.oid = pg_constraint.conparentid AND p.conrelid = pg_constraint.conrelid)'
      : ''}
         ORDER BY CASE contype WHEN 'p' THEN 0 ELSE 1 END, conname
      `, [oid, this.schemaName]);

      for (const constraint of constraints.filter(c => c.type !== 'f'))
         definitions.push(`CONSTRAINT ${this.quoteName(constraint.name)} ${constraint.definition}`);

      sql += this._withExtensions(`CREATE TABLE ${table} (\n   ${definitions.join(',\n   ')}\n)${partitionKey ? ` PARTITION BY ${partitionKey}` : ''};\n`);

      // At once: if something of the dump fails, nobody but the owner can read a table without its policies
      if (rowSecurity.isEnabled) sql += `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;\n`;
      await this._addPolicies(tableName, oid, rowSecurity.isForced);

      for (const sequence of sequences.filter(s => s.deptype === 'a'))
         sql += `ALTER SEQUENCE ${sequence.name} OWNED BY ${table}.${this.quoteName(sequence.owner)};\n`;

      const [{ comment } = { comment: null }] = await this._query<{ comment: string }>('SELECT pg_catalog.obj_description($1, \'pg_class\') AS comment', [oid]);
      if (comment !== null)
         sql += `COMMENT ON TABLE ${table} IS ${this.quoteString(comment)};\n`;
      for (const column of columns.filter(c => c.comment !== null))
         sql += `COMMENT ON COLUMN ${table}.${this.quoteName(column.name)} IS ${this.quoteString(column.comment)};\n`;

      for (const { name, bound } of attached) {
         this._postTables.parents += bound
            ? `ALTER TABLE ONLY ${this.quoteName(name)} ATTACH PARTITION ${table} ${bound};\n`
            : `ALTER TABLE ONLY ${table} INHERIT ${this.quoteName(name)};\n`;
      }
      await this._warnPartitions(tableName, oid, parents, !!partitionKey);

      // Indexes and foreign keys are created after the data of all tables: faster import, any table order
      if (partitionKey) {
         // The ones it inherits, as a partition with partitions of its own, come with the ones of its parent
         for (const index of await this._indexes(oid, attached.length > 0))
            this._postTables.partitionedIndexes += this._withExtensions(`${index.replace(INDEX_ON_ONLY, '$1')};\n`);
      }
      else {
         for (const index of await this._indexes(oid))
            this._postTables.indexes += this._withExtensions(`${index};\n`);
      }

      // The inherited ones come with the partitioned table
      const foreigns = constraints.filter(c => c.type === 'f' && (c.isLocal || !attached.length));
      for (const constraint of foreigns.filter(c => this._canReference(tableName, c.refTable)))
         this._postTables.foreignKeys += `ALTER TABLE ${partitionKey ? '' : 'ONLY '}${table}\n   ADD CONSTRAINT ${this.quoteName(constraint.name)} ${constraint.definition};\n`;

      return sql;
   }

   /**
    * Row-level security policies, also the ones of a table where it's not enabled. At the end of the dump: they can use any
    * other table, view or function, and FORCE would be for the owner that writes the rows too.
    */
   private async _addPolicies (tableName: string, oid: number, isForced: boolean) {
      const { copy } = this._options;
      const table = this.quoteName(tableName);
      const policies = await this._query<{ name: string; command: string; isPermissive: boolean; roles: string[]; using: string | null; check: string | null; comment: string | null }>(`
         SELECT p.polname AS name, p.polpermissive AS "isPermissive",
            CASE p.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END AS command,
            ARRAY(SELECT r.rolname::text FROM pg_catalog.pg_roles r WHERE r.oid = ANY(p.polroles) ORDER BY 1) AS roles,
            pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS using,
            pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS check,
            pg_catalog.obj_description(p.oid, 'pg_policy') AS comment
         FROM pg_catalog.pg_policy p
         WHERE p.polrelid = $1
         ORDER BY p.polname
      `, [oid]);

      let sql = '';
      for (const { name, command, isPermissive, roles, using, check, comment } of policies) {
         // Nobody can be a role that is not there: without it the policy does the same
         const missing = roles.filter(role => copy?.missingRoles?.includes(role));
         for (const role of missing) copy.onWarning({ code: 'policyRoleMissing', table: tableName, policy: name, role });
         const known = roles.filter(role => !missing.includes(role));
         if (missing.length && !known.length) continue; // With no roles it would be for everyone

         const policy = `${this.quoteName(name)} ON ${table}`;
         sql += this._withExtensions(`CREATE POLICY ${policy}${isPermissive ? '' : ' AS RESTRICTIVE'} FOR ${command} TO ${known.map(role => this.quoteName(role)).join(', ') || 'PUBLIC'}` +
            `${using === null ? '' : `\n   USING (${using})`}${check === null ? '' : `\n   WITH CHECK (${check})`};\n`);
         if (comment !== null) sql += `COMMENT ON POLICY ${policy} IS ${this.quoteString(comment)};\n`;
      }
      if (isForced) sql += `ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;\n`;
      if (!sql) return;

      if (!this._postExtrasSql) this._postExtrasSql = `${this.buildComment('Dump of policies\n------------------------------------------------------------')}\n\n`;
      this._postExtrasSql += sql;
   }

   /** A partition copied without its table is an ordinary table; the rows of a partition not copied are missing */
   private async _warnPartitions (tableName: string, oid: number, parents: ParentTable[], isPartitioned: boolean) {
      const { copy } = this._options;
      if (!copy) return;

      for (const { name, bound } of parents)
         if (bound && !this._isCreated(name)) copy.onWarning({ code: 'partitionDetached', table: name, partition: tableName });

      if (!isPartitioned) return;
      const partitions = await this._query<{ schema: string; name: string }>(`
         SELECT n.nspname AS schema, c.relname AS name
         FROM pg_catalog.pg_inherits i
         JOIN pg_catalog.pg_class c ON c.oid = i.inhrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE i.inhparent = $1
         ORDER BY c.relname
      `, [oid]);
      for (const { schema, name } of partitions)
         if (schema !== this.schemaName || !this._isCreated(name)) copy.onWarning({ code: 'partitionMissing', table: tableName, partition: name });
   }

   /** CREATE INDEX statements of the indexes not created by constraints (only the "pretty" ones don't qualify the table) */
   private async _indexes (oid: number, onlyLocal = false) {
      const rows = await this._query<{ definition: string }>(`
         SELECT pg_catalog.pg_get_indexdef(i.indexrelid, 0, true) AS definition
         FROM pg_catalog.pg_index i
         WHERE i.indrelid = $1 AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_constraint c
            WHERE c.conindid = i.indexrelid AND c.conrelid = i.indrelid AND c.contype IN ('p', 'u', 'x')
         )
         ${onlyLocal ? 'AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits h WHERE h.inhrelid = i.indexrelid)' : ''}
         ORDER BY i.indexrelid
      `, [oid]);

      return rows.map(row => row.definition);
   }

   /** Tables are dropped with what depends on them (views, foreign keys): the dump recreates them */
   getDropTable (tableName: string) {
      return `DROP TABLE IF EXISTS ${this.quoteName(tableName)} CASCADE;`;
   }

   async getDataColumns (tableName: string): Promise<DataColumn[]> {
      const { columns } = await this._tableInfo(tableName);

      return columns
         .filter(column => !column.generated)
         .map(column => ({
            name: column.name,
            // Values read as text: exact numbers, dates with time zone and precision, any type (arrays, ranges...)
            select: `${this.quoteName(column.name)}::text`,
            format: this._formatter(column.category)
         }));
   }

   private _formatter (category: string): ValueFormatter {
      const isPlain = category === 'N' || category === 'B'; // Numbers and booleans

      return value => {
         if (value === null) return 'NULL';
         if (isPlain && (PLAIN_NUMBER.test(value as string) || value === 'true' || value === 'false')) return value as string;
         return this.quoteString(value as string);
      };
   }

   getInsertHead (tableName: string, columns: DataColumn[]) {
      const head = `INSERT INTO ${this.quoteName(tableName)} (${columns.map(c => this.quoteName(c.name)).join(', ')})`;
      // Values of GENERATED ALWAYS identity columns
      return `${head}${this._overridingTables.has(tableName) ? ' OVERRIDING SYSTEM VALUE' : ''} VALUES`;
   }

   async writeTableData (tableName: string) {
      const { columns, sequences } = await this._tableInfo(tableName);
      if (columns.some(c => c.identity === 'a'))
         this._overridingTables.add(tableName);

      await super.writeTableData(tableName);

      // Current values of the sequences, also when the table is empty
      let sql = '';
      for (const sequence of sequences) {
         const target = sequence.owner && sequence.deptype
            ? `pg_catalog.pg_get_serial_sequence(${this.quoteString(this.quoteName(tableName))}, ${this.quoteString(sequence.owner)})`
            : this.quoteString(sequence.name);
         // In a copy it could be a sequence of the destination, used by other tables: it only goes forward
         const isForward = this._options.copy && sequence.deptype !== 'i'
            ? ` FROM ${sequence.name} WHERE last_value ${BigInt(sequence.increment) < 0n ? '>' : '<'} ${sequence.lastValue} OR (last_value = ${sequence.lastValue} AND NOT is_called)`
            : '';
         sql += `SELECT pg_catalog.setval(${target}, ${sequence.lastValue}, ${sequence.isCalled})${isForward};\n`;
      }
      if (sql) await this.writeString(`\n${sql}`);
   }

   async * streamRows (tableName: string, columns: DataColumn[]): AsyncIterable<unknown[]> {
      const sql = `SELECT ${columns.map(c => c.select).join(', ')} FROM ${this._options.copy?.mergedTables?.includes(tableName) ? '' : 'ONLY '}${this._source(tableName)}`;
      const connection = this._connection;
      yield * whileConnected<unknown[]>(connection, () => connection.query(new QueryStream(sql, [], { batchSize: 1000, highWaterMark: 1000, rowMode: 'array' })));
   }

   async getCreateTypes () {
      let sqlString = '';
      // Enums, domains, ranges and composite types of the schema (not of extensions), in creation order to respect dependencies
      const { rows: types } = await this._client.raw<antares.QueryResult<{ typname: string }>>(`
         SELECT t.typname
         FROM pg_type t
         JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = ${this._client.dialect.quoteString(this.schemaName)}
         AND (t.typtype IN ('e', 'd', 'r') OR (t.typtype = 'c' AND EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = t.typrelid AND c.relkind = 'c')))
         AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype = 'e')
         ORDER BY t.oid
      `);

      if (types.length) {
         sqlString += this.buildComment('Dump of types\n------------------------------------------------------------') + '\n\n';
         let statements = '';

         for (const { typname } of types) {
            if (this._isInDestination('type', typname)) continue;
            const details = await this._client.getUserTypeInformations({ schema: this.schemaName, userType: typname });
            if (details.kind === 'domain') await this._readDomain(details);
            statements += this._types.createType({ ...details, schema: '' }).map(statement => `${statement};\n`).join('');
         }
         sqlString += this._withExtensions(statements);

         sqlString += '\n';
      }

      return sqlString;
   }

   /** Default and checks with the names of the dump: pg_type.typdefault has the ones of when the domain was created */
   private async _readDomain (domain: antares.UserTypeDetails) {
      const [row] = await this._query<{ oid: number; default: string | null }>(`
         SELECT t.oid, pg_catalog.pg_get_expr(t.typdefaultbin, 0) AS default
         FROM pg_catalog.pg_type t
         JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = $1 AND t.typname = $2
      `, [this.schemaName, domain.name]);
      const checks = await this._query<{ name: string; definition: string }>(`
         SELECT conname AS name, pg_catalog.pg_get_constraintdef(oid) AS definition
         FROM pg_catalog.pg_constraint
         WHERE contypid = $1 AND contype = 'c'
         ORDER BY conname
      `, [row.oid]);

      domain.default = row.default ?? '';
      domain.checks = checks.map(({ name, definition }) => ({ name, clause: this._types.checkClause(definition) }));
   }

   /** Functions, procedures and aggregates of the schema (not of extensions) */
   private async _routines (condition: string) {
      const routines = await this._query<{ oid: number; schema: string; definition: string }>(`
         SELECT p.oid, pg_catalog.quote_ident(n.nspname) AS schema, CASE WHEN p.prokind = 'a' THEN NULL ELSE pg_catalog.pg_get_functiondef(p.oid) END AS definition
         FROM pg_catalog.pg_proc p
         JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = $1 AND ${condition}
         AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_depend d
            WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid AND d.deptype = 'e'
         )
         ORDER BY p.oid
      `, [this.schemaName]);

      return routines.map(({ oid, schema, definition }) => ({ oid, definition: definition && unqualifiedRoutine(definition, schema) }));
   }

   private async _createRoutines (condition: string) {
      const routines = await this._routines(condition);
      return this._withExtensions(routines.map(({ definition }) => `\n${definition.trim()};\n`).join(''));
   }

   /** SQL of the name of a function (regproc would qualify the overloaded ones), qualified only if it is in another schema */
   private _functionName (alias: string) {
      return `CASE WHEN ${alias}n.nspname = $2 THEN '' ELSE pg_catalog.quote_ident(${alias}n.nspname) || '.' END || pg_catalog.quote_ident(${alias}.proname)`;
   }

   async getCreateAggregates () {
      let sqlString = '';

      for (const { oid } of await this._routines('p.prokind = \'a\'')) {
         const [aggregate] = await this._query<{ definition: string; name: string }>(`
            SELECT agg.proname || '(' || pg_catalog.pg_get_function_identity_arguments(agg.oid) || ')' AS name, pg_catalog.format(
               E'CREATE AGGREGATE %s (\n%s\n);',
               pg_catalog.quote_ident(agg.proname) || '(' ||
                  CASE WHEN agg.pronargs = 0 THEN '*' ELSE pg_catalog.pg_get_function_identity_arguments(agg.oid) END || ')',
               pg_catalog.array_to_string(
                  ARRAY[
                     pg_catalog.format(E'\tSFUNC = %s', ${this._functionName('trans')}),
                     pg_catalog.format(E'\tSTYPE = %s', pg_catalog.format_type(aggtranstype, NULL)),
                     CASE aggfinalfn WHEN 0 THEN NULL ELSE pg_catalog.format(E'\tFINALFUNC = %s', ${this._functionName('final')}) END,
                     CASE aggsortop WHEN 0 THEN NULL ELSE pg_catalog.format(E'\tSORTOP = OPERATOR(%s.%s)', pg_catalog.quote_ident(opn.nspname), oprname) END,
                     CASE WHEN agginitval IS NULL THEN NULL ELSE pg_catalog.format(E'\tINITCOND = %L', agginitval) END
                  ],
                  E',\n'
               )
            ) AS definition
            FROM pg_catalog.pg_aggregate
            JOIN pg_catalog.pg_proc agg ON agg.oid = aggfnoid
            JOIN pg_catalog.pg_proc trans ON trans.oid = aggtransfn
            JOIN pg_catalog.pg_namespace transn ON transn.oid = trans.pronamespace
            LEFT JOIN pg_catalog.pg_proc final ON final.oid = aggfinalfn
            LEFT JOIN pg_catalog.pg_namespace finaln ON finaln.oid = final.pronamespace
            LEFT JOIN pg_catalog.pg_operator op ON op.oid = aggsortop
            LEFT JOIN pg_catalog.pg_namespace opn ON opn.oid = op.oprnamespace
            WHERE aggfnoid = $1
         `, [oid, this.schemaName]);

         if (aggregate && !this._isInDestination('aggregate', aggregate.name))
            sqlString += `\n${aggregate.definition}\n`;
      }

      return this._withExtensions(sqlString);
   }

   async getViews () {
      const views = await this._query<{ oid: number; name: string; kind: string; definition: string; options: string[] | null; populated: boolean }>(`
         SELECT c.oid, c.relname AS name, c.relkind AS kind, pg_catalog.pg_get_viewdef(c.oid) AS definition,
            c.reloptions AS options, c.relispopulated AS populated
         FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relkind IN ('v', 'm')
         AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_depend d
            WHERE d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass AND d.objid = c.oid AND d.deptype = 'e'
         )
         ORDER BY c.oid
      `, [this.schemaName]);

      if (!views.length) return '';

      // Views using other views are created after them
      const dependencies = await this._query<{ view: number; ref: number }>(`
         SELECT DISTINCT r.ev_class AS view, d.refobjid AS ref
         FROM pg_catalog.pg_depend d
         JOIN pg_catalog.pg_rewrite r ON r.oid = d.objid
         WHERE d.classid = 'pg_catalog.pg_rewrite'::pg_catalog.regclass
         AND d.refclassid = 'pg_catalog.pg_class'::pg_catalog.regclass
         AND d.refobjid <> r.ev_class AND r.ev_class = ANY($1::pg_catalog.oid[])
      `, [views.map(v => v.oid)]);

      const byOid = new Map(views.map(view => [view.oid, view]));
      const sorted: typeof views = [];
      const visited = new Set<number>();
      const visit = (oid: number) => {
         if (visited.has(oid) || !byOid.has(oid)) return;
         visited.add(oid);
         for (const dependency of dependencies.filter(d => d.view === oid))
            visit(dependency.ref);
         sorted.push(byOid.get(oid));
      };
      views.forEach(view => visit(view.oid));

      let sqlString = '';

      for (const view of sorted) {
         const name = this.quoteName(view.name);
         const definition = view.definition.trim().replace(/;$/, '');
         const options = view.options?.length ? ` WITH (${view.options.join(', ')})` : '';

         if (view.kind === 'm') {
            sqlString += `\nDROP MATERIALIZED VIEW IF EXISTS ${name} CASCADE;\n`;
            const indexes = await this._indexes(view.oid);
            sqlString += this._withExtensions(
               `CREATE MATERIALIZED VIEW ${name}${options} AS\n${definition}\nWITH ${view.populated ? 'DATA' : 'NO DATA'};\n` +
               indexes.map(index => `${index};\n`).join('')
            );
         }
         else {
            sqlString += `\nDROP VIEW IF EXISTS ${name} CASCADE;\n`;
            sqlString += this._withExtensions(`CREATE VIEW ${name}${options} AS\n${definition};\n`);
         }
      }

      return sqlString;
   }

   async getTriggers () {
      // Trigger functions
      let sqlString = await this._createRoutines('p.prokind = \'f\' AND p.prorettype = \'pg_catalog.trigger\'::pg_catalog.regtype');

      const hasParent = this._serverSince('13');
      const triggers = await this._query<{ name: string; table: string; definition: string; enabled: string; parent: string | null }>(`
         SELECT ${hasParent
      ? '(SELECT pc.relname FROM pg_catalog.pg_trigger p JOIN pg_catalog.pg_class pc ON pc.oid = p.tgrelid WHERE p.oid = t.tgparentid)'
      : 'NULL'} AS parent,
            t.tgname AS name, c.relname AS table, pg_catalog.pg_get_triggerdef(t.oid, true) AS definition, t.tgenabled AS enabled
         FROM pg_catalog.pg_trigger t
         JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND NOT t.tgisinternal
         ORDER BY c.relname, t.tgname
      `, [this.schemaName]);

      // The triggers of a partitioned table are created on its partitions too
      const isInherited = ({ table, parent }: typeof triggers[number]) => parent !== null && (this._isCreated(parent) || !this._isCreated(table));

      for (const trigger of triggers.filter(trigger => !this._isExcluded(trigger.table) && !isInherited(trigger))) {
         const table = this.quoteName(trigger.table);
         sqlString += `\nDROP TRIGGER IF EXISTS ${this.quoteName(trigger.name)} ON ${table};\n`;
         sqlString += this._withExtensions(`${trigger.definition};\n`);
         if (trigger.enabled === 'D')
            sqlString += `ALTER TABLE ${table} DISABLE TRIGGER ${this.quoteName(trigger.name)};\n`;
      }

      return sqlString;
   }

   async getFunctions () {
      return await this._createRoutines('p.prokind = \'f\' AND p.prorettype <> \'pg_catalog.trigger\'::pg_catalog.regtype') +
         await this.getCreateAggregates();
   }

   async getRoutines () {
      return this._createRoutines('p.prokind = \'p\'');
   }
}
