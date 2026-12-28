/** Text of the migration scripts, pinned for each engine. What they do on a server is in the integration tests */
import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { DiffOptions, MigrationChoices, MigrationParams, SchemaSnapshot, SnapshotColumn, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { migrationItems, setSelected } from 'common/libs/schemaDiff/migrationItems';
import { describe, expect, it } from 'vitest';

import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { createRelocator } from '../../../src/main/libs/schemaDiff/relocateNames';
import { changedObjects, migrationScript, writeMigration } from '../../../src/main/libs/schemaDiff/writeMigration';

const OPTIONS: DiffOptions = { columnOrder: false, comments: true, collation: false, definer: false, tableOptions: false };
const labels = { source: 'dev', target: 'shop\nDROP TABLE t' };
const date = new Date(2026, 0, 2, 3, 4);

const column = (name: string, type: string, more: Partial<SnapshotColumn> = {}): SnapshotColumn => ({ name, type, nullable: true, ...more });
const table = (name: string, more: Partial<SnapshotTable>): SnapshotTable => ({ name, columns: [], indexes: [], foreigns: [], checks: [], ...more });
const snapshot = (client: ClientCode, name: string, tables: SnapshotTable[], objects: SnapshotObject[] = []): SchemaSnapshot => ({
   format: 1, client, version: '16', name, caseSensitive: { objects: true, columns: true }, tables, objects, notices: []
});
const foreign = (name: string, columns: string[], refTable: string) => ({ name, columns, refTable, refColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'CASCADE' });

const params = (source: SchemaSnapshot, target: SchemaSnapshot, choices: Partial<MigrationChoices> = {}): Omit<MigrationParams, 'taskId' | 'targetUid'> => {
   const items = migrationItems(compareSchemas(source, target, OPTIONS, choices.renames));
   const selected = [...setSelected(items, new Set(), items.map(({ key }) => key), true).selected];
   const fills = Object.fromEntries(items.filter(({ needsFill }) => needsFill).map(({ key }) => [key, { value: '\'?\'' }]));
   return { snapshots: { source, target }, options: OPTIONS, labels, choices: { selected, renames: [], fills, ...choices } };
};

const TYPES: Partial<Record<ClientCode, { id: string; number: string; longer: string; text: string; method?: string; body: string }>> = {
   mysql: { id: 'int', number: 'decimal(10,2)', longer: 'decimal(12,2)', text: 'varchar(20)', method: 'BTREE', body: 'BEFORE INSERT FOR EACH ROW\nBEGIN SET NEW.id = 1; END' },
   pg: { id: 'integer', number: 'numeric(10,2)', longer: 'numeric(12,2)', text: 'character varying(20)', method: 'btree', body: 'CREATE TRIGGER tr BEFORE INSERT ON dev.orders FOR EACH ROW EXECUTE FUNCTION now_is()' },
   mssql: { id: 'int', number: 'decimal(10,2)', longer: 'decimal(12,2)', text: 'varchar(20)', method: 'NONCLUSTERED', body: 'create trigger dev.tr on dev.orders after insert as begin select 1; end' },
   sqlite: { id: 'INTEGER', number: 'NUMERIC(10,2)', longer: 'NUMERIC(12,2)', text: 'TEXT', body: 'CREATE TRIGGER tr AFTER INSERT ON orders BEGIN SELECT 1; END' },
   duckdb: { id: 'INTEGER', number: 'DECIMAL(10,2)', longer: 'DECIMAL(12,2)', text: 'VARCHAR', body: 'AFTER INSERT\nFOR EACH STATEMENT INSERT INTO lines (id) VALUES (1)' },
   firebird: { id: 'INTEGER', number: 'NUMERIC(10, 2)', longer: 'NUMERIC(8, 2)', text: 'VARCHAR(20)', method: 'ASCENDING', body: 'BEFORE INSERT POSITION 0\nAS BEGIN NEW."id" = 1; END' }
};

describe.each(Object.keys(TYPES) as ClientCode[])('script for %s', client => {
   const { id, number, longer, text, method, body } = TYPES[client];
   const primary = { name: 'PRIMARY', type: 'PRIMARY' as const, isConstraint: true, isGeneratedName: true, method, parts: [{ column: 'id' }] };
   const orders = (total: string, more: SnapshotColumn[]) => table('orders', {
      columns: [column('id', id, { nullable: false }), column('total', total), ...more],
      indexes: [primary, { name: 'by_total', type: 'INDEX', method, parts: [{ column: 'total' }] }]
   });
   const view = (schema: string, sql: string) => {
      const [bare, columns] = [sql.replace(`${schema}.`, ''), /SELECT (.*) FROM/.exec(sql)[1]];
      switch (client) {
         case 'mssql': return `CREATE VIEW ${schema}.totals AS ${sql}`;
         case 'sqlite': return `CREATE VIEW totals AS ${bare}`;
         case 'firebird': return `(${columns}) AS ${bare}`;
         default: return sql;
      }
   };
   const source = snapshot(client, 'dev', [
      orders(longer, [column('phone', text), column('code', text, { nullable: false })]),
      { ...table('lines', { columns: [column('id', id, { nullable: false }), column('order_id', id)], indexes: [primary], comment: 'it\'s' }), foreigns: [foreign('to_order', ['order_id'], 'orders')] }
   ], [
      { type: 'view', name: 'totals', definition: view('dev', 'SELECT total, code FROM dev.orders') },
      { type: 'trigger', name: 'tr', table: 'orders', definition: body }
   ]);
   const target = snapshot(client, 'shop', [orders(number, [column('tel', text)]), table('old', { columns: [column('id', id)] })], [
      { type: 'view', name: 'totals', definition: view('shop', 'SELECT total FROM shop.orders') }
   ]);
   const wanted = params(source, target, { renames: [{ kind: 'column', table: 'orders', from: 'tel', to: 'phone' }] });

   it('is this one', async () => {
      const script = await migrationScript(wanted, date);
      expect(script).toMatchSnapshot();
      expect(script).not.toMatch(/^DROP TABLE t \(/m); // The end of a line in a name doesn't end the comment
   });

   it('is refused without what it needs, or with nothing in it', async () => {
      const selected = wanted.choices.selected.filter(key => !key.includes('code'));
      await expect(migrationScript({ ...wanted, choices: { ...wanted.choices, selected } }, date)).rejects.toThrow(/"totals" needs something/);
      await expect(migrationScript({ ...wanted, choices: { ...wanted.choices, selected: [] } }, date)).rejects.toThrow('nothing to change');
   });
});

it('is not written for an engine that doesn\'t have it yet', async () => {
   const [source, target] = ['a', 'b'].map(name => snapshot('sqlite', name, []));
   customizations.sqlite.schemaMigration = false;
   await expect(migrationScript(params(source, target), date)).rejects.toThrow('not available').finally(() => {
      customizations.sqlite.schemaMigration = true;
   });
});

it('needs the connection of the destination', async () => {
   const [source, target] = ['a', 'b'].map(name => snapshot('pg', name, []));
   await expect(writeMigration(undefined as DatabaseClient, { taskId: 'x', targetUid: 'y', ...params(source, target) }, { tabUid: 'z' })).rejects.toThrow('must be open');
});

describe('objects of the destination that changed after the comparison', () => {
   const columns = [column('id', 'integer')];
   const source = snapshot('pg', 'dev', [table('t', { columns: [...columns, column('new', 'text')] }), table('made', { columns }), table('named', { columns })]);
   const target = snapshot('pg', 'shop', [table('t', { columns }), table('other', { columns }), table('was', { columns })]);
   const wanted = params(source, target, { renames: [{ kind: 'table', from: 'was', to: 'named' }] });
   wanted.choices.selected = wanted.choices.selected.filter(key => !key.includes('other'));
   const now = (tables: SnapshotTable[]) => changedObjects(wanted, { ...target, tables });
   const changed = { columns: [...columns, column('late', 'text')] };

   it('are none if it is as before, or if others changed', () => {
      expect(now(target.tables)).toEqual([]);
      expect(now([target.tables[0], table('other', changed), target.tables[2]])).toEqual([]);
   });

   it('are the ones in the script: different, gone, made in the meantime or with a new name', () => {
      expect(now([table('t', changed), ...target.tables.slice(1)])).toEqual(['t']);
      expect(now(target.tables.slice(1))).toEqual(['t']);
      expect(now([...target.tables, table('made', { columns })])).toEqual(['made']);
      expect(now([...target.tables.slice(0, 2), table('was', changed)])).toEqual(['was']);
   });
});

describe('names of the schema', () => {
   const relocate = (sql: string, client: ClientCode = 'pg') => createRelocator(
      snapshot(client, 'dev', [table('orders', { columns: [column('id', 'int'), column('dev', 'int')] })]), snapshot(client, 'My shop', []), name => client === 'pg' ? `"${name}"` : `[${name}]`
   )(sql);

   it('become the ones of the destination only before an object', () => {
      expect(relocate('SELECT dev.orders.id FROM "dev".orders')).toBe('SELECT "My shop".orders.id FROM "My shop".orders');
      expect(relocate('SELECT dev.id FROM dev.orders dev')).toBe('SELECT dev.id FROM "My shop".orders dev');
      expect(relocate('SELECT \'dev.orders\' -- dev.orders')).toBe('SELECT \'dev.orders\' -- dev.orders');
      expect(relocate('SELECT x FROM other.dev, public.orders')).toBe('SELECT x FROM other.dev, public.orders');
      expect(relocate('select * from [DEV].orders', 'mssql')).toBe('select * from [My shop].orders');
   });

   it('also in the names of sequences and in the bodies of the routines', () => {
      expect(relocate('nextval(\'dev.orders_id_seq\'::regclass)')).toBe('nextval(\'"My shop".orders_id_seq\'::regclass)');
      expect(relocate('AS $f$ SELECT 1 FROM dev.orders $f$')).toBe('AS $f$ SELECT 1 FROM "My shop".orders $f$');
   });
});

it('takes less than some seconds for a thousand tables', async () => {
   const tables = (type: string) => Array.from({ length: 1000 }, (_, i) => table(`t${i}`, {
      columns: [column('id', 'integer'), ...Array.from({ length: 12 }, (_, n) => column(`c${n}`, type))],
      indexes: [{ name: `ix${i}`, type: 'INDEX', parts: [{ column: 'c1' }] }],
      foreigns: i ? [foreign(`fk${i}`, ['c2'], `t${i - 1}`)] : []
   }));
   const views = (sql: string) => Array.from({ length: 200 }, (_, i): SnapshotObject => ({ type: 'view', name: `v${i}`, definition: `SELECT c1${sql} FROM t${i}` }));
   const start = performance.now();
   const wanted = params(snapshot('pg', 'dev', tables('bigint'), views(', c2')), snapshot('pg', 'shop', tables('integer'), views('')));
   await migrationScript(wanted, date);
   expect(performance.now() - start).toBeLessThan(10_000);
});
