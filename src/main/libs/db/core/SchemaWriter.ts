import { ClientCode } from 'common/interfaces/antares';
import { ConvertedCheck, ConvertedColumn, ConvertedForeign, ConvertedIndex, ConvertedTable, TargetDefault } from 'common/interfaces/conversion';
import { ConversionRules } from 'common/interfaces/customizations';
import { parseType } from 'common/libs/conversion/convertSchema';
import { exactDouble } from 'common/libs/exactDouble';

import { CopyValue, isInvalid } from '../../dataCopy/values';
import { QueryDialect } from './QueryDialect';

export interface SchemaWriterOptions {
   client: ClientCode;
   dialect: QueryDialect;
   /** Schema written */
   schema: string;
   /** For a file: names have no schema, where the one chosen when it's run can be used */
   isScript?: boolean;
   rules: ConversionRules;
   /** All the tables written: some engines need to know which columns are referenced */
   tables: ConvertedTable[];
   /** MySQL: collation of the tables */
   collation?: string;
}

export type ValueWriter = (value: CopyValue) => string;

const TEXTS = ['text', 'enum', 'uuid', 'json', 'other'];

/** 1.5e-7 as 0.00000015: not every engine reads the exponent of an exact number */
export function withoutExponent (value: string): string {
   const match = /^([+-]?)(\d+)(?:\.(\d*))?e([+-]?\d+)$/i.exec(value);
   if (!match) return value;
   const [, sign, integer, fraction = '', exponent] = match;
   const point = integer.length + Number(exponent);
   const digits = `${integer}${fraction}`;
   if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
   return `${sign}${digits.slice(0, point).padEnd(point, '0')}${digits.length > point ? `.${digits.slice(point)}` : ''}`;
}

/**
 * SQL of converted tables (common/libs/conversion) and of their values, for an engine. Pure: it runs nothing.
 * Every engine extends it (engines/<engine>/<Engine>SchemaWriter.ts).
 */
export abstract class SchemaWriter {
   protected readonly _options: SchemaWriterOptions;
   /** The structure can be undone with the rows: a copy is a single transaction */
   readonly isAtomic: boolean = false;
   /** An INSERT has at most these rows */
   readonly blockRows: number = 500;
   /** Where nothing can be changed in a table others refer to: each one is completed before the next is created */
   get isTableByTable () {
      return !!this._options.rules.orderedForeignKeys;
   }

   constructor (options: SchemaWriterOptions) {
      this._options = options;
   }

   protected _id (name: string) {
      return this._options.dialect.quoteIdentifier(name);
   }

   protected _str (value: string) {
      return this._options.dialect.quoteString(value);
   }

   protected _ref (name: string) {
      return this._options.isScript ? this._id(name) : `${this._id(this._options.schema)}.${this._id(name)}`;
   }

   protected _list (names: string[]) {
      return names.map(name => this._id(name)).join(', ');
   }

   /** Run on each new connection, before anything else */
   session (): string[] {
      return [];
   }

   // Script: the statements of a file, that run on any connection

   /** End of a statement in a file */
   readonly terminator: string = ';\n';

   protected _script (statements: string[]) {
      return statements.map(statement => `${statement}${this.terminator}`).join('');
   }

   /** How to run the file, if not as any other */
   get scriptNote (): string {
      return '';
   }

   /** Settings of the session, before anything else. `createsSchema`: the file creates its schema and works in it */
   abstract scriptStart (createsSchema: boolean): string;

   scriptEnd (): string {
      return '';
   }

   /** Drops the tables that are there, also if others refer to them. In the order they are created */
   scriptDrop (tables: ConvertedTable[]): string {
      return this._script(tables.map(({ name }) => `DROP TABLE IF EXISTS ${this._ref(name)}`));
   }

   scriptInsert (table: ConvertedTable, rows: string[]): string {
      return this._script([this.insert(table, rows)]);
   }

   /** After the rows of a table */
   scriptAfterRows (): string {
      return '';
   }

   /** Its foreign keys to itself are checked at each statement: rows go after the ones they refer to */
   needsParentsFirst (table: ConvertedTable): boolean {
      return this.isTableByTable && table.foreigns.some(({ refTable }) => refTable === table.name);
   }

   // Tables

   /** What makes the database number a column */
   protected abstract _autoIncrement (): string;

   protected _default (value: TargetDefault): string {
      switch (value.kind) {
         case 'string': return this._str(value.value);
         case 'boolean': return this._options.dialect.literals.boolean(value.value);
         default: return value.value;
      }
   }

   /** Comment of a column inside its definition */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _inlineComment (_column: ConvertedColumn): string {
      return '';
   }

