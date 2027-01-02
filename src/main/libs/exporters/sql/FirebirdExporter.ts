import { isUtf8 } from 'buffer';
import * as exporter from 'common/interfaces/exporter';
import * as firebird from 'node-firebird';

import { FirebirdSQLClient } from '../../clients/FirebirdSQLClient';
import { dropReferencedTable } from '../../db/engines/firebird/dropReferencedTable';
import { BLOB_TYPE, FIELD_TYPE_COLUMNS, FieldType, INTEGER_TYPES, ParameterType, parameterTypeSql, sqlSecurity, triggerEvent, typeSql } from '../../db/engines/firebird/fieldTypes';
import { DataColumn, SqlExporter, TableReference, ValueFormatter } from './SqlExporter';

interface ColumnInfo extends FieldType {
   name: string;
   /** Domain or system field (RDB$...) */
   source: string;
   notnull: number | null;
   default: string | null;
   computed: string | null;
   /** 0: ALWAYS, 1: BY DEFAULT (Firebird 3+) */
   identity: number | null;
   generator: string | null;
   comment: string | null;
}

interface TableInfo {
   relationType: number | null;
   externalFile: string | null;
   security: boolean | null;
   comment: string | null;
   columns: ColumnInfo[];
}

const DATETIME_TYPES = [12, 13, 35, 28, 29];
const TEXT_TYPES = [14, 37, 40];

/**
 * Firebird dump, a script for isql (and the Antares query editor): PSQL code is written between
 * SET TERM ^ ; and SET TERM ; ^. The structure is read from the system tables, all the rows
 * inside one snapshot transaction.
 */
export default class FirebirdExporter extends SqlExporter {
   protected _client: FirebirdSQLClient;
   protected _multiRowInsert = false; // No multi-row INSERT ... VALUES
   // Procedures are created empty before the views and the triggers that may use them, their body is set at the end
   protected _extraItemsOrder: ('routines' | 'views' | 'triggers')[] = ['routines', 'views', 'triggers'];
   private _db?: firebird.Database;
   private _transaction?: firebird.Transaction;
   private readonly _tableInfos = new Map<string, Promise<TableInfo>>();
   /** Tables with GENERATED ALWAYS identity columns: their INSERT statements need OVERRIDING SYSTEM VALUE */
   private readonly _overridingTables = new Set<string>();

   constructor (client: FirebirdSQLClient, tables: exporter.TableParams[], options: exporter.ExportOptions) {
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
      return `'${value.replaceAll('\'', '\'\'')}'`;
   }

   async prepare () {
      this._db = await this._client.getConnection();
      this._transaction = await new Promise<firebird.Transaction>((resolve, reject) => {
         this._db.transaction(firebird.ISOLATION_REPEATABLE_READ, (err, transaction) => {
            if (err) reject(err);
            else resolve(transaction);
         });
      });
   }

   async cleanup () {
      const { _db: db, _transaction: transaction } = this;
      this._db = undefined;
      this._transaction = undefined;

      if (transaction) await new Promise<void>(resolve => transaction.rollback(() => resolve()));
      db?.detach();
   }

   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   private async _query<T = any> (sql: string, params: unknown[] = []): Promise<T[]> {
      const rows = await new Promise<T[]>((resolve, reject) => {
         this._transaction.query(sql, params, (err, result) => {
            if (err) reject(err);
            else resolve(result as T[]);
         });
      });

      // Text BLOBs (sources of views, triggers...) not read by blobAsText
      for (const row of rows) {
         for (const key in row) {
            const value = row[key] as unknown;
            if (typeof value === 'function') row[key] = (await this._readBlob(value)).toString('utf8') as never;
         }
      }

      return rows;
   }

   /** Content of a BLOB value (node-firebird returns a function reading it) */
   private _readBlob (blob: unknown) {
      return new Promise<Buffer>((resolve, reject) => {
         // Read in the transaction of the dump: (transaction, callback)
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         (blob as any)(this._transaction, (err: Error, _name: string, event: any) => {
            if (err) return reject(err);
            if (!event) return resolve(Buffer.alloc(0));

            const chunks: Buffer[] = [];
            event.on('data', (chunk: Buffer) => chunks.push(chunk));
            event.on('end', () => resolve(Buffer.concat(chunks)));
            event.on('error', reject);
         });
      });
   }

   async getFooter () {
      return `COMMIT;\n\n${await super.getFooter()}\n`;
   }

   /** PSQL statements, terminated by ^ */
   private _psql (statements: string[]) {
      return statements.length ? `SET TERM ^ ;\n\n${statements.join('^\n\n')}^\n\nSET TERM ; ^\n` : '';
   }

