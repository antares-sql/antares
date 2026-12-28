import { DiffOptions, DiffRename, SchemaSnapshot, SnapshotColumn, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { migrationItems, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { describe, expect, it } from 'vitest';

import { objectStates, renamesOf, restoredSelection, scriptFileName, swappedRenames, toggled, withRename } from '@/libs/schemaMigration';

const OPTIONS: DiffOptions = { columnOrder: false, comments: false, collation: false, definer: false, tableOptions: false };
const column = (name: string, type = 'integer'): SnapshotColumn => ({ name, type, nullable: true });
const table = (name: string, columns: SnapshotColumn[], more: Partial<SnapshotTable> = {}): SnapshotTable => ({ name, columns, indexes: [], foreigns: [], checks: [], ...more });
const snapshot = (name: string, tables: SnapshotTable[]): SchemaSnapshot => ({ client: 'pg', version: '16', name, caseSensitive: { objects: true, columns: true }, tables, objects: [], notices: [] } as SchemaSnapshot);

const source = snapshot('a', [
   table('orders', [column('id'), column('total'), column('note', 'text')], { indexes: [{ name: 'by_total', type: 'INDEX', parts: [{ column: 'total' }] }] }),
   table('new', [column('id')]),
   table('same', [column('id')])
]);
const target = snapshot('b', [
   table('orders', [column('id'), column('old_note', 'text')]),
   table('gone', [column('other', 'text')]),
   table('same', [column('id')])
]);
const itemsOf = (renames: DiffRename[] = []) => migrationItems(compareSchemas(source, target, OPTIONS, renames));
const keyOf = (items: ReturnType<typeof itemsOf>, name: string) => items.find(({ object, change }) => (change ?? object).name === name).key;

describe('selection of the differences', () => {
   it('is on each object: all of it, a part, or nothing', () => {
      const items = itemsOf();
      const states = objectStates(items, restoredSelection(items, new Map()));
      const stateOf = (name: string) => states.get(objectKey({ type: 'table', name }));
      expect(stateOf('orders')).toEqual({ state: 'some', isLocked: false });
      expect(stateOf('new')).toEqual({ state: 'all', isLocked: false });
      expect(stateOf('gone')).toEqual({ state: 'none', isLocked: false });
      expect(stateOf('same')).toBeUndefined();
   });

   it('keeps what the user chose in another comparison', () => {
      const items = itemsOf();
      const { choices, others } = toggled(items, restoredSelection(items, new Map()), new Map(), [keyOf(items, 'total')], false);
      expect(others).toEqual([keyOf(items, 'by_total')]);
      const again = restoredSelection(itemsOf(), choices);
      expect(again.has(keyOf(items, 'total'))).toBe(false);
      expect(again.has(keyOf(items, 'by_total'))).toBe(false);
      expect(again.has(keyOf(items, 'note'))).toBe(true);
      // Back in, with what it needs
      const back = toggled(items, again, choices, [keyOf(items, 'by_total')], true);
      expect(back.others).toEqual([keyOf(items, 'total')]);
      expect(restoredSelection(items, back.choices).has(keyOf(items, 'total'))).toBe(true);
   });

   it('doesn\'t let out an object with a new name', () => {
      const items = itemsOf([{ kind: 'column', table: 'orders', from: 'old_note', to: 'note' }]);
      const only = items.filter(({ change }) => change?.name === 'note');
      expect(objectStates(only, restoredSelection(only, new Map())).get(objectKey({ type: 'table', name: 'orders' }))).toEqual({ state: 'all', isLocked: true });
   });
});

describe('changes of name', () => {
   const note: DiffRename = { kind: 'column', table: 'orders', from: 'old_note', to: 'note' };

   it('are one for each thing', () => {
      expect(withRename([], { kind: 'column', table: 'orders', to: 'note' }, 'old_note')).toEqual([note]);
      expect(withRename([note], { kind: 'column', table: 'orders', to: 'note' }, 'other')).toEqual([{ ...note, from: 'other' }]);
      expect(withRename([note], { kind: 'column', table: 'orders', to: 'note' }, '')).toEqual([]);
      // The same old name can't be of two
      expect(withRename([note], { kind: 'column', table: 'orders', to: 'total' }, 'old_note')).toEqual([{ ...note, to: 'total' }]);
      expect(withRename([note], { kind: 'column', table: 'new', to: 'id' }, 'old_note')).toHaveLength(2);
   });

   it('go the other way round when the sides are swapped', () => {
      expect(swappedRenames([{ kind: 'table', from: 'gone', to: 'new' }, { kind: 'column', table: 'new', from: 'other', to: 'id' }, note])).toEqual([
         { kind: 'table', from: 'new', to: 'gone' }, { kind: 'column', table: 'gone', from: 'id', to: 'other' }, { ...note, from: 'note', to: 'old_note' }
      ]);
   });

   it('are proposed with the ones already said', () => {
      const diff = compareSchemas(source, target, OPTIONS, [note]);
      expect(renamesOf(diff, [note])).toEqual([{ kind: 'column', table: 'orders', to: 'note', from: ['old_note'], chosen: 'old_note' }]);
      expect(renamesOf(compareSchemas(source, target, OPTIONS), [])).toEqual([{ kind: 'column', table: 'orders', to: 'note', from: ['old_note'], chosen: '' }]);
   });
});

it('names the file after the destination', () => {
   expect(scriptFileName('shop / "live"')).toBe('shop_live_migration.sql');
   expect(scriptFileName('')).toBe('migration.sql');
});
