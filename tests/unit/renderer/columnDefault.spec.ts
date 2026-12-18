import { resolveCustomizations } from 'common/customizations/resolve';
import { ClientCode, TableField } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import {
   applyDraft,
   customLiteral,
   DefaultDraft,
   defaultPreview,
   draftFromField,
   expressionSuggestions,
   hasOnUpdate,
   quoteLiteral,
   unquoteLiteral
} from '@/libs/columnDefault';

const f = (field: Partial<TableField>) => ({ name: 'col', ...field }) as TableField;

const draft = (values: Partial<DefaultDraft>): DefaultDraft => ({
   type: 'noval',
   custom: '',
   expression: '',
   onUpdate: '',
   generated: '',
   storage: '',
   ...values
});

describe('quoteLiteral', () => {
   it('doubles the quotes inside the value', () => {
      expect(quoteLiteral('l\'attesa')).toBe('\'l\'\'attesa\'');
   });

   it('quotes an empty string', () => {
      expect(quoteLiteral('')).toBe('\'\'');
   });
});

describe('unquoteLiteral', () => {
   it('removes the outer quotes and halves the inner ones', () => {
      expect(unquoteLiteral('\'l\'\'attesa\'')).toBe('l\'attesa');
   });

   it('ignores a PostgreSQL cast after the literal', () => {
      expect(unquoteLiteral('\'abc\'::character varying')).toBe('abc');
   });

   it('reads an empty literal', () => {
      expect(unquoteLiteral('\'\'')).toBe('');
   });

   it('leaves unquoted values as they are', () => {
      expect(unquoteLiteral('CURRENT_TIMESTAMP')).toBe('CURRENT_TIMESTAMP');
      expect(unquoteLiteral('5')).toBe('5');
   });
});

describe('customLiteral', () => {
   it('keeps numbers of numeric columns unquoted', () => {
      expect(customLiteral('5', 'integer')).toBe('5');
      expect(customLiteral('1.5', 'float')).toBe('1.5');
   });

   it('quotes numbers of other columns', () => {
      expect(customLiteral('5', 'string')).toBe('\'5\'');
   });

   it('quotes dates', () => {
      expect(customLiteral('2020-01-01', 'time')).toBe('\'2020-01-01\'');
   });

   it('quotes text on a numeric column', () => {
      expect(customLiteral('abc', 'integer')).toBe('\'abc\'');
   });

   it('quotes an empty value', () => {
      expect(customLiteral('', 'integer')).toBe('\'\'');
   });
});

describe('draftFromField', () => {
   it('reads a custom value without its quotes', () => {
      const d = draftFromField(f({ defaultType: 'custom', default: '\'l\'\'attesa\'' }), []);
      expect(d.type).toBe('custom');
      expect(d.custom).toBe('l\'attesa');
   });

   it('reads an expression without its ON UPDATE part', () => {
      const d = draftFromField(f({ defaultType: 'expression', default: 'CURRENT_TIMESTAMP on update CURRENT_TIMESTAMP' }), []);
      expect(d.type).toBe('expression');
      expect(d.expression).toBe('CURRENT_TIMESTAMP');
   });

   it('reads a generated column with its storage', () => {
      expect(draftFromField(f({ generated: 'a+b', generatedStorage: 'STORED' }), ['VIRTUAL', 'STORED']))
         .toMatchObject({ type: 'generated', generated: 'a+b', storage: 'STORED' });
   });

   it('uses the first storage when the column has none', () => {
      expect(draftFromField(f({ generated: 'a+b' }), ['VIRTUAL', 'STORED']).storage).toBe('VIRTUAL');
   });

   it('reads a default made of more than one literal as an expression', () => {
      expect(draftFromField(f({ defaultType: 'custom', default: '\'a\' || \'b\'' }), []))
         .toMatchObject({ type: 'expression', expression: '\'a\' || \'b\'' });
   });

   it('has no value without a default type', () => {
      expect(draftFromField(f({}), []).type).toBe('noval');
   });

   it('copies ON UPDATE, empty when missing', () => {
      expect(draftFromField(f({ onUpdate: 'CURRENT_TIMESTAMP' }), []).onUpdate).toBe('CURRENT_TIMESTAMP');
      expect(draftFromField(f({ onUpdate: null }), []).onUpdate).toBe('');
   });
});