   protected _readReferences () {
      return this._query<TableReference>(`
         SELECT DISTINCT TRIM(rc.RDB$RELATION_NAME) AS "table", TRIM(uq.RDB$RELATION_NAME) AS "refTable"
         FROM RDB$RELATION_CONSTRAINTS rc
         JOIN RDB$REF_CONSTRAINTS ref ON ref.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
         JOIN RDB$RELATION_CONSTRAINTS uq ON uq.RDB$CONSTRAINT_NAME = ref.RDB$CONST_NAME_UQ
         WHERE rc.RDB$CONSTRAINT_TYPE = 'FOREIGN KEY'
         ORDER BY 1, 2
      `);
   }

   async getSqlHeader () {
      let dump = await super.getSqlHeader();
      dump += `\n${this.buildComment('Run it with: isql -ch UTF8 -i <file> <database>')}\n\n\n`;
      dump += await this._skippedObjects();

      dump += this._dropReplaced();

      // Objects used by the tables
      dump += await this._domains();
      dump += await this._sequences();
      dump += await this._exceptions();

      return dump;
   }

   /**
    * Functions (PSQL and external) and packages are not in the dumps: they are told, all of them when the dump has code, that
    * can use them, otherwise the ones used by columns, checks, indexes and domains
    */
   private async _skippedObjects () {
      const hasCode = Object.values(this._options.includes).some(Boolean);
      if (!hasCode && !this._tables.some(({ includeStructure }) => includeStructure)) return '';

      // Dependents: 1 view, 2 trigger (also the ones of the checks), 5 procedure, 15 function, 18 and 19 package
      const isTold = (name: string, type: number) => hasCode
         ? ''
         : `AND EXISTS (
         SELECT 1 FROM RDB$DEPENDENCIES d
         WHERE d.RDB$DEPENDED_ON_NAME = ${name} AND d.RDB$DEPENDED_ON_TYPE = ${type} AND d.RDB$DEPENDENT_TYPE NOT IN (1, 5, 15, 18, 19)
         AND (d.RDB$DEPENDENT_TYPE <> 2 OR EXISTS (SELECT 1 FROM RDB$CHECK_CONSTRAINTS cc WHERE cc.RDB$TRIGGER_NAME = d.RDB$DEPENDENT_NAME))
      )`;
      const hasPackages = this._serverSince('3.0');
      const names = (sql: string) => this._query<{ name: string }>(sql);
      const functions = await names(`
         SELECT TRIM(f.RDB$FUNCTION_NAME) AS "name" FROM RDB$FUNCTIONS f
         WHERE COALESCE(f.RDB$SYSTEM_FLAG, 0) = 0 ${hasPackages ? 'AND f.RDB$PACKAGE_NAME IS NULL' : ''} ${isTold('f.RDB$FUNCTION_NAME', 15)}
         ORDER BY f.RDB$FUNCTION_NAME
      `);
      const packages = !hasPackages
         ? []
         : await names(`
            SELECT TRIM(p.RDB$PACKAGE_NAME) AS "name" FROM RDB$PACKAGES p
            WHERE COALESCE(p.RDB$SYSTEM_FLAG, 0) = 0 ${isTold('p.RDB$PACKAGE_NAME', 18)}
            ORDER BY p.RDB$PACKAGE_NAME
         `);
      const comments = [
         ...functions.map(({ name }) => this._skippedObject('FUNCTION', name)),
         ...packages.map(({ name }) => this._skippedObject('PACKAGE', name))
      ];
      return comments.length ? `${comments.join('')}\n\n` : '';
   }

   /** What uses the tables a copy replaces, that could not be dropped. All together: they can use each other */
   private _dropReplaced () {
      const statements = (this._options.copy?.replacedObjects ?? [])
         .map(key => /^(view|procedure|trigger) ([\s\S]*)$/.exec(key))
         .filter(Boolean)
         .map(([, type, name]) => `   EXECUTE STATEMENT ${this.quoteString(`DROP ${type.toUpperCase()} ${this.quoteName(name)}`)};`);
      if (!statements.length) return '';
      return this._psql([`EXECUTE BLOCK AS\nBEGIN\n${statements.join('\n')}\nEND`]) + 'COMMIT;\n';
   }