   protected _column (column: ConvertedColumn): string {
      return [
         this._id(column.name),
         column.type,
         column.default ? `DEFAULT ${this._default(column.default)}` : '',
         column.autoIncrement ? this._autoIncrement() : '',
         column.nullable ? '' : 'NOT NULL',
         this._inlineComment(column)
      ].filter(Boolean).join(' ');
   }

   protected _primaryKey ({ primaryKey }: ConvertedTable): string {
      return `CONSTRAINT ${this._id(primaryKey.name)} PRIMARY KEY (${this._list(primaryKey.columns)})`;
   }

   protected _check ({ name, column, values }: ConvertedCheck): string {
      return `CONSTRAINT ${this._id(name)} CHECK (${this._id(column)} IN (${values.map(value => this._str(value)).join(', ')}))`;
   }

   protected _foreign ({ name, columns, refTable, refColumns, onUpdate, onDelete }: ConvertedForeign): string {
      const action = (event: string, value: string) => value === 'NO ACTION' ? '' : ` ON ${event} ${value}`;
      return `CONSTRAINT ${this._id(name)} FOREIGN KEY (${this._list(columns)}) REFERENCES ${this._refParent(refTable)} (${this._list(refColumns)})${action('UPDATE', onUpdate)}${action('DELETE', onDelete)}`;
   }

   protected _refParent (table: string): string {
      return this._ref(table);
   }

   /** An index that has to be in the definition of the table */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _inlineIndex (_table: ConvertedTable, _index: ConvertedIndex): string | null {
      return null;
   }

   /** After the definitions */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   protected _tableOptions (_table: ConvertedTable): string {
      return '';
   }

   /** The table with its primary key, without what is faster to add after the rows */
   createTable (table: ConvertedTable): string {
      const definitions = [
         ...table.columns.map(column => this._column(column)),
         table.primaryKey ? this._primaryKey(table) : '',
         ...table.indexes.map(index => this._inlineIndex(table, index)),
         ...table.checks.map(check => this._check(check)),
         ...(this._options.rules.inlineForeignKeys ? table.foreigns.filter(foreign => !this.isAddedLater(table, foreign)).map(foreign => this._foreign(foreign)) : [])
      ].filter(Boolean);
      return `CREATE TABLE ${this._ref(table.name)} (\n   ${definitions.join(',\n   ')}\n)${this._tableOptions(table)}`;
   }

   /** A foreign key the table can't be created with, where the others are */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   isAddedLater (_table: ConvertedTable, _foreign: ConvertedForeign): boolean {
      return false;
   }

   /** After the rows, up to `last` in the numbered column: where the next number doesn't follow by itself */
   // eslint-disable-next-line @typescript-eslint/no-unused-vars
   numbering (_table: ConvertedTable, _last: string | null, _isFree: (name: string) => boolean): { sql: string; sequence?: string }[] {
      return [];
   }

   // After the rows

   protected _where ({ where }: ConvertedIndex): string {
      return where ? ` WHERE ${where.map(({ column, isNull }) => `${this._id(column)} IS ${isNull ? '' : 'NOT '}NULL`).join(' AND ')}` : '';
   }

   protected _createIndex (table: ConvertedTable, index: ConvertedIndex): string {
      return `CREATE ${index.type === 'UNIQUE' ? 'UNIQUE ' : ''}INDEX ${this._id(index.name)} ON ${this._ref(table.name)} (${this._list(index.columns)})${this._where(index)}`;
   }

   createIndexes (table: ConvertedTable): { name: string; sql: string }[] {
      return table.indexes.filter(index => !this._inlineIndex(table, index)).map(index => ({ name: index.name, sql: this._createIndex(table, index) }));
   }

   addForeign (table: ConvertedTable, foreign: ConvertedForeign): string {
      return `ALTER TABLE ${this._ref(table.name)} ADD ${this._foreign(foreign)}`;
   }

   comments ({ name, comment, columns }: ConvertedTable): string[] {
      return [
         ...(comment ? [`COMMENT ON TABLE ${this._ref(name)} IS ${this._str(comment)}`] : []),
         ...columns.filter(column => column.comment).map(column => `COMMENT ON COLUMN ${this._ref(name)}.${this._id(column.name)} IS ${this._str(column.comment)}`)
      ];
   }

   dropForeign (table: string, name: string): string {
      return `ALTER TABLE ${this._ref(table)} DROP CONSTRAINT ${this._id(name)}`;
   }

   dropTable (name: string): string {
      return `DROP TABLE ${this._ref(name)}`;
   }

   dropSequence (name: string): string {
      return `DROP SEQUENCE ${this._ref(name)}`;
   }

   // Rows

