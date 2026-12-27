import { TableField } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';

import { autoIncrementColumns, generatedColumns, isAutoIncrement, omittableColumns } from '../../../src/renderer/libs/autoIncrement';

const field = (table: string, name: string, extra: object = {}) => ({ schema: 's', table, name, ...extra }) as TableField;

const structure: Record<string, TableField[]> = {
   users: [field('users', 'id', { autoIncrement: true }), field('users', 'name')],
   orders: [field('orders', 'id', { default: 'nextval(\'orders_id_seq\'::regclass)' }), field('orders', 'user_id')]
};
const read = async (_uid: string, { table }: { table: string }) => structure[table] ?? [];

describe('isAutoIncrement', () => {
   it('knows AUTO_INCREMENT, identities and defaults from a sequence', () => {
      expect(isAutoIncrement({ autoIncrement: true })).toBe(true);
      expect(isAutoIncrement({ isIdentity: true })).toBe(true);
      expect(isAutoIncrement({ default: 'nextval(\'t_id_seq\'::regclass)' })).toBe(true);
      expect(isAutoIncrement({ default: 'now()' })).toBe(false);
      expect(isAutoIncrement({ autoIncrement: false, default: null })).toBe(false);
   });
});

describe('omittableColumns', () => {
   it('gives none when no other column would be left', () => {
      expect(omittableColumns([{ autoIncrement: true }, {}])).toEqual([0]);
      expect(omittableColumns([{ autoIncrement: true }])).toEqual([]);
      expect(omittableColumns([{ autoIncrement: true }, { generated: 'id * 2' }])).toEqual([]);
   });
});

describe('generatedColumns', () => {
   it('finds the columns computed by the database', () => {
      expect(generatedColumns([{}, { generated: 'a * 2' }, { generated: undefined }])).toEqual([1]);
      expect(generatedColumns([{ isSystemValue: true }, {}])).toEqual([0]);
      expect(generatedColumns([{ generated: 'a * 2' }])).toEqual([]);
   });
});

describe('autoIncrementColumns', () => {
   it('finds them by table, not by name alone', async () => {
      expect(await autoIncrementColumns('c', [field('orders', 'user_id'), field('users', 'id'), field('users', 'name')], read)).toEqual([1]);
      expect(await autoIncrementColumns('c', [field('orders', 'id'), field('users', 'id'), field('users', 'name')], read)).toEqual([0, 1]);
   });

   it('follows the original name of an aliased column', async () => {
      expect(await autoIncrementColumns('c', [field('users', 'user', { orgName: 'id' }), field('users', 'id', { orgName: 'name' })], read)).toEqual([0]);
   });

   it('ignores computed columns and tables that can\'t be read', async () => {
      expect(await autoIncrementColumns('c', [field(null, 'id'), field('gone', 'id'), field('users', 'name')], read)).toEqual([]);
   });
});