   private async _domains () {
      const domains = await this._query<FieldType & { name: string; default: string | null; notnull: number | null; check: string | null }>(`
         SELECT TRIM(f.RDB$FIELD_NAME) AS "name", ${FIELD_TYPE_COLUMNS},
            f.RDB$DEFAULT_SOURCE AS "default",
            f.RDB$NULL_FLAG AS "notnull",
            f.RDB$VALIDATION_SOURCE AS "check",
            TRIM(co.RDB$COLLATION_NAME) AS "collation"
         FROM RDB$FIELDS f
         LEFT JOIN RDB$CHARACTER_SETS cs ON cs.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
         LEFT JOIN RDB$COLLATIONS co ON co.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID AND co.RDB$COLLATION_ID = f.RDB$COLLATION_ID
         WHERE COALESCE(f.RDB$SYSTEM_FLAG, 0) = 0 AND f.RDB$FIELD_NAME NOT STARTING WITH 'RDB$'
         ORDER BY f.RDB$FIELD_NAME
      `);
      if (!domains.length) return '';

      let sql = this.buildComment('Dump of domains\n------------------------------------------------------------') + '\n\n';
      for (const domain of domains) {
         if (this._isInDestination('domain', domain.name)) continue;
         sql += `CREATE DOMAIN ${this.quoteName(domain.name)} AS ${typeSql(domain)}`;
         if (domain.default) sql += ` ${domain.default.trim()}`;
         if (domain.notnull) sql += ' NOT NULL';
         if (domain.check) sql += ` ${domain.check.trim()}`;
         sql += `${this._collateSql(domain)};\n`;
      }
      return `${sql}\n`;
   }

   private async _sequences () {
      const sequences = await this._query<{ name: string; start: number; increment: number }>(`
         SELECT TRIM(RDB$GENERATOR_NAME) AS "name",
            ${this._serverSince('3.0') ? 'RDB$INITIAL_VALUE' : '0'} AS "start",
            ${this._serverSince('3.0') ? 'RDB$GENERATOR_INCREMENT' : '1'} AS "increment"
         FROM RDB$GENERATORS
         WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         ORDER BY RDB$GENERATOR_NAME
      `);
      if (!sequences.length) return '';

      let sql = this.buildComment('Dump of sequences\n------------------------------------------------------------') + '\n\n';
      for (const sequence of sequences) {
         const name = this.quoteName(sequence.name);
         if (this._isInDestination('sequence', sequence.name)) {
            // Used by other tables too: it only goes forward
            const value = await this._generatorValue(sequence.name);
            this._postTablesSql += this._psql([`EXECUTE BLOCK AS
   DECLARE n BIGINT;
BEGIN
   n = GEN_ID(${name}, 0);
   IF (n < ${value}) THEN n = GEN_ID(${name}, ${value} - n);
END`]);
            continue;
         }
         sql += this._serverSince('3.0')
            ? `CREATE OR ALTER SEQUENCE ${name} START WITH ${sequence.start} INCREMENT BY ${sequence.increment};\n`
            : `CREATE SEQUENCE ${name};\n`;

         // Current values are restored after the data
         const value = await this._generatorValue(sequence.name);
         this._postTablesSql += `ALTER SEQUENCE ${name} RESTART WITH ${this._restartValue(value, sequence.increment)};\n`;
      }
      return `${sql}\n`;
   }

   private async _generatorValue (name: string) {
      const [{ value }] = await this._query<{ value: number | string }>(`SELECT GEN_ID(${this.quoteName(name)}, 0) AS "value" FROM RDB$DATABASE`);
      return BigInt(value);
   }

   /** Firebird 4 changed RESTART WITH: the next value is the restart value, before it was the restart value + increment */
   private _restartValue (current: bigint, increment: number) {
      return this._serverSince('4.0') ? current + BigInt(increment ?? 1) : current;
   }

   private async _exceptions () {
      const exceptions = await this._query<{ name: string; message: string }>(`
         SELECT TRIM(RDB$EXCEPTION_NAME) AS "name", RDB$MESSAGE AS "message"
         FROM RDB$EXCEPTIONS
         WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         ORDER BY RDB$EXCEPTION_NAME
      `);
      if (!exceptions.length) return '';

      let sql = this.buildComment('Dump of exceptions\n------------------------------------------------------------') + '\n\n';
      for (const exception of exceptions.filter(({ name }) => !this._isInDestination('exception', name)))
         sql += `CREATE OR ALTER EXCEPTION ${this.quoteName(exception.name)} ${this.quoteString(exception.message ?? '')};\n`;
      return `${sql}\n`;
   }

   /** COLLATE clause, when the collation is not the default one of the character set */
   private _collateSql (field: { collation: string | null; charset: string | null }) {
      return field.collation && field.collation !== field.charset ? ` COLLATE ${field.collation}` : '';
   }

   private _tableInfo (tableName: string) {
      if (!this._tableInfos.has(tableName))
         this._tableInfos.set(tableName, this._readTableInfo(tableName));
      return this._tableInfos.get(tableName);
   }

   /** Of procedures, triggers and tables */
   private get _securityColumn () {
      return this._serverSince('4.0') ? 'RDB$SQL_SECURITY' : 'NULL';
   }