   /** One statement, or one for each row where they can't be together (`QueryDialect.multiRowInsert`) */
   insert (table: ConvertedTable, rows: string[]): string {
      return `INSERT INTO ${this._ref(table.name)} (${this._list(table.columns.map(({ name }) => name))}) VALUES ${rows.join(',\n')}`;
   }

   count (table: ConvertedTable): string {
      return `SELECT COUNT(*) AS ${this._id('total')} FROM ${this._ref(table.name)}`;
   }

   /** Highest number of the numbered column */
   last (table: ConvertedTable): string | null {
      const column = table.columns.find(({ autoIncrement }) => autoIncrement);
      return column ? `SELECT MAX(${this._id(column.name)}) AS ${this._id('last')} FROM ${this._ref(table.name)}` : null;
   }

   /** After the rows, where the foreign keys were not checked: each row of the answer is a violation */
   checkForeigns (_table: ConvertedTable): string | null { // eslint-disable-line @typescript-eslint/no-unused-vars
      return null;
   }

   // Values

   protected _text (value: string, isLong: boolean): string {
      return isLong ? this._options.dialect.literals.longText(value) : this._str(value);
   }

   private _binary (value: Buffer, isLong: boolean): string {
      return this._options.dialect.literals.blob(value, isLong);
   }

   protected _boolean (value: boolean): string {
      return this._options.dialect.literals.boolean(value);
   }

   /** Quoted: as numbers, the ones of many rows would get a common type and lose digits */
   protected _decimal (value: string): string {
      return this._str(value);
   }

   /** Digits of a double: always with an exponent, for the numbers of many rows to have the type of the column */
   private _double (value: string): string {
      if (this._options.dialect.literals.roundsDoubles) return exactDouble(value);
      return /e/i.test(value) ? value : `${value}e0`;
   }

   protected _instant (value: string): string {
      return this._date(`${value}+00:00`);
   }

   private _date (value: string): string {
      return this._options.dialect.literals.dateTime(value);
   }

   /** Digits of a fraction the type has no place for: some engines round them, others refuse them */
   private _fraction (type: string) {
      const { client, rules } = this._options;
      const digits = client === 'sqlite' ? rules.fraction : parseType(client, type).fraction ?? rules.fraction;
      return (value: string) => value.replace(/\.(\d+)$/, (all, fraction: string) => digits && fraction.length > digits ? `.${fraction.slice(0, digits)}` : digits ? all : '');
   }

   /** Writes the values of a column. Throws for a value its type can't have, without telling which one */
   valueWriter (column: ConvertedColumn): ValueWriter {
      const { kind, sourceKind, invalidValue } = column;
      const isLong = /BLOB|TEXT|MAX|JSON/i.test(column.type);
      const fraction = this._fraction(column.type);
      const { nonFinite } = this._options.rules;
      const refuse = (): never => {
         throw new Error(`A value can't be written as ${column.type}`);
      };

      const write = (value: string | boolean | Buffer): string => {
         if (Buffer.isBuffer(value)) return kind === 'binary' ? this._binary(value, isLong) : this._text(value.toString('hex'), isLong);
         if (kind === 'boolean') {
            if (typeof value === 'boolean') return this._boolean(value);
            return value === '1' || value === '0' ? this._boolean(value === '1') : refuse();
         }

         const text = typeof value === 'boolean' ? TEXTS.includes(kind) ? String(value) : value ? '1' : '0' : value;
         switch (kind) {
            case 'integer':
               return /^[+-]?\d+$/.test(text) ? text : refuse();
            case 'decimal':
               return this._decimal(withoutExponent(text));
            case 'float':
               if (isInvalid('float', text)) return this._str(text);
               return /^[+-]?[\d.]+(?:e[+-]?\d+)?$/i.test(text) ? this._double(text) : refuse();
            case 'binary':
               return this._binary(Buffer.from(text, 'utf8'), isLong);
            case 'date':
               return this._date(sourceKind === 'date' ? text : text.slice(0, 10));
            case 'timestamp':
               return this._date(fraction(text));
            case 'timestamptz':
               return this._instant(fraction(text));
            case 'time':
               return this._str(fraction(text));
            default:
               return this._text(text, isLong);
         }
      };

      const isText = TEXTS.includes(kind) || kind === 'binary';
      return value => {
         if (value === null) return 'NULL';
         if (!isText && typeof value === 'string' && isInvalid(sourceKind, value) && !(nonFinite && kind === 'float')) {
            if (invalidValue === undefined) return refuse(); // Written after the check of the rows
            return invalidValue === null ? 'NULL' : write(invalidValue);
         }
         return write(value);
      };
   }
}
