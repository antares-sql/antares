import { TableField, TableForeign } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import {
   autofillStates,
   availableOrigins,
   blockingReason,
   buildInsertRow,
   ColumnState,
   defaultHint,
   generatorOptions,
   initialStates,
   isRequired
} from '@/libs/insertRows';

const f = (field: Partial<TableField>) => field as TableField;

const customerId = f({ name: 'customer_id', type: 'SMALLINT', autoIncrement: true, nullable: false, default: null });
const storeId = f({ name: 'store_id', type: 'TINYINT', nullable: false, default: null });
const email = f({ name: 'email', type: 'VARCHAR', nullable: true, default: 'NULL' });
const active = f({ name: 'active', type: 'TINYINT', nullable: false, default: '1' });
const lastUpdate = f({ name: 'last_update', type: 'TIMESTAMP', nullable: false, default: 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' });
const full = f({ name: 'full', type: 'VARCHAR', nullable: true, generated: 'concat(a,b)' });
const note = f({ name: 'note', type: 'VARCHAR', nullable: false, default: '\'\'' });
const meta = f({ name: 'meta', type: 'JSON', nullable: true });

const fields = [customerId, storeId, email, active, lastUpdate, full, note, meta];
const length = () => null as number | null;

const storeFk = { field: 'store_id', refSchema: 'sakila', refTable: 'store', refField: 'store_id' } as TableForeign;

describe('insertRows', () => {
   it('starts from the default of enum and set columns, not from their first value', () => {
      const enumValues = '\'G\',\'PG\',\'R\'';
      const value = (type: string, def: string) => initialStates([f({ name: 'c', type, default: def, enumValues })]).c.value;
      expect(value('ENUM', '\'PG\'')).toBe('PG');
      expect(value('mpaa_rating', '\'PG\'::mpaa_rating')).toBe('PG');
      expect(value('SET', '\'G,R\'')).toBe('G,R');
   });

   it('offers only the origins the column allows', () => {
      expect(availableOrigins(full)).toEqual(['default']);
      expect(availableOrigins(storeId)).toEqual(['value', 'generate']);
      expect(availableOrigins(email)).toEqual(['default', 'null', 'value', 'generate']);
   });

   it('offers Generate only when a generator fits the column type', () => {
      expect(availableOrigins(f({ name: 'rating', type: 'ENUM', nullable: true, default: '\'G\'', enumValues: '\'G\',\'PG\'' })))
         .toEqual(['default', 'null', 'value']);
      expect(availableOrigins(f({ name: 'picture', type: 'BLOB', nullable: false }))).toEqual(['value']);
      expect(availableOrigins(f({ name: 'id', type: 'VARBINARY', key: 'pri', nullable: false }))).toContain('generate');
   });

   it('offers Generate on foreign keys whatever their type: existing values of the referenced table', () => {
      const codeFk = f({ name: 'code', type: 'CHAR-BINARY', nullable: false });
      expect(availableOrigins(codeFk)).not.toContain('generate');
      expect(availableOrigins(codeFk, true)).toContain('generate');
   });

   it('lists the existing values generator first on foreign keys', () => {
      const t = (key: string) => key;
      const options = generatorOptions(storeId, t, storeFk);
      expect(options[0].group).toBe('foreign');
      expect(options[0].methods).toEqual([{ value: 'foreign.existing', label: 'database.existingValueOf' }]);
      expect(generatorOptions(storeId, t)[0].group).not.toBe('foreign');
   });

   it('leaves optional foreign keys to the database when filling with fake data', () => {
      const langFk = { field: 'lang_id', refSchema: 'sakila', refTable: 'language', refField: 'language_id' } as TableForeign;
      const langId = f({ name: 'lang_id', type: 'TINYINT', nullable: true, default: 'NULL' });
      const filled = autofillStates([langId], initialStates([langId]), [langFk]);
      expect(filled.lang_id.origin).toBe('default');
   });

   it('sends the referenced column of a foreign key generator', () => {
      const states = initialStates([storeId]);
      states.store_id = { ...states.store_id, origin: 'generate', group: 'foreign', method: 'existing', params: { refSchema: 'sakila', refTable: 'store', refField: 'store_id' } };
      expect(buildInsertRow([storeId], states, length).store_id)
         .toEqual({ group: 'foreign', method: 'existing', params: { refSchema: 'sakila', refTable: 'store', refField: 'store_id' }, value: null, length: null });
   });

   it('marks as required only columns without a database default', () => {
      expect(isRequired(storeId)).toBe(true);
      expect(isRequired(note)).toBe(false);
      expect(isRequired(customerId)).toBe(false);
      expect(isRequired(meta)).toBe(false);
   });

   it('describes the default the database will apply', () => {
      expect(defaultHint(lastUpdate)).toBe('CURRENT_TIMESTAMP · on update');
      expect(defaultHint(note)).toBe('\'\'');
      expect(defaultHint(customerId)).toBe('auto_increment');
      expect(defaultHint(email)).toBe('NULL');
      expect(defaultHint(meta)).toBe('NULL');
      expect(defaultHint(full)).toBe('concat(a,b)');
   });

   it('starts columns with a database default on Default', () => {
      const states = initialStates(fields);
      for (const name of ['customer_id', 'email', 'active', 'last_update', 'full', 'note', 'meta'])
         expect(states[name].origin, name).toBe('default');
      expect(states.store_id.origin).toBe('value');
   });

   it('prefills Value with the parsed default, to edit it', () => {
      const states = initialStates(fields);
      expect(states.active.value).toBe(1);
      expect(states.note.value).toBe('');
   });

   it('duplicates a row as values, objects as JSON', () => {
      const states = initialStates(fields, { customer_id: 5, store_id: 1, email: 'a@b.it', active: 0, last_update: '2026-01-01 00:00:00', full: 'x', note: 'n', meta: { a: 1 } });
      expect(states.customer_id.origin).toBe('default');
      expect(states.last_update.origin).toBe('default');
      expect(states.full.origin).toBe('default');
      expect(states.store_id).toMatchObject({ origin: 'value', value: 1 });
      expect(states.meta).toMatchObject({ origin: 'value', value: '{"a":1}' });
      expect(states.email).toMatchObject({ origin: 'value', value: 'a@b.it' });
   });

   it('duplicates a NULL value as NULL', () => {
      const states = initialStates(fields, { customer_id: 5, store_id: 1, email: null });
      expect(states.email.origin).toBe('null');
   });

   it('blocks the insert while a required column has no value', () => {
      const states = initialStates(fields);
      expect(blockingReason(fields, states)).toBeNull();

      states.store_id = { ...states.store_id, origin: 'default' };
      expect(blockingReason(fields, states)).toEqual({ kind: 'missing', columns: ['store_id'] });
   });

   it('blocks the insert while a generated column has no generator', () => {
      const states = initialStates(fields);
      states.email = { ...states.email, origin: 'generate', group: null, method: null };
      expect(blockingReason(fields, states)).toEqual({ kind: 'missing', columns: ['email'] });
   });

   it('blocks the insert when every column is on Default', () => {
      const optional = fields.filter(field => field !== storeId);
      expect(blockingReason(optional, initialStates(optional))).toEqual({ kind: 'empty' });
   });

   it('lists the generators that fit the column type, grouped', () => {
      const t = (key: string) => key;
      const text = generatorOptions(email, t);
      const internet = text.find(group => group.group === 'internet');
      expect(internet.label).toBe('faker.internet');
      expect(internet.methods.map(m => m.value)).toContain('internet.email');
      expect(internet.methods.find(m => m.value === 'internet.email').label).toBe('faker.email');

      const numbers = generatorOptions(storeId, t);
      expect(numbers.find(group => group.group === 'internet')).toBeUndefined();
      const random = numbers.find(group => group.group === 'random');
      expect(random.methods.find(m => m.value === 'random.number').params).toEqual(['min', 'max']);
   });

   it('fills with fake data what the user did not set', () => {
      const firstName = f({ name: 'first_name', type: 'VARCHAR', nullable: false, default: null });
      const createDate = f({ name: 'create_date', type: 'DATETIME', nullable: false, default: null });
      const all = [...fields, firstName, createDate];
      const states = initialStates(all);
      states.note = { ...states.note, origin: 'value', value: 'typed' };

      const filled = autofillStates(all, states, [storeFk]);
      expect(filled.email).toMatchObject({ origin: 'generate', group: 'internet', method: 'email' });
      expect(filled.first_name).toMatchObject({ origin: 'generate', group: 'name', method: 'firstName' });
      expect(filled.create_date).toMatchObject({ origin: 'generate', group: 'date', method: 'past' });
      expect(filled.customer_id.origin).toBe('default'); // auto increment
      expect(filled.last_update.origin).toBe('default'); // on update
      expect(filled.active.origin).toBe('default'); // has a database default, name says nothing
      expect(filled.note).toMatchObject({ origin: 'value', value: 'typed' }); // set by the user
      expect(filled.store_id).toMatchObject({ origin: 'generate', group: 'foreign', method: 'existing', params: { refSchema: 'sakila', refTable: 'store', refField: 'store_id' } });
      expect(filled.meta.origin).toBe('default'); // nothing fits
   });

   it('builds the payload: Default omitted, NULL and values as manual, generators by method', () => {
      const states: Record<string, ColumnState> = initialStates(fields);
      states.store_id = { ...states.store_id, origin: 'value', value: '' };
      states.email = { ...states.email, origin: 'generate', group: 'internet', method: 'email' };
      states.meta = { ...states.meta, origin: 'null' };

      const row = buildInsertRow(fields, states, length);
      expect(Object.keys(row).sort()).toEqual(['email', 'meta', 'store_id']);
      expect(row.store_id).toMatchObject({ group: 'manual', value: '' });
      expect(row.meta).toMatchObject({ group: 'manual', value: null });
      expect(row.email).toMatchObject({ group: 'internet', method: 'email', value: null });
   });
});