   private async _readTableInfo (tableName: string): Promise<TableInfo> {
      const [relation] = await this._query<Omit<TableInfo, 'columns'>>(
         `SELECT RDB$RELATION_TYPE AS "relationType", TRIM(RDB$EXTERNAL_FILE) AS "externalFile", ${this._securityColumn} AS "security", RDB$DESCRIPTION AS "comment" FROM RDB$RELATIONS WHERE RDB$RELATION_NAME = ?`,
         [tableName]
      );
      if (!relation) throw new Error(`Table "${tableName}" not found`);

      const columns = await this._query<ColumnInfo>(`
         SELECT TRIM(rf.RDB$FIELD_NAME) AS "name",
            TRIM(rf.RDB$FIELD_SOURCE) AS "source",
            rf.RDB$NULL_FLAG AS "notnull",
            rf.RDB$DEFAULT_SOURCE AS "default",
            rf.RDB$DESCRIPTION AS "comment",
            f.RDB$COMPUTED_SOURCE AS "computed",
            ${this._serverSince('3.0') ? 'rf.RDB$IDENTITY_TYPE' : 'NULL'} AS "identity",
            ${this._serverSince('3.0') ? 'TRIM(rf.RDB$GENERATOR_NAME)' : 'NULL'} AS "generator",
            TRIM(co.RDB$COLLATION_NAME) AS "collation",
            ${FIELD_TYPE_COLUMNS}
         FROM RDB$RELATION_FIELDS rf
         JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = rf.RDB$FIELD_SOURCE
         LEFT JOIN RDB$CHARACTER_SETS cs ON cs.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
         LEFT JOIN RDB$COLLATIONS co ON co.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
            AND co.RDB$COLLATION_ID = COALESCE(rf.RDB$COLLATION_ID, f.RDB$COLLATION_ID)
         WHERE rf.RDB$RELATION_NAME = ?
         ORDER BY rf.RDB$FIELD_POSITION
      `, [tableName]);

      return { ...relation, columns };
   }

   /** Columns of an index, in order */
   private async _indexColumns (indexName: string) {
      const rows = await this._query<{ name: string }>(
         'SELECT TRIM(RDB$FIELD_NAME) AS "name" FROM RDB$INDEX_SEGMENTS WHERE RDB$INDEX_NAME = ? ORDER BY RDB$FIELD_POSITION',
         [indexName]
      );
      return rows.map(row => this.quoteName(row.name)).join(', ');
   }

