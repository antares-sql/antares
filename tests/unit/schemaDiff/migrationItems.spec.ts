import { SchemaSnapshot, SnapshotColumn, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { defaultSelection, migrationItems, setSelected } from 'common/libs/schemaDiff/migrationItems';
import { describe, expect, it } from 'vitest';

const column = (name: string, type = 'int', more: Partial<SnapshotColumn> = {}): SnapshotColumn => ({ name, type, nullable: true, ...more });
const table = (name: string, more: Partial<SnapshotTable> = {}): SnapshotTable => ({ name, columns: [column('id')], indexes: [], foreigns: [], checks: [], ...more });
const schema = (name: string, tables: SnapshotTable[], more: Partial<SchemaSnapshot> = {}): SchemaSnapshot => ({
   format: 1, client: 'pg', version: '16', name, caseSensitive: { objects: true, columns: true }, tables, objects: [], notices: [], ...more
});
const foreign = (name: string, columns: string[], refTable: string) => ({ name, columns, refTable, refColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'NO ACTION' });
const view = (name: string, definition: string): SnapshotObject => ({ type: 'view', name, definition });

const itemsOf = (source: SnapshotTable[], target: SnapshotTable[], { from = [], to = [], ...more }: Partial<SchemaSnapshot> & { from?: SnapshotObject[]; to?: SnapshotObject[] } = {}) =>
   migrationItems(compareSchemas(schema('src', source, { ...more, objects: from }), schema('dst', target, { ...more, objects: to })));
/** A readable name instead of the key */
const label = (key: string) => key.split('\0').filter(Boolean).join(' ');
const labels = (keys: Iterable<string>) => [...keys].map(label).sort();
const keyOf = (items: ReturnType<typeof migrationItems>, name: string) => items.find(({ key }) => label(key) === name).key;

describe('what is selected at first', () => {
   it('is what has to be created or changed, but not what deletes data or is only in the destination', () => {
      const items = itemsOf(
         [table('new'), table('t', { columns: [column('id'), column('added'), column('longer', 'varchar(20)'), column('number')] })],
         [table('t', { columns: [column('id'), column('longer', 'varchar(10)'), column('number', 'text'), column('gone')], indexes: [{ name: 'ix', type: 'INDEX', parts: [{ column: 'id' }] }] }), table('old')],
         { to: [view('v', 'SELECT 1')] }
      );
      expect(items.map(({ key }) => label(key)).sort()).toEqual([
         'table new', 'table old', 'table t column change longer', 'table t column change number', 'table t column create added', 'table t column drop gone', 'table t index drop ix', 'view v'
      ]);
      expect(labels(defaultSelection(items))).toEqual(['table new', 'table t column change longer', 'table t column create added', 'table t index drop ix']);
   });
});

describe('what depends on something else', () => {
   const source = [
      table('parent'),
      table('t', { columns: [column('id'), column('a'), column('parent_id')], indexes: [{ name: 'ix', type: 'INDEX', parts: [{ column: 'a' }] }], foreigns: [foreign('fk', ['parent_id'], 'parent')], checks: [{ name: 'ck', clause: '(a > 0)' }] })
   ];
   const items = itemsOf(source, [table('t')], { from: [view('v', 'SELECT t.a FROM src.t'), view('w', 'SELECT n FROM src.v'), view('x', 'SELECT id FROM src.t')] });
   const all = defaultSelection(items);

   it('is left out with it, and only that', () => {
      const { selected, others } = setSelected(items, all, [keyOf(items, 'table t column create a')], false);
      expect(labels(others)).toEqual(['table t check create ck', 'table t index create ix', 'view v', 'view w']);
      expect(labels(selected)).toEqual(['table parent', 'table t column create parent_id', 'table t foreign create fk', 'view x']);
      expect(labels(setSelected(items, all, [keyOf(items, 'table parent')], false).others)).toEqual(['table t foreign create fk']);
   });

   it('is selected with what it needs', () => {
      const { selected, others } = setSelected(items, new Set(), [keyOf(items, 'view w')], true);
      expect(labels(others)).toEqual(['table t column create a', 'view v']);
      expect(selected.size).toBe(3);
   });

   it('is a new table with a type that is not there yet', () => {
      const mood: SnapshotObject = { type: 'type', name: 'mood', definition: 'ENUM (\'a\')' };
      const typed = itemsOf([table('t', { columns: [column('m', 'src.mood')] })], [], { from: [mood] });
      expect(labels(typed.find(({ key }) => label(key) === 'table t').needs)).toEqual(['type mood']);
   });

   it('is what has to go before a column or a table does', () => {
      const dropped = itemsOf([table('t'), table('child')], [
         table('t', { columns: [column('id'), column('a')], indexes: [{ name: 'ix', type: 'INDEX', parts: [{ column: 'id' }, { column: 'a' }] }] }),
         table('child', { foreigns: [foreign('fk', ['id'], 'gone')] }),
         table('gone')
      ], { to: [view('v', 'SELECT a FROM dst.t')] });
      expect(labels(setSelected(dropped, new Set(), [keyOf(dropped, 'table t column drop a')], true).others)).toEqual(['table t index drop ix', 'view v']);
      expect(labels(setSelected(dropped, new Set(), [keyOf(dropped, 'table gone')], true).others)).toEqual(['table child foreign drop fk']);
   });
});

describe('what a script can\'t do', () => {
   it('can\'t be selected, nor what needs it', () => {
      const source = [table('t', { columns: [column('id', 'int', { autoIncrement: 'IDENTITY(1,1)' })], properties: { temporal: 'SYSTEM_VERSIONED' } })];
      const items = itemsOf(source, [table('t')], { client: 'mssql' });
      expect(items.map(({ key, obstacle }) => [label(key), obstacle])).toEqual([['table t column change id', 'notScriptable'], ['table t table change t', 'notScriptable']]);
      expect(defaultSelection(items).size).toBe(0);
      expect(setSelected(items, new Set(), items.map(({ key }) => key), true).selected.size).toBe(0);

      const special = itemsOf([table('p', { properties: { partitioned: 'yes' } }), table('t', { foreigns: [foreign('fk', ['id'], 'p')] })], [table('t')]);
      expect(special.map(({ key, obstacle }) => [label(key), obstacle])).toEqual([['table p', 'notScriptable'], ['table t foreign create fk', 'needsOther']]);
   });

   const obstacles = (items: ReturnType<typeof migrationItems>) => items.map(({ key, obstacle }) => [label(key), obstacle]);

   it('in DuckDB is another table with the rows of one that refers to itself, or of the ones it needs', () => {
      const sequence = (definition: string): SnapshotObject => ({ type: 'sequence', name: 's', definition });
      const tree = (foreigns = [foreign('self', ['up'], 'tree')], more: Partial<SnapshotColumn> = {}, columns: SnapshotColumn[] = []) =>
         table('tree', { columns: [column('id'), column('up'), column('a', 'int', more), ...columns], foreigns });
      const compare = (source: SnapshotTable[], target: SnapshotTable[]) => obstacles(itemsOf(source, target, { client: 'duckdb' }));
      expect(compare([tree([], {}, [column('b')])], [tree([])])).toEqual([['table tree column create b', undefined]]);
      expect(compare([tree(undefined, { default: '1' }, [column('b'), column('c', 'int', { nullable: false })])], [tree()])).toEqual([
         ['table tree column change a', undefined], ['table tree column create b', undefined], ['table tree column create c', 'notScriptable']
      ]);
      expect(compare([tree(undefined, { type: 'bigint' })], [tree()])).toEqual([['table tree column change a', 'notScriptable']]);
      expect(compare([tree()], [tree([])])).toEqual([['table tree foreign create self', 'notScriptable']]);
      expect(compare([tree()], [])).toEqual([['table tree', undefined]]);
      // The parent of its other foreign key
      const other = foreign('other', ['a'], 't');
      const both = tree([foreign('self', ['up'], 'tree'), other]);
      expect(compare([both, table('t', { columns: [column('id', 'bigint')] })], [both, table('t')])).toEqual([['table t column change id', 'notScriptable']]);

      const dropped = itemsOf([tree([], { type: 'bigint' })], [tree()], { client: 'duckdb' });
      expect(labels(setSelected(dropped, new Set(), [keyOf(dropped, 'table tree column change a')], true).others)).toEqual(['table tree foreign drop self']);
      expect(obstacles(itemsOf([], [], { client: 'duckdb', from: [sequence('INCREMENT 2')], to: [sequence('INCREMENT 1')] }))).toEqual([['sequence s', 'notScriptable']]);
   });

   it('in Firebird is a column numbered in another way, another kind of table or the start of a sequence', () => {
      const identity = { autoIncrement: 'BY DEFAULT AS IDENTITY', nullable: false };
      const sequence = (definition: string): SnapshotObject => ({ type: 'sequence', name: 'S', definition });
      const compare = (source: SnapshotTable, target: SnapshotTable) => obstacles(itemsOf([source], [target], { client: 'firebird' }));
      expect(compare(table('T', { columns: [column('ID', 'INTEGER', identity)] }), table('T', { columns: [column('ID', 'INTEGER', { nullable: false })] }))).toEqual([['table T column change ID', 'notScriptable']]);
      expect(compare(table('T', { columns: [column('ID', 'BIGINT', identity)] }), table('T', { columns: [column('ID', 'INTEGER', identity)] }))).toEqual([['table T column change ID', undefined]]);
      expect(compare(table('T', { columns: [column('ID', 'SMALLINT', identity)] }), table('T', { columns: [column('ID', 'INTEGER', identity)] }))).toEqual([['table T column change ID', 'notScriptable']]);
      expect(compare(table('T', { columns: [column('id'), column('N', 'INTEGER', identity)] }), table('T'))).toEqual([['table T column create N', 'notScriptable']]);
      expect(compare(table('T', { properties: { temporary: 'DELETE ROWS' } }), table('T'))).toEqual([['table T table change T', 'notScriptable']]);
      expect(obstacles(itemsOf([table('T', { properties: { temporary: 'DELETE ROWS' } })], [], { client: 'firebird' }))).toEqual([['table T', undefined]]);
      expect(compare(table('T', { properties: { security: 'DEFINER' } }), table('T'))).toEqual([['table T table change T', undefined]]);
      const change = (to: string) => obstacles(itemsOf([], [], { client: 'firebird', from: [sequence(to)], to: [sequence('START WITH 1 INCREMENT BY 1')] }));
      expect(change('START WITH 1 INCREMENT BY 5')).toEqual([['sequence S', undefined]]);
      expect(change('START WITH 9 INCREMENT BY 1')).toEqual([['sequence S', 'notScriptable']]);
   });

   it('is not the change of name of something that is said to be the same', () => {
      const diff = compareSchemas(schema('src', [table('t', { columns: [column('b')] })]), schema('dst', [table('t', { columns: [column('a')] })]), {}, [{ kind: 'column', table: 't', from: 'a', to: 'b' }]);
      const [item] = migrationItems(diff);
      expect(item.isFixed).toBe(true);
      expect(setSelected([item], new Set([item.key]), [item.key], false).selected.size).toBe(1);
   });
});

it('a new required column without a default needs a value', () => {
   const items = itemsOf([table('t', { columns: [column('id'), column('a', 'int', { nullable: false }), column('b', 'int', { nullable: false, default: '1' })] })], [table('t')]);
   expect(items.map(({ needsFill }) => !!needsFill)).toEqual([true, false]);
});
