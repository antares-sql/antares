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
