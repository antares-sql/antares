import { ClientCode, TypeInformations, TypesGroup } from 'common/interfaces/antares';
import { ColumnFacts, ConversionTarget, ModelColumn } from 'common/interfaces/conversion';

import { parseType, rulesOf } from './convertSchema';
import { targetType } from './targetType';

/** A type as it's chosen in a list, apart from its size: "10,2" of DECIMAL(10,2) */
export interface TypeChoice { name: string; size: string }

const MYSQL = [
   'ENUM', 'SET', 'UNKNOWN', 'BIT', 'VECTOR',
   'POINT', 'LINESTRING', 'POLYGON', 'GEOMETRY', 'MULTIPOINT', 'MULTILINESTRING', 'MULTIPOLYGON', 'GEOMCOLLECTION'
];
/** Types that can't take the values of a copy, would change them in silence, or need more than a size */
const NOT_OFFERED: Partial<Record<ClientCode, string[]>> = {
   mysql: MYSQL,
   maria: MYSQL,
   pg: ['SMALLSERIAL', 'SERIAL', 'BIGSERIAL', '"CHAR"', 'NAME'],
   mssql: ['ROWVERSION'],
   sqlite: ['NONE']
};

/** Names that are not the SQL ones: {size} is where the length goes */
const SQL_FORMS: Partial<Record<ClientCode, Record<string, string>>> = {
   firebird: {
      'BLOB-TEXT': 'BLOB SUB_TYPE TEXT',
      'CHAR-BINARY': 'CHAR{size} CHARACTER SET OCTETS',
      VARBINARY: 'VARCHAR{size} CHARACTER SET OCTETS'
   }
};

/** Types a copy writes that the app doesn't offer for the tables, by group */
const ADDED: Partial<Record<ClientCode, Record<string, TypeInformations[]>>> = {
   firebird: { binary: [{ name: 'VARBINARY', length: true, scale: false, collation: false, unsigned: false, zerofill: false }] }
};

/** Enough for most texts, when nothing tells how long the values are */
const DEFAULT_LENGTH = 255;
/** Digits of the integers, by their bytes */
const INTEGER_DIGITS: Record<number, number> = { 1: 3, 2: 5, 4: 10, 8: 20, 16: 39 };

export const isTypeSize = (text: string) => /^\s*\d+\s*(?:,\s*\d+\s*)?$/.test(text);

/** The types of the destination and their sizes, for the columns of a copy */
export class TypeChooser {
   readonly groups: TypesGroup[];
   private readonly _types: Map<string, TypeInformations>;
   private readonly _rules: ReturnType<typeof rulesOf>;
   private readonly _forms: Record<string, string>;

   constructor (private readonly _target: ConversionTarget) {
      this._rules = rulesOf(_target);
      this._forms = SQL_FORMS[_target.client] ?? {};
      const hidden = NOT_OFFERED[_target.client] ?? [];
      const added = ADDED[_target.client] ?? {};
      this.groups = this._rules.dataTypes
         .map(group => ({ ...group, types: [...group.types.filter(({ name }) => !hidden.includes(name)), ...added[group.group] ?? []] }))
         .filter(({ types }) => types.length);
      this._types = new Map(this.groups.flatMap(({ types }) => types).map(type => [type.name, type]));
   }

   isKnown (name: string) {
      return this._types.has(name);
   }

   split (sql: string): TypeChoice {
      const text = sql.trim();
      if (this.isKnown(text)) return { name: text, size: '' };
      const [, before, size = '', after] = /^([^(]*?)\s*(?:\(([^)]*)\))?([^()]*)$/.exec(text) ?? [null, text, '', ''];
      const base = `${before}${after}`;
      const [name] = Object.entries(this._forms).find(([, form]) => form.replace('{size}', '') === base) ?? [base];
      return { name, size: size.replace(/\s/g, '') };
   }

   join ({ name, size }: TypeChoice): string {
      const length = size.trim() ? `(${size.replace(/\s/g, '')})` : '';
      const form = this._forms[name];
      return form ? form.replace('{size}', length) : `${name}${length}`;
   }

   private _kind (name: string) {
      return parseType(this._target.client, this.join({ name, size: '' })).kind;
   }

   takesSize (name: string): boolean {
      if (this._isDecimal(name)) return true;
      const { importTypes, conversion } = this._rules;
      switch (this._kind(name)) {
         case 'text':
         case 'binary':
            // Where texts have no limit a length says nothing
            return importTypes.text.maxLength !== null && !!this._types.get(name)?.length;
         case 'other':
            return !!this._types.get(name)?.length;
         case 'time':
         case 'timestamp':
         case 'timestamptz':
            // Elsewhere they keep all the digits without saying it
            return !!conversion.explicitFraction;
         default:
            return false;
      }
   }

   private _isDecimal (name: string) {
      return ['DECIMAL', 'NUMERIC'].includes(name);
   }

   /** Size of a type just chosen for a column: large enough for its values, as far as they are known */
   suggestSize (name: string, column: ModelColumn, facts: ColumnFacts = {}): string {
      if (!this.takesSize(name)) return '';
      if (this._isDecimal(name)) return this._decimalSize(column, facts);

      switch (this._kind(name)) {
         case 'time':
         case 'timestamp':
         case 'timestamptz':
            return String(Math.min(column.fraction ?? 0, this._rules.conversion.fraction) || '');
         default: {
            const known = column.kind === 'enum'
               ? Math.max(1, ...column.values.map(value => [...value].length))
               : column.kind === 'uuid' ? 36 : column.length;
            return String(Math.max(known ?? 0, facts.length ?? 0) || DEFAULT_LENGTH);
         }
      }
   }

   private _decimalSize (column: ModelColumn, facts: ColumnFacts) {
      const digits = column.kind === 'integer' ? { precision: INTEGER_DIGITS[column.bytes], scale: 0 } : { precision: column.precision, scale: column.scale };
      // Where every number fits without a size, none is better than one that is guessed
      if (!digits.precision && this._rules.importTypes.decimal.maxPrecision >= 1000) return '';
      const { type, kind } = targetType({ ...column, ...digits, kind: 'decimal' }, facts, this._rules);
      const { maxPrecision, maxScale } = this._rules.conversion.types.decimal;
      return kind === 'decimal' ? this.split(type).size : `${maxPrecision},${Math.min(digits.scale ?? 0, maxScale)}`;
   }

   /** Another type for a column: the size already there stays if it means the same */
   change (sql: string, name: string, column: ModelColumn, facts?: ColumnFacts): string {
      const current = this.split(sql);
      const keepsSize = !!current.size && this.takesSize(name) && this._isDecimal(name) === this._isDecimal(current.name) &&
         this._kind(name) === this._kind(current.name);
      return this.join({ name, size: keepsSize ? current.size : this.suggestSize(name, column, facts) });
   }
}
