import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { DiffObject, DiffOptions, DiffRisk, DiffRiskReason, DiffStatus, SchemaDiff, SchemaSnapshot, SnapshotNoticeCode, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { describe, expect, it } from 'vitest';

import { enUS } from '../../../src/renderer/i18n/en-US';
import { itIT } from '../../../src/renderer/i18n/it-IT';
import {
   changeSide, comparableConnections, comparedNotices, comparisonRows, countStatuses, diffWithoutNames, itemText, nextRow, objectLabel, objectTypeKey, proposedComparedSchema, SchemaComparison, tableSections
} from '../../../src/renderer/libs/schemaComparison';

const connection = (uid: string, client: ConnectionParams['client']) => ({ uid, client });

describe('connections to compare', () => {
   const all = [connection('Z', 'mysql'), connection('B', 'maria'), connection('A', 'pg'), connection('L', 'sqlite')];

   it('are all of them for the source, by name', () => {
      expect(comparableConnections(all, uid => uid).map(({ value }) => value)).toEqual(['A', 'B', 'L', 'Z']);
   });

   it('are the ones of the same engine for the destination, the others last with the reason', () => {
      expect(comparableConnections(all, uid => uid, all[0]).map(({ value, obstacle }) => [value, obstacle])).toEqual([
         ['B', undefined], ['Z', undefined], ['A', 'otherEngine'], ['L', 'otherEngine']
      ]);
   });

   it('can\'t be the source itself if it has only one schema', () => {
      expect(comparableConnections(all, uid => uid, all[3])[0]).toMatchObject({ value: 'A', obstacle: 'otherEngine' });
      expect(comparableConnections(all, uid => uid, all[3]).find(({ value }) => value === 'L').obstacle).toBe('isSource');
   });
});

describe('schema proposed', () => {
   it('is the one with the same name in another connection', () => {
      expect(proposedComparedSchema(['a', 'shop'], 'B', { uid: 'A', schema: 'shop' })).toBe('shop');
   });
   it('is never the one of the other side', () => {
      expect(proposedComparedSchema(['shop', 'x', 'y'], 'A', { uid: 'A', schema: 'shop' })).toBe('');
      expect(proposedComparedSchema(['shop', 'x'], 'A', { uid: 'A', schema: 'shop' })).toBe('x');
   });
   it('is the only one there is', () => {
      expect(proposedComparedSchema(['main'], 'B', { uid: 'A', schema: 'other' })).toBe('main');
      expect(proposedComparedSchema(['a', 'b'], 'B', { uid: 'A', schema: 'other' })).toBe('');
   });
});

describe('change of a side', () => {
   const clientOf = (uid: string) => ({ A: 'mysql', B: 'maria', P: 'pg' } as Record<string, ConnectionParams['client']>)[uid];
   const comparison: SchemaComparison = { source: { uid: 'A', schema: 'x' }, target: { uid: 'B', schema: 'y' } };

   it('leaves the other one as it is', () => {
      expect(changeSide(comparison, 'source', { uid: 'B', schema: 'z' }, clientOf)).toEqual({ source: { uid: 'B', schema: 'z' }, target: { uid: 'B', schema: 'y' } });
   });
   it('asks again for a connection of another engine, or for the same schema', () => {
      expect(changeSide(comparison, 'source', { uid: 'P', schema: '' }, clientOf).target).toEqual({ uid: '', schema: '' });
      expect(changeSide(comparison, 'source', { uid: 'B', schema: 'y' }, clientOf).target).toEqual({ uid: 'B', schema: '' });
   });
});

const table = (name: string, more: Partial<SnapshotTable> = {}): SnapshotTable => ({
   name, columns: [{ name: 'id', type: 'int', nullable: false }], indexes: [], foreigns: [], checks: [], ...more
});
const schema = (name: string, tables: SnapshotTable[], objects: SchemaSnapshot['objects'] = []): SchemaSnapshot => ({
   format: 1, client: 'pg', version: '16', name, caseSensitive: { objects: true, columns: true }, tables, objects, notices: []
});
const { objects } = compareSchemas(
   schema('src', [table('b_new'), table('same'), table('changed', { columns: [{ name: 'id', type: 'bigint', nullable: false }] })], [
      { type: 'view', name: 'a_view', definition: 'SELECT 1' }, { type: 'function', name: 'f', signature: 'a integer', definition: 'x' }
   ]),
   schema('dst', [table('same'), table('changed'), table('a_old')])
);
const find = (name: string) => objects.find(object => object.name === name);
const labels = (rows: ReturnType<typeof comparisonRows>) => rows.map(row => row.kind === 'object' ? row.object.name : row.kind === 'group' ? `${row.type} ${row.count}` : row.kind);

describe('list', () => {
   it('has the summary, then the objects by name under their type', () => {
      expect(labels(comparisonRows(objects, { statuses: ['create', 'change', 'drop'], search: '' }))).toEqual([
         'summary', 'table 3', 'a_old', 'b_new', 'changed', 'function 1', 'f', 'view 1', 'a_view'
      ]);
      expect(countStatuses(objects)).toEqual({ create: 3, change: 1, drop: 1, equal: 1 });
   });

   it('is filtered by status and by name', () => {
      expect(labels(comparisonRows(objects, { statuses: ['equal'], search: '' }))).toEqual(['summary', 'table 1', 'same']);
      expect(labels(comparisonRows(objects, { statuses: ['create', 'drop'], search: ' A_ ' }))).toEqual(['summary', 'table 1', 'a_old', 'view 1', 'a_view']);
   });

   it('is walked with the keyboard, over the titles', () => {
      const rows = comparisonRows(objects, { statuses: ['create'], search: '' });
      const press = (from: string, key: string) => labels([nextRow(rows, from, key)])[0];
      expect(press('summary', 'ArrowDown')).toBe('b_new');
      expect(press(rows[2].key, 'ArrowDown')).toBe('f');
      expect(press(rows[2].key, 'ArrowUp')).toBe('summary');
      expect(press('summary', 'End')).toBe('a_view');
      expect(press(rows[6].key, 'ArrowDown')).toBe('a_view');
      // The selected one was filtered out
      expect(press('gone', 'ArrowDown')).toBe('summary');
      expect(nextRow(rows, 'summary', 'a')).toBeUndefined();
   });

   it('tells functions with the same name apart', () => {
      expect(objectLabel(find('f'))).toBe('f(a integer)');
      expect(objectLabel({ name: 'g', signature: '' })).toBe('g()');
      expect(objectLabel(find('a_view'))).toBe('a_view');
   });
});

describe('detail', () => {
   const sections = (object: DiffObject) => tableSections(object).map(({ kind, changes }) => [kind, changes.map(({ name, source, target }) => [name, !!source, !!target])]);

   it('has all a table that is only on one side', () => {
      expect(sections(find('b_new'))).toEqual([['column', [['id', true, false]]]]);
      expect(sections(find('a_old'))).toEqual([['column', [['id', false, true]]]]);
      expect(sections(find('changed'))).toEqual([['column', [['id', true, true]]]]);
      expect(sections(find('same'))).toEqual([]);
   });

   it('says what each thing is in one line', () => {
      expect(itemText('column', { name: 'a', type: 'varchar(5)', nullable: false, default: '\'x\'' })).toBe('varchar(5) NOT NULL DEFAULT \'x\'');
      expect(itemText('column', { name: 'a', type: 'int', nullable: false, autoIncrement: 'serial', default: 'nextval(…)' })).toBe('int NOT NULL serial');
      expect(itemText('column', { name: 'a', type: 'int', nullable: true, generated: { expression: 'b + 1', stored: true } })).toBe('int AS (b + 1) STORED');
      expect(itemText('index', { name: 'i', type: 'INDEX', method: 'gin', parts: [{ column: 'a', prefix: 3, modifiers: 'DESC' }, { expression: 'lower(b)' }], include: ['c'], where: 'a > 1' }))
         .toBe('INDEX gin (a(3) DESC, (lower(b))) INCLUDE (c) WHERE a > 1');
      expect(itemText('foreign', { name: 'f', columns: ['a', 'b'], refTable: 'p', refColumns: ['x', 'y'], onUpdate: 'CASCADE', onDelete: 'NO ACTION' }))
         .toBe('(a, b) → p (x, y) ON UPDATE CASCADE ON DELETE NO ACTION');
      expect(itemText('check', { name: 'c', clause: 'a > 0' })).toBe('a > 0');
   });
});

describe('texts of a comparison', () => {
   const text = (messages: unknown, key: string) => key.split('.').reduce<any>((found, part) => found?.[part], messages); // eslint-disable-line @typescript-eslint/no-explicit-any
   // Records, not lists: a new code without its text here doesn't compile
   const codes: { statuses: Record<DiffStatus, 0>; risks: Record<Exclude<DiffRisk, 'safe'>, 0>; reasons: Record<DiffRiskReason, 0>; ignored: Record<keyof DiffOptions, 0>; notices: Record<SnapshotNoticeCode, 0> } = {
      statuses: { create: 0, change: 0, drop: 0, equal: 0 },
      risks: { mayFail: 0, losesData: 0 },
      reasons: { nulls: 0, missingValues: 0, duplicates: 0, orphans: 0, invalidRows: 0, shorterType: 0, encoding: 0, inUse: 0, tableRebuilt: 0, dropTable: 0, dropColumn: 0, lossyConversion: 0, replacedValues: 0 },
      ignored: { columnOrder: 0, comments: 0, collation: 0, definer: 0, tableOptions: 0 },
      notices: { partitions: 0, inheritance: 0, extensions: 0, foreignTables: 0, virtualTables: 0, rules: 0, policies: 0, functions: 0, packages: 0, tableTypes: 0, unreadable: 0, external: 0 }
   };
   const types: Record<DiffObject['type'], 0> = { table: 0, type: 0, domain: 0, sequence: 0, exception: 0, function: 0, procedure: 0, aggregate: 0, view: 0, materializedView: 0, trigger: 0, scheduler: 0, synonym: 0 };

   it.each([['en-US', enUS], ['it-IT', itIT]])('are all in %s', (_, messages) => {
      const keys = [
         ...Object.entries(codes).flatMap(([group, names]) => Object.keys(names).map(name => `database.comparison.${group}.${name}`)),
         ...Object.keys(types).map(type => objectTypeKey(type as DiffObject['type']))
      ];
      expect(keys.filter(key => !text(messages, key))).toEqual([]);
   });

   it('calls the functions as the engine does', () => {
      expect(objectTypeKey('function', customizations.duckdb)).toBe('database.macro');
      expect(objectTypeKey('function', customizations.pg)).toBe('database.function');
   });
});

describe('what is shown of an object', () => {
   it('tells the table of a trigger: many can have the same name', () => {
      expect(objectLabel({ name: 'last_updated', table: 'staff' })).toBe('last_updated (staff)');
      const trigger = (table: string) => ({ type: 'trigger', name: 'last_updated', table, status: 'create' }) as DiffObject;
      const rows = comparisonRows([trigger('staff'), trigger('city')], { statuses: ['create'], search: 'STAFF' });
      expect(rows.filter(({ kind }) => kind === 'object')).toHaveLength(1);
   });

   it('tells once what is not compared on both sides', () => {
      const diff = {
         source: { notices: [{ code: 'partitions', names: ['payment'] }, { code: 'rules', names: ['a'] }] },
         target: { notices: [{ code: 'partitions', names: ['payment'] }, { code: 'rules', names: ['b'] }] }
      } as unknown as SchemaDiff;
      expect(comparedNotices(diff)).toEqual([
         { code: 'partitions', names: ['payment'] }, { code: 'rules', names: ['a'], side: 'source' }, { code: 'rules', names: ['b'], side: 'target' }
      ]);
   });
});

describe('changes between two definitions', () => {
   const changed = (a: string, b: string, names: [string, string]) => diffWithoutNames(a, b, names).map(({ fromA, toA, fromB, toB }) => [a.slice(fromA, toA), b.slice(fromB, toB)]);

   it('don\'t have the name of the schema, the same object has it on both sides', () => {
      expect(changed('SELECT * FROM new_shop.film', 'SELECT * FROM old.film', ['new_shop', 'old'])).toEqual([]);
      expect(changed('SELECT 1 FROM "New"."film"', 'SELECT 1 FROM old.film', ['New', 'old'])).toEqual([['"', ''], ['"', '']]);
      expect(changed('SELECT a FROM `x`.`t` WHERE a = 1', 'SELECT a FROM `yyyy`.`t` WHERE a = 25', ['x', 'yyyy'])).toEqual([['1', '25']]);
      expect(changed('EXEC [x].[p]', 'EXEC [y].[p]', ['x', 'y'])).toEqual([]);
   });

   it('have it where it\'s something else', () => {
      expect(changed('SELECT shop', 'SELECT old', ['shop', 'old'])).not.toEqual([]);
      expect(changed('SELECT eshop.a', 'SELECT old.a', ['shop', 'old'])).not.toEqual([]);
      expect(changed('SELECT a.b', 'SELECT a.c', ['', ''])).toEqual([['b', 'c']]);
   });
});