   async getCreateTable (tableName: string) {
      const { relationType, externalFile, security, comment, columns } = await this._tableInfo(tableName);
      const table = this.quoteName(tableName);

      const definitions = [];
      for (const column of columns) {
         let definition = this.quoteName(column.name);

         if (column.computed)
            definition += ` COMPUTED BY ${/^\s*\(/.test(column.computed) ? column.computed.trim() : `(${column.computed.trim()})`}`;
         else {
            const isDomain = !column.source.startsWith('RDB$');
            definition += ` ${isDomain ? this.quoteName(column.source) : typeSql(column)}`;

            if (column.identity !== null && column.identity !== undefined && column.generator) {
               const [generator] = await this._query<{ start: number; increment: number }>(
                  'SELECT RDB$INITIAL_VALUE AS "start", RDB$GENERATOR_INCREMENT AS "increment" FROM RDB$GENERATORS WHERE RDB$GENERATOR_NAME = ?',
                  [column.generator]
               );
               definition += ` GENERATED ${column.identity === 0 ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY`;
               if (generator) {
                  definition += this._serverSince('4.0')
                     ? ` (START WITH ${generator.start} INCREMENT BY ${generator.increment})`
                     : ` (START WITH ${generator.start})`;
               }
            }

            if (column.default) definition += ` ${column.default.trim()}`;
            if (column.notnull) definition += ' NOT NULL';
            if (!isDomain) definition += this._collateSql(column);
         }

         definitions.push(definition);
      }

      // Primary keys and unique constraints
      const constraints = await this._query<{ name: string; type: string; index: string; descending: number | null; onUpdate: string | null; onDelete: string | null; refTable: string | null; refIndex: string | null }>(`
         SELECT TRIM(rc.RDB$CONSTRAINT_NAME) AS "name",
            TRIM(rc.RDB$CONSTRAINT_TYPE) AS "type",
            TRIM(rc.RDB$INDEX_NAME) AS "index",
            i.RDB$INDEX_TYPE AS "descending",
            TRIM(ref.RDB$UPDATE_RULE) AS "onUpdate",
            TRIM(ref.RDB$DELETE_RULE) AS "onDelete",
            TRIM(uq.RDB$RELATION_NAME) AS "refTable",
            TRIM(uq.RDB$INDEX_NAME) AS "refIndex"
         FROM RDB$RELATION_CONSTRAINTS rc
         LEFT JOIN RDB$INDICES i ON i.RDB$INDEX_NAME = rc.RDB$INDEX_NAME
         LEFT JOIN RDB$REF_CONSTRAINTS ref ON ref.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
         LEFT JOIN RDB$RELATION_CONSTRAINTS uq ON uq.RDB$CONSTRAINT_NAME = ref.RDB$CONST_NAME_UQ
         WHERE rc.RDB$RELATION_NAME = ? AND rc.RDB$CONSTRAINT_TYPE IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')
         ORDER BY rc.RDB$CONSTRAINT_TYPE DESC, rc.RDB$CONSTRAINT_NAME
      `, [tableName]);

      // The index name is kept when it was chosen by the user
      const usingIndex = (constraint: { name: string; index: string; descending: number | null }) =>
         constraint.index && constraint.index !== constraint.name && !constraint.index.startsWith('RDB$')
            ? ` USING ${constraint.descending ? 'DESC ' : ''}INDEX ${this.quoteName(constraint.index)}`
            : '';

      // Names generated by Firebird (INTEG_n) are generated again, like the names of their indexes
      const constraintName = (name: string) => name.startsWith('INTEG_') ? '' : `CONSTRAINT ${this.quoteName(name)} `;

      for (const constraint of constraints.filter(c => c.type !== 'FOREIGN KEY'))
         definitions.push(`${constraintName(constraint.name)}${constraint.type} (${await this._indexColumns(constraint.index)})${usingIndex(constraint)}`);

      // Check constraints (each one has an insert and an update trigger with the same source)
      const checks = await this._query<{ name: string; source: string }>(`
         SELECT TRIM(cc.RDB$CONSTRAINT_NAME) AS "name", t.RDB$TRIGGER_SOURCE AS "source"
         FROM RDB$RELATION_CONSTRAINTS rc
         JOIN RDB$CHECK_CONSTRAINTS cc ON cc.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
         JOIN RDB$TRIGGERS t ON t.RDB$TRIGGER_NAME = cc.RDB$TRIGGER_NAME
         WHERE rc.RDB$RELATION_NAME = ? AND rc.RDB$CONSTRAINT_TYPE = 'CHECK'
         ORDER BY cc.RDB$CONSTRAINT_NAME
      `, [tableName]);
      for (const check of checks.filter((c, i) => checks.findIndex(other => other.name === c.name) === i))
         definitions.push(`${constraintName(check.name)}${check.source.trim()}`);

      const temporary = relationType === 4 || relationType === 5;
      let sql = `CREATE ${temporary ? 'GLOBAL TEMPORARY ' : ''}TABLE ${table}${externalFile ? ` EXTERNAL FILE ${this.quoteString(externalFile)}` : ''} (\n   ${definitions.join(',\n   ')}\n)`;
      if (temporary) sql += ` ON COMMIT ${relationType === 4 ? 'PRESERVE' : 'DELETE'} ROWS`;
      if (sqlSecurity(security)) sql += `${temporary ? ',' : ''} SQL SECURITY ${sqlSecurity(security)}`;
      sql += ';\n';

      if (comment) sql += `COMMENT ON TABLE ${table} IS ${this.quoteString(comment)};\n`;
      for (const column of columns.filter(c => c.comment))
         sql += `COMMENT ON COLUMN ${table}.${this.quoteName(column.name)} IS ${this.quoteString(column.comment)};\n`;

      // Indexes and foreign keys after the data of all tables
      await this._indexes(tableName);

      for (const fk of constraints.filter(c => c.type === 'FOREIGN KEY' && this._canReference(tableName, c.refTable))) {
         let fkSql = `ALTER TABLE ${table} ADD ${constraintName(fk.name)}FOREIGN KEY (${await this._indexColumns(fk.index)}) REFERENCES ${this.quoteName(fk.refTable)} (${await this._indexColumns(fk.refIndex)})`;
         if (fk.onUpdate && fk.onUpdate !== 'RESTRICT') fkSql += ` ON UPDATE ${fk.onUpdate}`;
         if (fk.onDelete && fk.onDelete !== 'RESTRICT') fkSql += ` ON DELETE ${fk.onDelete}`;
         this._postTablesSql += `${fkSql}${usingIndex(fk)};\n`;
      }

      return sql;
   }

