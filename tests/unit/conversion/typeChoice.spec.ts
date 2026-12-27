import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { ModelColumn } from 'common/interfaces/conversion';
import { columnModel, SourceField } from 'common/libs/conversion/columnModel';
import { parseType } from 'common/libs/conversion/convertSchema';
import { targetType } from 'common/libs/conversion/targetType';
import { isTypeSize, TypeChooser } from 'common/libs/conversion/typeChoice';
import { describe, expect, it } from 'vitest';

const engines = Object.keys(customizations) as ClientCode[];
const chooser = (client: ClientCode, number?: string) => new TypeChooser({ client, version: { number } });
const column = (client: ClientCode, field: Partial<SourceField>): ModelColumn => columnModel(client, { name: 'c', type: 'INT', ...field });

describe('choice of a type', () => {
   it.each(engines)('%s: splits and joins again every type of the list, with a size too', client => {
      const types = chooser(client, '99');
      for (const { name } of types.groups.flatMap(group => group.types)) {
         for (const size of types.takesSize(name) ? ['', '12'] : [''])
            expect(types.split(types.join({ name, size }))).toEqual({ name, size });
      }
   });

   it.each(engines)('%s: the types proposed for a copy are in the list', client => {
      const types = chooser(client, '99');
      for (const source of engines) {
         for (const { name, length } of customizations[source].dataTypes.flatMap(group => group.types)) {
            const model = column(source, { type: name, ...(length ? { charLength: 12, numLength: 12, numPrecision: 12, datePrecision: 3 } : {}), enumValues: undefined });
            const { type } = targetType(model.kind === 'enum' ? { ...model, values: ['a'] } : model, {}, customizations[client]);
            const { name: chosen } = types.split(type);
            expect(types.isKnown(chosen), `${source} ${name} -> ${type}`).toBe(true);
            expect(types.join(types.split(type))).toBe(type);
         }
      }
   });

   it('reads the forms of each engine', () => {
      expect(chooser('mssql').split('NVARCHAR(MAX)')).toEqual({ name: 'NVARCHAR(MAX)', size: '' });
      expect(chooser('pg').split('NUMERIC(10, 2)')).toEqual({ name: 'NUMERIC', size: '10,2' });
      expect(chooser('firebird').split('BLOB SUB_TYPE TEXT')).toEqual({ name: 'BLOB-TEXT', size: '' });
      expect(chooser('firebird').join({ name: 'CHAR-BINARY', size: '16' })).toBe('CHAR(16) CHARACTER SET OCTETS');
      expect(parseType('firebird', 'CHAR(16) CHARACTER SET OCTETS')).toMatchObject({ kind: 'binary', length: 16 });
   });

   it('leaves out the types that can\'t take the values of a copy', () => {
      expect(chooser('pg').isKnown('SERIAL')).toBe(false);
      expect(chooser('mysql').isKnown('ENUM')).toBe(false);
      expect(chooser('mysql').groups.map(({ group }) => group)).not.toContain('spatial');
      // Only on the servers that have them
      expect(chooser('maria', '10.6').isKnown('UUID')).toBe(false);
      expect(chooser('maria', '10.11').isKnown('UUID')).toBe(true);
   });

   it('asks for a size only where it means something', () => {
      expect(['VARCHAR', 'DECIMAL', 'DATETIME'].map(name => chooser('mysql').takesSize(name))).toEqual([true, true, true]);
      expect(['INT', 'DATE', 'LONGTEXT', 'DOUBLE'].map(name => chooser('mysql').takesSize(name))).toEqual([false, false, false, false]);
      expect(['VARCHAR', 'TEXT', 'DATETIME', 'NUMERIC'].map(name => chooser('sqlite').takesSize(name))).toEqual([false, false, false, true]);
      expect(['DECIMAL', 'NUMERIC', 'TEXT'].map(name => chooser('pg').takesSize(name))).toEqual([true, true, false]);
   });

   it('suggests a size the values fit in', () => {
      const my = chooser('mysql');
      expect(my.suggestSize('VARCHAR', column('pg', { type: 'TEXT' }))).toBe('255');
      expect(my.suggestSize('VARCHAR', column('pg', { type: 'TEXT' }), { length: 700 })).toBe('700');
      expect(my.suggestSize('CHAR', column('pg', { type: 'UUID' }))).toBe('36');
      expect(my.suggestSize('DECIMAL', column('pg', { type: 'INTEGER' }))).toBe('10,0');
      expect(my.suggestSize('DECIMAL', column('mssql', { type: 'MONEY' }))).toBe('19,4');
      expect(my.suggestSize('DATETIME', column('pg', { type: 'TIMESTAMP WITHOUT TIME ZONE' }))).toBe('6');
      expect(my.suggestSize('LONGTEXT', column('pg', { type: 'TEXT' }))).toBe('');
      expect(chooser('pg').suggestSize('NUMERIC', column('mysql', { type: 'DOUBLE' }))).toBe('');
   });

   it('keeps the size while the kind of the type is the same', () => {
      const pg = chooser('pg');
      const name = column('mysql', { type: 'VARCHAR', charLength: 45 });
      expect(pg.change('CHARACTER VARYING(60)', 'CHARACTER', name)).toBe('CHARACTER(60)');
      expect(pg.change('CHARACTER VARYING(60)', 'TEXT', name)).toBe('TEXT');
      expect(pg.change('TEXT', 'CHARACTER VARYING', name)).toBe('CHARACTER VARYING(45)');
      expect(chooser('mysql').change('DATETIME(6)', 'DECIMAL', column('pg', { type: 'NUMERIC', numPrecision: 8, numScale: 3 }))).toBe('DECIMAL(8,3)');
   });

   it('accepts only sizes', () => {
      expect(['10', '10,2', ' 10 , 2 '].every(isTypeSize)).toBe(true);
      expect(['', 'a', '10,', '1);--', '-1'].some(isTypeSize)).toBe(false);
   });
});