describe('applyDraft', () => {
   it('quotes a custom value with an apostrophe', () => {
      expect(applyDraft(f({}), draft({ type: 'custom', custom: 'l\'attesa' }), 'string')).toMatchObject({
         default: '\'l\'\'attesa\'',
         autoIncrement: false,
         generated: undefined,
         generatedStorage: undefined
      });
   });

   it('reopens on the kind just confirmed', () => {
      const field = f({ defaultType: 'expression', default: 'CURRENT_TIMESTAMP' });
      Object.assign(field, applyDraft(field, draft({ type: 'custom', custom: 'l\'attesa' }), 'string'));
      expect(draftFromField(field, [])).toMatchObject({ type: 'custom', custom: 'l\'attesa' });
   });

   it('writes no value, NULL and expressions', () => {
      expect(applyDraft(f({ default: '1' }), draft({ type: 'noval' }), 'integer').default).toBeNull();
      expect(applyDraft(f({}), draft({ type: 'null' }), 'string').default).toBe('NULL');
      expect(applyDraft(f({}), draft({ type: 'expression', expression: 'NOW()' }), 'time').default).toBe('NOW()');
   });

   it('sets auto increment keeping the default', () => {
      expect(applyDraft(f({ default: null }), draft({ type: 'autoincrement' }), 'integer'))
         .toMatchObject({ autoIncrement: true, default: null });
   });

   it('writes a trimmed generated expression with no default', () => {
      expect(applyDraft(f({ default: '1', autoIncrement: true }), draft({ type: 'generated', generated: ' a+b ', storage: 'STORED' }), 'integer'))
         .toMatchObject({ generated: 'a+b', generatedStorage: 'STORED', default: null, autoIncrement: false });
   });

   it('drops a generated column with a blank expression', () => {
      expect(applyDraft(f({}), draft({ type: 'generated', generated: '  ' }), 'integer').generated).toBeUndefined();
   });

   it('clears ON UPDATE for auto increment and generated columns', () => {
      expect(applyDraft(f({ onUpdate: 'CURRENT_TIMESTAMP' }), draft({ type: 'autoincrement', onUpdate: 'CURRENT_TIMESTAMP' }), 'integer').onUpdate).toBeNull();
      expect(applyDraft(f({ onUpdate: undefined }), draft({ type: 'generated', generated: 'a' }), 'integer').onUpdate).toBeUndefined();
   });

   it('writes ON UPDATE for the other types', () => {
      expect(applyDraft(f({}), draft({ type: 'expression', expression: 'NOW()', onUpdate: 'NOW()' }), 'time').onUpdate).toBe('NOW()');
      expect(applyDraft(f({ onUpdate: 'NOW()' }), draft({ type: 'noval', onUpdate: '' }), 'time').onUpdate).toBe('');
   });

   it('keeps an empty ON UPDATE as the column had it', () => {
      expect(applyDraft(f({ onUpdate: null }), draft({ type: 'noval' }), 'time').onUpdate).toBeNull();
      expect(applyDraft(f({ onUpdate: undefined }), draft({ type: 'noval' }), 'time').onUpdate).toBeUndefined();
   });

   it.each([
      [f({ defaultType: 'custom', default: '\'abc\'' }), 'string'],
      [f({ defaultType: 'custom', default: '5' }), 'integer'],
      [f({ defaultType: 'expression', default: 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' }), 'time'],
      [f({ defaultType: 'null', default: 'NULL', onUpdate: null }), 'string'],
      [f({ defaultType: 'noval', default: null, generated: 'a+b' }), 'integer']
   ])('confirming without changes keeps %o', (field, group) => {
      const patch = applyDraft(field, draftFromField(field, []), group);
      expect(patch.default).toBe(field.default);
      expect(patch.defaultType).toBe(field.defaultType);
      expect(patch.onUpdate).toBe(field.onUpdate);
   });

   it.each([
      [f({ defaultType: 'custom', default: '\'0\'' }), 'integer'],
      [f({ defaultType: 'custom', default: '\'abc\'::character varying' }), 'string'],
      [f({ defaultType: 'custom', default: '\'-1\'::integer' }), 'integer']
   ])('confirming without changes keeps the loaded literal %o', (field, group) => {
      expect(applyDraft(field, draftFromField(field, []), group).default).toBe(field.default);
   });

   it('confirming a compound default without changes keeps its type', () => {
      const field = f({ defaultType: 'custom', default: '\'a\' || \'b\'' });
      expect(applyDraft(field, draftFromField(field, []), 'string')).toMatchObject({ defaultType: 'custom', default: field.default });
   });

   it('drops the old default when switching to auto increment', () => {
      expect(applyDraft(f({ defaultType: 'custom', default: '5' }), draft({ type: 'autoincrement' }), 'integer').default).toBeNull();
      expect(applyDraft(f({ defaultType: 'null', default: 'NULL' }), draft({ type: 'autoincrement' }), 'integer').default).toBeNull();
   });

   it('escapes backslashes only where the server reads them as escapes', () => {
      const typed = draft({ type: 'custom', custom: 'C:\\temp' });
      expect(applyDraft(f({}), typed, 'string', true).default).toBe('\'C:\\\\temp\'');
      expect(applyDraft(f({}), typed, 'string').default).toBe('\'C:\\temp\'');
   });

   it.each(['C:\\temp', 'l\'attesa', 'ends with \\', 'a\nb'])('reopens %j as typed with backslash escapes', value => {
      const field = f({});
      Object.assign(field, applyDraft(field, draft({ type: 'custom', custom: value }), 'string', true));
      expect(draftFromField(field, [], true)).toMatchObject({ type: 'custom', custom: value });
   });

   it('reads the escapes of SHOW CREATE TABLE', () => {
      expect(draftFromField(f({ defaultType: 'custom', default: '\'a\\nb\\\\c\'' }), [], true).custom).toBe('a\nb\\c');
   });

   it('keeps a cast with a length', () => {
      expect(unquoteLiteral('\'abc\'::character varying(10)')).toBe('abc');
   });

   it('has no value after a generated column with a blank expression', () => {
      expect(applyDraft(f({ defaultType: 'custom' }), draft({ type: 'generated', generated: ' ' }), 'integer').defaultType).toBe('noval');
   });
});

describe('hasOnUpdate', () => {
   it('is shown for the types that keep a default', () => {
      expect(['noval', 'custom', 'null', 'expression'].every(t => hasOnUpdate(t as DefaultDraft['type']))).toBe(true);
      expect(hasOnUpdate('autoincrement')).toBe(false);
      expect(hasOnUpdate('generated')).toBe(false);
   });
});

describe('defaultPreview', () => {
   it('shows DEFAULT and ON UPDATE', () => {
      expect(defaultPreview(f({ default: 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' }), []))
         .toBe('DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP');
   });

   it('shows the storage of a generated column only when there is a choice', () => {
      expect(defaultPreview(f({ generated: 'a+b', generatedStorage: 'STORED' }), ['VIRTUAL', 'STORED'])).toBe('AS (a+b) STORED');
      expect(defaultPreview(f({ generated: 'a+b', generatedStorage: 'STORED' }), ['STORED'])).toBe('AS (a+b)');
   });

   it('shows auto increment', () => {
      expect(defaultPreview(f({ autoIncrement: true }), [])).toBe('AUTO_INCREMENT');
   });

   it('is empty without a default', () => {
      expect(defaultPreview(f({ default: null, onUpdate: '' }), [])).toBe('');
   });

   it('shows ON UPDATE alone', () => {
      expect(defaultPreview(f({ default: null, onUpdate: 'NOW()' }), [])).toBe('ON UPDATE NOW()');
   });
});

describe('expressionSuggestions', () => {
   const suggest = (client: ClientCode, version: string, field: Partial<TableField>) =>
      expressionSuggestions(f(field), resolveCustomizations(client, version));

   it('suggests the current date, time or timestamp by column type', () => {
      expect(suggest('pg', '16.0', { type: 'DATE' })).toEqual(['CURRENT_DATE']);
      expect(suggest('pg', '16.0', { type: 'TIME WITHOUT TIME ZONE' })).toEqual(['CURRENT_TIME']);
      expect(suggest('pg', '16.0', { type: 'TIMESTAMP WITH TIME ZONE' })).toEqual(['CURRENT_TIMESTAMP']);
      expect(suggest('mssql', '16.0', { type: 'DATE' })).toEqual(['CURRENT_TIMESTAMP']); // No CURRENT_DATE
   });

   it('suggests nothing for types without a current value', () => {
      expect(suggest('pg', '16.0', { type: 'INTERVAL' })).toEqual([]);
      expect(suggest('pg', '16.0', { type: 'TIMESTAMP WITH TIME ZONE', isArray: true })).toEqual([]);
      expect(suggest('mysql', '8.4.0', { type: 'VARCHAR' })).toEqual([]);
   });

   it('uses expression defaults on MySQL only where supported', () => {
      expect(suggest('mysql', '8.0.13', { type: 'DATE' })).toEqual(['(CURRENT_DATE)']);
      expect(suggest('mysql', '8.0.12', { type: 'DATE' })).toEqual([]);
      expect(suggest('mysql', '5.7.44', { type: 'DATETIME' })).toEqual(['CURRENT_TIMESTAMP']);
      expect(suggest('maria', '10.3.0', { type: 'DATE' })).toEqual(['(CURRENT_DATE)']);
   });

   it('repeats the precision of the column on MySQL', () => {
      expect(suggest('mysql', '8.4.0', { type: 'DATETIME', datePrecision: 3 })).toEqual(['CURRENT_TIMESTAMP(3)']);
      expect(suggest('mysql', '8.4.0', { type: 'DATETIME', datePrecision: 0 })).toEqual(['CURRENT_TIMESTAMP']);
      expect(suggest('pg', '16.0', { type: 'TIMESTAMP WITH TIME ZONE', datePrecision: 6 })).toEqual(['CURRENT_TIMESTAMP']);
   });
});
