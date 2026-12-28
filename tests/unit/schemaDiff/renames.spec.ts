import { DiffRename, SchemaSnapshot, SnapshotColumn, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { applyRenames, proposeRenames, renameNames } from 'common/libs/schemaDiff/renames';
import { describe, expect, it } from 'vitest';

const column = (name: string, type = 'integer', more: Partial<SnapshotColumn> = {}): SnapshotColumn => ({ name, type, nullable: true, ...more });
const table = (name: string, more: Partial<SnapshotTable> = {}): SnapshotTable => ({ name, columns: [column('id')], indexes: [], foreigns: [], checks: [], ...more });
const schema = (name: string, tables: SnapshotTable[], more: Partial<SchemaSnapshot> = {}): SchemaSnapshot => ({
   format: 1, client: 'pg', version: '16', name, caseSensitive: { objects: true, columns: true }, tables, objects: [], notices: [], ...more
});
const foreign = (columns: string[], refTable: string, refColumns: string[]) => ({ name: 'fk', columns, refTable, refColumns, onUpdate: 'NO ACTION', onDelete: 'NO ACTION' });

describe('names in a text', () => {
   it('are changed, but not in strings and comments', () => {
      expect(renameNames('a > 0 AND "a" <> \'a\' -- a', 'pg', new Map([['a', 'b']]))).toBe('b > 0 AND "b" <> \'a\' -- a');
   });
   it('get their quotes if they need them', () => {
      expect(renameNames('a > 0', 'pg', new Map([['a', 'B "c"']]))).toBe('"B ""c""" > 0');
      expect(renameNames('[a] > 0', 'mssql', new Map([['a', 'b]c']]))).toBe('[b]]c] > 0');
      expect(renameNames('`a` > 0', 'mysql', new Map([['a', 'b']]))).toBe('`b` > 0');
   });
   it('are found in the case that the engine gives them', () => {
      expect(renameNames('Old_a > "Old_a"', 'firebird', new Map([['OLD_A', 'B']]))).toBe('B > "Old_a"');
      expect(renameNames('OLD_A > 0', 'firebird', new Map([['OLD_A', 'b']]))).toBe('"b" > 0');
      expect(renameNames('OLD_A > 0', 'duckdb', new Map([['old_a', 'b']]))).toBe('b > 0');
   });
});

describe('changes of name', () => {
   it('are only of columns in Firebird, where a table can\'t have another name', () => {
      const [source, target] = ['A', 'B'].map(name => schema('', [table(name)], { client: 'firebird' }));
      expect(applyRenames(target, source, [{ kind: 'table', from: 'B', to: 'A' }]).tables.size).toBe(0);
      expect(proposeRenames(compareSchemas(source, target))).toEqual([]);
   });

   const rename: DiffRename = { kind: 'column', table: 't', from: 'old', to: 'new' };
   const before = schema('dst', [
      table('t', {
         columns: [column('id'), column('old', 'text')],
         indexes: [{ name: 't_old_idx', type: 'INDEX', parts: [{ column: 'old' }], where: 'old <> \'old\'' }],
         checks: [{ name: 'c', clause: 'old <> \'\'' }]
      }),
      table('child', { foreigns: [foreign(['id'], 't', ['old'])] })
   ]);
   const after = schema('src', [
      table('t', {
         columns: [column('id'), column('new', 'text')],
         indexes: [{ name: 't_new_idx', type: 'INDEX', parts: [{ column: 'new' }], where: 'new <> \'old\'' }],
         checks: [{ name: 'c', clause: 'new <> \'\'' }]
      }),
      table('child', { foreigns: [foreign(['id'], 't', ['new'])] })
   ]);

   it('of a column make one change of a column dropped and one created, and of all that uses it', () => {
      expect(compareSchemas(after, before).objects.map(({ status }) => status)).toEqual(['change', 'change']);
      const [parent, child] = compareSchemas(after, before, {}, [rename]).objects;
      expect(child.status).toBe('equal');
      expect(parent.changes).toMatchObject([{
         kind: 'column', status: 'change', name: 'new', targetName: 'old', risk: 'safe', properties: [{ name: 'name', source: 'new', target: 'old' }]
      }]);
   });

   it('of a table keep its columns and the foreign keys to it', () => {
      const old = schema('dst', [table('old'), table('child', { foreigns: [foreign(['id'], 'old', ['id'])] })]);
      const wanted = schema('src', [table('new'), table('child', { foreigns: [foreign(['id'], 'new', ['id'])] })]);
      const { objects } = compareSchemas(wanted, old, {}, [{ kind: 'table', from: 'old', to: 'new' }]);
      expect(objects.map(({ name, targetName, status, risk }) => [name, targetName, status, risk])).toEqual([['new', 'old', 'change', 'safe'], ['child', undefined, 'equal', 'safe']]);
      expect(objects[0].changes).toMatchObject([{ kind: 'table', properties: [{ name: 'name', source: 'new', target: 'old' }] }]);
   });

   it('don\'t change the snapshot, and the ones that can\'t be done anymore are ignored', () => {
      const copy = JSON.parse(JSON.stringify(before));
      applyRenames(before, after, [rename]);
      expect(before).toEqual(copy);
      const wrong: DiffRename[] = [{ ...rename, from: 'id' }, { ...rename, to: 'missing' }, { ...rename, table: 'missing' }, { kind: 'table', from: 't', to: 'child' }];
      expect(applyRenames(before, after, wrong).snapshot).toBe(before);
   });
});

describe('proposed changes of name', () => {
   const propose = (source: SnapshotTable[], target: SnapshotTable[], more: Partial<SchemaSnapshot> = {}) => proposeRenames(compareSchemas(schema('src', source, more), schema('dst', target, more)));

   it('are the dropped columns with a compatible type, the same type first', () => {
      const source = table('t', { columns: [column('id'), column('total', 'bigint')] });
      const target = table('t', { columns: [column('id'), column('small'), column('sum', 'bigint'), column('note', 'text')] });
      expect(propose([source], [target])).toEqual([{ kind: 'column', table: 't', to: 'total', from: ['sum', 'small'] }]);
   });

   it('are also the ones used by an expression', () => {
      const source = table('t', { columns: [column('b')] });
      const target = table('t', { columns: [column('a'), column('twice', 'integer', { generated: { expression: 'a * 2', stored: true } })] });
      expect(propose([source], [target], { client: 'mysql' })).toHaveLength(1);
   });

   it('are the dropped tables with half of the columns', () => {
      const columns = [column('id'), column('name', 'text'), column('price')];
      expect(propose([table('goods', { columns })], [table('items', { columns: columns.slice(0, 2) }), table('other', { columns: [column('x')] })]))
         .toEqual([{ kind: 'table', to: 'goods', from: ['items'] }]);
   });
});