   /** CREATE INDEX statements of the indexes not created by constraints */
   private async _indexes (tableName: string) {
      const indexes = await this._query<{ name: string; unique: number | null; descending: number | null; inactive: number | null; expression: string | null; condition: string | null }>(`
         SELECT TRIM(i.RDB$INDEX_NAME) AS "name",
            i.RDB$UNIQUE_FLAG AS "unique",
            i.RDB$INDEX_TYPE AS "descending",
            i.RDB$INDEX_INACTIVE AS "inactive",
            i.RDB$EXPRESSION_SOURCE AS "expression",
            ${this._serverSince('5.0') ? 'i.RDB$CONDITION_SOURCE' : 'NULL'} AS "condition"
         FROM RDB$INDICES i
         WHERE i.RDB$RELATION_NAME = ? AND COALESCE(i.RDB$SYSTEM_FLAG, 0) = 0
         AND NOT EXISTS (SELECT 1 FROM RDB$RELATION_CONSTRAINTS rc WHERE rc.RDB$INDEX_NAME = i.RDB$INDEX_NAME)
         ORDER BY i.RDB$INDEX_NAME
      `, [tableName]);

      for (const index of indexes) {
         const name = this.quoteName(index.name);
         const columns = index.expression
            ? `COMPUTED BY ${/^\s*\(/.test(index.expression) ? index.expression.trim() : `(${index.expression.trim()})`}`
            : `(${await this._indexColumns(index.name)})`;

         this._postTablesSql += `CREATE ${index.unique ? 'UNIQUE ' : ''}${index.descending ? 'DESCENDING ' : ''}INDEX ${name} ON ${this.quoteName(tableName)} ${columns}${index.condition ? ` ${index.condition.trim()}` : ''};\n`;
         if (index.inactive) this._postTablesSql += `ALTER INDEX ${name} INACTIVE;\n`;
      }
   }

   /** No DROP TABLE IF EXISTS: the table and the foreign keys referencing it are dropped if they exist */
   getDropTable (tableName: string) {
      return this._psql([dropReferencedTable(tableName)]) + 'COMMIT;\n';
   }

   async getDataColumns (tableName: string): Promise<DataColumn[]> {
      const { columns } = await this._tableInfo(tableName);

      return columns
         .filter(column => !column.computed)
         .map(column => {
            const name = this.quoteName(column.name);
            // BIGINT, INT128, NUMERIC and DECIMAL: no rounding beyond 2^53
            const isExactNumber = INTEGER_TYPES.includes(column.type) && (column.type >= 16 || !!column.subType || column.scale < 0);
            const isDecfloat = column.type === 24 || column.type === 25;
            // Bytes of any encoding, that the driver would read as UTF-8
            const isTextBlob = column.type === BLOB_TYPE && column.subType === 1;
            const bytesType = column.charset !== 'NONE'
               ? null
               : isTextBlob ? 'BLOB SUB_TYPE BINARY' : TEXT_TYPES.includes(column.type) ? `VARCHAR(${column.length}) CHARACTER SET OCTETS` : null;
            // Read as text: dates with all their precision, exact numbers
            const asText = DATETIME_TYPES.includes(column.type) || isExactNumber || isDecfloat;

            return {
               name: column.name,
               select: bytesType
                  ? `CAST(${name} AS ${bytesType})`
                  : asText ? `CAST(${name} AS VARCHAR(100))` : name,
               format: this._formatter(column, isExactNumber || isDecfloat)
            };
         });
   }

   private _formatter (column: ColumnInfo, isNumber: boolean): ValueFormatter {
      const isBlob = column.type === BLOB_TYPE;
      const isTextBlob = isBlob && column.subType === 1;
      const isUnknownText = column.charset === 'NONE' && (isTextBlob || TEXT_TYPES.includes(column.type));
      const isBinary = column.charset === 'OCTETS' && TEXT_TYPES.includes(column.type);

      const { literals } = this._client.dialect;

      return value => {
         if (isNumber && typeof value === 'string') return literals.number(value);

         if (Buffer.isBuffer(value) && (isBinary || (isBlob && !isTextBlob)))
            return literals.blob(value, isBlob);

         if (isUnknownText && Buffer.isBuffer(value) && !isUtf8(value))
            return literals.blob(value, isBlob);

         if ((isTextBlob || isUnknownText) && Buffer.isBuffer(value))
            value = value.toString('utf8');

         if (typeof value === 'string')
            return isBlob ? literals.longText(value) : this.quoteString(value);

         if (typeof value === 'number') return literals.double(String(value));

         return literals.of(value);
      };
   }

   async * streamRows (tableName: string, columns: DataColumn[]): AsyncIterable<unknown[]> {
      const sql = `SELECT ${columns.map(c => c.select).join(', ')} FROM ${this.quoteName(tableName)}`;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const stream = (this._transaction as any).queryStream(sql, [], { asObject: false, highWaterMark: 500 });

      for await (const row of stream as AsyncIterable<unknown[]>) {
         // Binary BLOBs are read on demand
         for (let i = 0; i < row.length; i++) {
            if (typeof row[i] === 'function')
               row[i] = await this._readBlob(row[i]);
         }
         yield row;
      }
   }

   getInsertHead (tableName: string, columns: DataColumn[]) {
      const head = `INSERT INTO ${this.quoteName(tableName)} (${columns.map(c => this.quoteName(c.name)).join(', ')})`;
      // Values of GENERATED ALWAYS identity columns (Firebird 4+)
      return `${head}${this._overridingTables.has(tableName) ? ' OVERRIDING SYSTEM VALUE' : ''} VALUES`;
   }

