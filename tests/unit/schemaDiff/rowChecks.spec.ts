/** SQL that counts the rows a migration would stop for. What the counts are on a server is in the integration tests */
import { ClientCode } from 'common/interfaces/antares';
import { DiffRename, SchemaSnapshot, SnapshotColumn, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { describe, expect, it } from 'vitest';

import { loadScriptEngine } from '../../../src/main/libs/db/EngineRegistry';

const column = (name: string, type = 'int', more: Partial<SnapshotColumn> = {}): SnapshotColumn => ({ name, type, nullable: true, ...more });
const table = (name: string, more: Partial<SnapshotTable> = {}): SnapshotTable => ({ name, columns: [column('id')], indexes: [], foreigns: [], checks: [], ...more });
const snapshot = (client: ClientCode, name: string, tables: SnapshotTable[]): SchemaSnapshot => ({
   format: 1, client, version: '16', name, caseSensitive: { objects: true, columns: true }, tables, objects: [], notices: []
});
const unique = (...columns: string[]) => ({ name: 'uq', type: 'UNIQUE' as const, parts: columns.map(name => ({ column: name })) });
const foreign = (columns: string[], refTable: string, more = {}) => ({ name: 'fk', columns, refTable, refColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'NO ACTION', ...more });

async function checksOf (client: ClientCode, source: SnapshotTable[], target: SnapshotTable[], renames: DiffRename[] = []) {
   const [from, to] = [snapshot(client, 'dev', source), snapshot(client, 'shop', target)];
   const { createRowCheckWriter } = await loadScriptEngine(client);
   const writer = createRowCheckWriter({ source: from, target: to, diff: compareSchemas(from, to, {}, renames), renames });
   return writer.checks.map(check => 'rows' in check ? check.rows : 'sql' in check ? check.sql : writer.countTogether(check.from, [check.condition]));
}

describe('rows that stop a migration', () => {
   it('are looked for with the names of the destination', async () => {
      const renames: DiffRename[] = [{ kind: 'table', from: 'old', to: 'new' }, { kind: 'column', table: 'new', from: 'a "b', to: 'c' }];
      const more = [column('x'), column('y'), column('z'), column('w')];
      const target = [table('old', { columns: [column('id'), column('a "b'), ...more] }), table('u')];
      const source = [table('new', { columns: [column('id'), column('c', 'int', { nullable: false }), ...more], checks: [{ name: 'ck', clause: '(dev.f(c) > 0)' }] }), table('u', { foreigns: [foreign(['id'], 'new', { refColumns: ['c'] })] })];
      expect(await checksOf('pg', source, target, renames)).toEqual([
         'SELECT COUNT(*) AS "c0" FROM (SELECT "id", "a ""b" AS "c", "x", "y", "z", "w" FROM "shop"."old") AS "new" WHERE "c" IS NULL',
         'SELECT COUNT(*) AS "c0" FROM (SELECT "id", "a ""b" AS "c", "x", "y", "z", "w" FROM "shop"."old") AS "new" WHERE NOT ((shop.f(c) > 0))',
         'SELECT COUNT(*) AS "total" FROM "shop"."u" AS "child" WHERE ("child"."id" IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM (SELECT "id", "a ""b" AS "c", "x", "y", "z", "w" FROM "shop"."old") AS "parent" WHERE "parent"."c" = "child"."id")'
      ].map(sql => sql.replace('shop.f', '"shop".f')));
   });

   it('are unknown where the values change, or are written, in the script', async () => {
      const withUnique = (more: SnapshotColumn, name = 'a') => [table('t', { columns: [column('id'), more], indexes: [unique(name)] })];
      const plain = [table('t', { columns: [column('id'), column('a', 'text')] })];
      expect((await checksOf('pg', withUnique(column('a', 'int')), plain))[1]).toBeNull();
      expect(await checksOf('pg', withUnique(column('a', 'int', { nullable: false })), [table('t')])).toEqual(['SELECT COUNT(*) AS "c0" FROM "shop"."t" AS "t"', null]);
      expect(await checksOf('pg', withUnique(column('a', 'int', { default: 'random()' })), [table('t')])).toEqual([null]);
      expect(await checksOf('pg', withUnique(column('a', 'int', { generated: { expression: 'id + 1', stored: true } })), [table('t')])).toEqual([null]);
      // Numbered by the server
      expect(await checksOf('mysql', withUnique(column('a', 'int', { nullable: false, autoIncrement: 'AUTO_INCREMENT' })), [table('t')])).toEqual([0]);
   });

   it('are none where the server doesn\'t look at them', async () => {
      const source = [table('t', { checks: [{ name: 'ck', clause: '(id > 0)', extra: 'NOT VALID' }], foreigns: [foreign(['id'], 'p', { extra: 'NOT VALID' })] }), table('p')];
      expect(await checksOf('pg', source, [table('t'), table('p')])).toEqual([0, 0]);
   });

   it('are searched as the index of each engine compares them', async () => {
      const indexed = (index: SnapshotTable['indexes'][number]) => [table('t', { columns: [column('id'), column('a', 'varchar(20)')], indexes: [index] })];
      const target = [table('t', { columns: [column('id'), column('a', 'varchar(20)')] })];
      const of = async (client: ClientCode, index: SnapshotTable['indexes'][number]) => (await checksOf(client, indexed(index), target))[0];
      expect(await of('mysql', { name: 'uq', type: 'UNIQUE', parts: [{ column: 'a', prefix: 5 }] })).toContain('GROUP BY LEFT(`a`, 5) HAVING');
      expect(await of('sqlite', { name: 'uq', type: 'UNIQUE', parts: [{ column: 'a', modifiers: 'COLLATE NOCASE DESC' }] })).toContain('GROUP BY "a" COLLATE NOCASE HAVING');
      expect(await of('pg', { name: 'uq', type: 'UNIQUE', parts: [{ expression: 'lower(a)' }], where: '(id > 1)' })).toContain('WHERE ((id > 1)) AND ((lower(a)) IS NOT NULL) GROUP BY (lower(a)) HAVING');
      expect(await of('pg', { ...unique('id', 'a'), extra: 'NULLS NOT DISTINCT' })).not.toContain('WHERE');
      expect(await of('mssql', unique('id', 'a'))).not.toContain('WHERE');
      expect(await of('firebird', unique('id', 'a'))).toContain('WHERE ("id" IS NOT NULL OR "a" IS NOT NULL)');
   });

   it('of a foreign key can be in another schema, and a full one wants all its columns', async () => {
      const [sql] = await checksOf('pg', [table('t', { columns: [column('id'), column('b')], foreigns: [{ ...foreign(['id', 'b'], 'p', { extra: 'MATCH FULL', refSchema: 'other' }), refColumns: ['x', 'y'] }] })], [table('t', { columns: [column('id'), column('b')] })]);
      expect(sql).toBe('SELECT COUNT(*) AS "total" FROM "shop"."t" AS "child" WHERE ("child"."id" IS NOT NULL OR "child"."b" IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM "other"."p" AS "parent" WHERE "parent"."x" = "child"."id" AND "parent"."y" = "child"."b")');
   });

   it('of the same table are counted with one reading', async () => {
      const { createRowCheckWriter } = await loadScriptEngine('pg');
      const empty = snapshot('pg', 's', []);
      const writer = createRowCheckWriter({ source: empty, target: empty, diff: compareSchemas(empty, empty), renames: [] });
      expect(writer.countTogether('t', ['a IS NULL', undefined])).toBe('SELECT SUM(CASE WHEN a IS NULL THEN 1 ELSE 0 END) AS "c0", COUNT(*) AS "c1" FROM t');
   });
});