   async writeTableData (tableName: string) {
      const { columns: tableColumns, externalFile } = await this._tableInfo(tableName);
      if (externalFile) {
         // They are in the file, that the new table uses too: an INSERT would add them to it again
         this._options.copy?.onWarning({ code: 'externalRows', table: tableName, file: externalFile });
         return await this.writeString(`${this.buildComment(`The rows of ${tableName} are not in this dump: they are in a file of the server, ${externalFile}`)}\n`);
      }
      if (tableColumns.some(c => c.identity === 0))
         this._overridingTables.add(tableName);

      await super.writeTableData(tableName);
      // isql: the DDL statements on the table (identity restart, indexes, foreign keys) need the rows committed
      await this.writeString('\nCOMMIT;\n');

      // Next values of the identity columns, also when the table is empty
      const { columns } = await this._tableInfo(tableName);
      for (const column of columns.filter(c => c.identity !== null && c.identity !== undefined && c.generator)) {
         const [generator] = await this._query<{ increment: number }>(
            'SELECT RDB$GENERATOR_INCREMENT AS "increment" FROM RDB$GENERATORS WHERE RDB$GENERATOR_NAME = ?',
            [column.generator]
         );
         const value = this._restartValue(await this._generatorValue(column.generator), generator?.increment ?? 1);
         await this.writeString(`\nALTER TABLE ${this.quoteName(tableName)} ALTER COLUMN ${this.quoteName(column.name)} RESTART WITH ${value};\n`);
      }
   }

   async getViews () {
      const views = await this._query<{ name: string; source: string }>(`
         SELECT TRIM(RDB$RELATION_NAME) AS "name", RDB$VIEW_SOURCE AS "source"
         FROM RDB$RELATIONS
         WHERE RDB$VIEW_BLR IS NOT NULL AND COALESCE(RDB$SYSTEM_FLAG, 0) = 0
         ORDER BY RDB$RELATION_ID
      `);
      if (!views.length) return '';

      // Views using other views are created after them
      const dependencies = await this._query<{ view: string; ref: string }>(`
         SELECT DISTINCT TRIM(RDB$DEPENDENT_NAME) AS "view", TRIM(RDB$DEPENDED_ON_NAME) AS "ref"
         FROM RDB$DEPENDENCIES
         WHERE RDB$DEPENDENT_TYPE = 1 AND RDB$DEPENDED_ON_TYPE = 0
      `);
      const byName = new Map(views.map(view => [view.name, view]));
      const sorted: typeof views = [];
      const visited = new Set<string>();
      const visit = (name: string) => {
         if (visited.has(name) || !byName.has(name)) return;
         visited.add(name);
         for (const dependency of dependencies.filter(d => d.view === name && d.ref !== name))
            visit(dependency.ref);
         sorted.push(byName.get(name));
      };
      views.forEach(view => visit(view.name));

      let sql = '';
      for (const view of sorted) {
         const columns = await this._query<{ name: string }>(
            'SELECT TRIM(RDB$FIELD_NAME) AS "name" FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME = ? ORDER BY RDB$FIELD_POSITION',
            [view.name]
         );
         sql += `CREATE OR ALTER VIEW ${this.quoteName(view.name)} (${columns.map(c => this.quoteName(c.name)).join(', ')}) AS\n${view.source.trim()};\n\n`;
      }
      return sql;
   }

   async getTriggers () {
      const triggers = await this._query<{ name: string; table: string | null; type: number; position: number; inactive: number | null; security: boolean | null; source: string }>(`
         SELECT TRIM(t.RDB$TRIGGER_NAME) AS "name",
            TRIM(t.RDB$RELATION_NAME) AS "table",
            t.RDB$TRIGGER_TYPE AS "type",
            t.RDB$TRIGGER_SEQUENCE AS "position",
            t.RDB$TRIGGER_INACTIVE AS "inactive",
            ${this._securityColumn} AS "security",
            t.RDB$TRIGGER_SOURCE AS "source"
         FROM RDB$TRIGGERS t
         WHERE COALESCE(t.RDB$SYSTEM_FLAG, 0) = 0
         AND NOT EXISTS (SELECT 1 FROM RDB$CHECK_CONSTRAINTS cc WHERE cc.RDB$TRIGGER_NAME = t.RDB$TRIGGER_NAME)
         ORDER BY t.RDB$RELATION_NAME, t.RDB$TRIGGER_SEQUENCE, t.RDB$TRIGGER_NAME
      `);

      const statements = [];
      let skipped = '';

      for (const trigger of triggers) {
         if (trigger.table && this._isExcluded(trigger.table)) continue;
         const event = triggerEvent(Number(trigger.type));
         if (!event || !trigger.source) {
            skipped += this._skippedObject('TRIGGER', trigger.name); // DDL triggers
            continue;
         }

         const header = trigger.table
            ? `CREATE OR ALTER TRIGGER ${this.quoteName(trigger.name)} FOR ${this.quoteName(trigger.table)}`
            : `CREATE OR ALTER TRIGGER ${this.quoteName(trigger.name)}`;

         const security = sqlSecurity(trigger.security);
         statements.push(`${header}\n${trigger.inactive ? 'INACTIVE' : 'ACTIVE'} ${event} POSITION ${trigger.position ?? 0}\n${security ? `SQL SECURITY ${security}\n` : ''}${trigger.source.trim()}`);
      }

      return skipped + this._psql(statements);
   }

   /** Procedures: empty ones here (see _extraItemsOrder), the real bodies after the views and triggers */
   async getRoutines () {
      const procedures = await this._query<{ name: string; source: string | null; kind: number | null; security: boolean | null }>(`
         SELECT TRIM(RDB$PROCEDURE_NAME) AS "name", RDB$PROCEDURE_SOURCE AS "source", RDB$PROCEDURE_TYPE AS "kind", ${this._securityColumn} AS "security"
         FROM RDB$PROCEDURES
         WHERE COALESCE(RDB$SYSTEM_FLAG, 0) = 0 ${this._serverSince('3.0') ? 'AND RDB$PACKAGE_NAME IS NULL' : ''}
         ORDER BY RDB$PROCEDURE_NAME
      `);

      let skipped = '';
      const stubs = [];
      const bodies = [];

      for (const procedure of procedures) {
         if (!procedure.source) { // External procedures
            skipped += this._skippedObject('PROCEDURE', procedure.name);
            continue;
         }
         const security = sqlSecurity(procedure.security);
         const header = `${await this._procedureHeader(procedure.name)}${security ? `\nSQL SECURITY ${security}` : ''}`;
         const isSelectable = procedure.kind === 1;

         stubs.push(`${header}\nAS\nBEGIN\n   ${isSelectable ? 'SUSPEND;\n   ' : ''}EXIT;\nEND`);
         // RDB$PROCEDURE_SOURCE starts after the AS keyword
         const source = procedure.source.trim();
         bodies.push(`${header}\n${/^AS\b/i.test(source) ? '' : 'AS\n'}${source}`);
      }

      if (bodies.length) {
         this._postExtrasSql += this.buildComment('Procedure bodies\n------------------------------------------------------------') + '\n\n';
         this._postExtrasSql += this._psql(bodies);
      }

      return skipped + this._psql(stubs);
   }

   private async _procedureHeader (name: string) {
      const parameters = await this._query<ParameterType & { name: string; output: number; default: string | null }>(`
         SELECT TRIM(pp.RDB$PARAMETER_NAME) AS "name",
            pp.RDB$PARAMETER_TYPE AS "output",
            TRIM(pp.RDB$FIELD_SOURCE) AS "source",
            pp.RDB$PARAMETER_MECHANISM AS "mechanism",
            TRIM(pp.RDB$RELATION_NAME) AS "relation",
            TRIM(pp.RDB$FIELD_NAME) AS "field",
            pp.RDB$DEFAULT_SOURCE AS "default",
            pp.RDB$NULL_FLAG AS "notnull",
            TRIM(co.RDB$COLLATION_NAME) AS "collation",
            ${FIELD_TYPE_COLUMNS}
         FROM RDB$PROCEDURE_PARAMETERS pp
         JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = pp.RDB$FIELD_SOURCE
         LEFT JOIN RDB$CHARACTER_SETS cs ON cs.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
         LEFT JOIN RDB$COLLATIONS co ON co.RDB$CHARACTER_SET_ID = f.RDB$CHARACTER_SET_ID
            AND co.RDB$COLLATION_ID = COALESCE(pp.RDB$COLLATION_ID, f.RDB$COLLATION_ID)
         WHERE pp.RDB$PROCEDURE_NAME = ? ${this._serverSince('3.0') ? 'AND pp.RDB$PACKAGE_NAME IS NULL' : ''}
         ORDER BY pp.RDB$PARAMETER_TYPE, pp.RDB$PARAMETER_NUMBER
      `, [name]);

      const parameterSql = (parameter: typeof parameters[number]) => {
         let sql = `${this.quoteName(parameter.name)} ${parameterTypeSql(parameter, name => this.quoteName(name))}`;
         if (parameter.default) sql += ` ${parameter.default.trim()}`;
         return sql;
      };

      const inputs = parameters.filter(p => !p.output).map(parameterSql);
      const outputs = parameters.filter(p => p.output).map(parameterSql);

      let header = `CREATE OR ALTER PROCEDURE ${this.quoteName(name)}`;
      if (inputs.length) header += ` (\n   ${inputs.join(',\n   ')}\n)`;
      if (outputs.length) header += `\nRETURNS (\n   ${outputs.join(',\n   ')}\n)`;
      return header;
   }
}
