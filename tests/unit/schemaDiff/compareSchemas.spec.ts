import { ClientCode } from 'common/interfaces/antares';
import { DiffObject, SchemaSnapshot, SnapshotColumn, SnapshotObject, SnapshotTable } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { describe, expect, it } from 'vitest';

const column = (name: string, type = 'int', more: Partial<SnapshotColumn> = {}): SnapshotColumn => ({ name, type, nullable: true, ...more });
const table = (name: string, more: Partial<SnapshotTable> = {}): SnapshotTable => ({ name, columns: [column('id')], indexes: [], foreigns: [], checks: [], ...more });
const schema = (tables: SnapshotTable[], more: Partial<SchemaSnapshot> = {}): SchemaSnapshot => ({
   format: 1, client: 'pg', version: '16', name: 'src', caseSensitive: { objects: true, columns: true }, tables, objects: [], notices: [], ...more
});
const target = (tables: SnapshotTable[], more: Partial<SchemaSnapshot> = {}) => schema(tables, { name: 'dst', ...more });

const only = (objects: DiffObject[]) => {
   expect(objects).toHaveLength(1);
   return objects[0];
};
/** The changes of the only table */
const changes = (source: Partial<SnapshotTable>, destination: Partial<SnapshotTable>, more: Partial<SchemaSnapshot> = {}, options = {}) =>
   only(compareSchemas(schema([table('t', source)], more), target([table('t', destination)], more), options).objects).changes;

describe('compareSchemas', () => {
   it('tells what is only in the source, only in the destination, and the same', () => {
      const { objects } = compareSchemas(schema([table('a'), table('b')]), target([table('b'), table('c')]));
      expect(objects.map(({ name, status, risk, reasons }) => [name, status, risk, reasons])).toEqual([
         ['a', 'create', 'safe', []],
         ['b', 'equal', 'safe', []],
         ['c', 'drop', 'losesData', ['dropTable']]
      ]);
   });

   it('refuses two engines that are not compatible, and compares MySQL with MariaDB', () => {
      expect(() => compareSchemas(schema([]), target([], { client: 'mysql' }))).toThrow('can\'t be compared');
      expect(compareSchemas(schema([], { client: 'maria' }), target([], { client: 'mysql' })).objects).toEqual([]);
   });

   it('doesn\'t change the snapshots, that are plain data', () => {
      const source = schema([table('t', { columns: [column('a', 'longtext')], checks: [{ name: 'a', clause: 'json_valid(`a`)' }] })], { client: 'maria' });
      const copy = JSON.parse(JSON.stringify(source));
      const diff = compareSchemas(source, copy);
      expect(source).toEqual(copy);
      expect(JSON.parse(JSON.stringify(diff))).toEqual(diff);
   });

   describe('names', () => {
      it('that differ only for the case are the same where the destination says so', () => {
         const insensitive = { caseSensitive: { objects: false, columns: false } };
         expect(only(compareSchemas(schema([table('Users')]), target([table('users')], insensitive)).objects)).toMatchObject({ name: 'Users', targetName: 'users', status: 'equal' });
         expect(compareSchemas(schema([table('Users')], insensitive), target([table('users')])).objects.map(({ status }) => status)).toEqual(['create', 'drop']);
      });

      it('take the one written in the same way first', () => {
         const insensitive = { caseSensitive: { objects: false, columns: false } };
         const { objects } = compareSchemas(schema([table('a'), table('A')]), target([table('A'), table('a')], insensitive));
         expect(objects.map(({ name, targetName, status }) => [name, targetName, status])).toEqual([['a', undefined, 'equal'], ['A', undefined, 'equal']]);
      });
   });

   describe('columns', () => {
      it('added, removed and changed, each with its risk', () => {
         const list = changes(
            { columns: [column('id'), column('added'), column('required', 'int', { nullable: false }), column('filled', 'int', { nullable: false, default: '0' }), column('name', 'varchar(50)', { nullable: false })] },
            { columns: [column('id'), column('old'), column('name', 'varchar(100)')] }
         );
         expect(list.map(({ kind, name, status, risk, reasons }) => [kind, name, status, risk, reasons])).toEqual([
            ['column', 'added', 'create', 'safe', []],
            ['column', 'required', 'create', 'mayFail', ['missingValues']],
            ['column', 'filled', 'create', 'safe', []],
            ['column', 'name', 'change', 'mayFail', ['shorterType', 'nulls']],
            ['column', 'old', 'drop', 'losesData', ['dropColumn']]
         ]);
         expect(list[3].properties).toEqual([
            { name: 'type', source: 'varchar(50)', target: 'varchar(100)' },
            { name: 'nullable', source: 'false', target: 'true' }
         ]);
      });

      it('never guesses a change of name', () => {
         expect(changes({ columns: [column('a')] }, { columns: [column('b')] }).map(({ name, status }) => [name, status])).toEqual([['a', 'create'], ['b', 'drop']]);
      });

      it('calculated from the others lose nothing when removed, the ones that become so do', () => {
         const generated = { generated: { expression: '(a + 1)', stored: true } };
         expect(changes({ columns: [] }, { columns: [column('c', 'int', generated)] })[0].risk).toBe('safe');
         expect(changes({ columns: [column('c', 'int', generated)] }, { columns: [column('c')] })[0]).toMatchObject({ risk: 'losesData', reasons: ['replacedValues'] });
         expect(changes({ columns: [column('c', 'int', generated)] }, { columns: [column('c', 'int', { generated: { expression: 'a+1', stored: true } })] })).toEqual([]);
      });

      it('the default of a numbered column is not a difference, how it is numbered is', () => {
         const serial = (sequence: string) => column('id', 'integer', { nullable: false, default: `nextval('${sequence}'::regclass)`, autoIncrement: 'serial' });
         expect(changes({ columns: [serial('src.a')] }, { columns: [serial('dst.b')] })).toEqual([]);
         expect(changes({ columns: [serial('src.a')] }, { columns: [column('id', 'integer', { nullable: false, autoIncrement: 'BY DEFAULT' })] })[0].properties)
            .toEqual([{ name: 'autoIncrement', source: 'serial', target: 'BY DEFAULT' }]);
      });
   });

   describe('options', () => {
      const source = schema([table('t', { columns: [column('a', 'text', { comment: 'x', collation: 'C' }), column('b')], comment: 'y', options: { engine: 'InnoDB' } })], {
         objects: [{ type: 'view', name: 'v', definition: 'SELECT 1', definer: 'root@%' }]
      });
      const destination = target([table('t', { columns: [column('b'), column('a', 'text')], options: { engine: 'MyISAM' } })], {
         objects: [{ type: 'view', name: 'v', definition: 'SELECT 1', definer: 'app@%' }]
      });

      it('hide their differences, and tell how many they are', () => {
         const { objects, ignored } = compareSchemas(source, destination);
         expect(objects.map(({ status }) => status)).toEqual(['equal', 'equal']);
         expect(ignored).toEqual({ columnOrder: 1, comments: 2, collation: 1, definer: 1, tableOptions: 1 });
      });

      it('show them', () => {
         const { objects, ignored } = compareSchemas(source, destination, { columnOrder: true, comments: true, collation: true, definer: true, tableOptions: true });
         expect(ignored).toEqual({ columnOrder: 0, comments: 0, collation: 0, definer: 0, tableOptions: 0 });
         expect(objects[0].changes.map(({ kind, properties }) => [kind, properties.map(({ name }) => name)])).toEqual([
            ['column', ['collation', 'comment']],
            ['table', ['comment', 'engine', 'columnOrder']]
         ]);
         expect(objects[1].properties).toEqual([{ name: 'definer', source: 'root@%', target: 'app@%' }]);
      });

      it('a new column among the others is not another order', () => {
         expect(compareSchemas(schema([table('t', { columns: [column('a'), column('n'), column('b')] })]), target([table('t', { columns: [column('a'), column('b')] })])).ignored.columnOrder).toBe(0);
      });
   });

   describe('indexes and constraints', () => {
      const index = (name: string, columns: string[], more = {}) => ({ name, type: 'INDEX' as const, parts: columns.map(name => ({ column: name })), ...more });
      const foreign = (name: string, more = {}) => ({ name, columns: ['a'], refTable: 'p', refColumns: ['id'], onUpdate: 'NO ACTION', onDelete: 'NO ACTION', ...more });

      it('are the same with the same name, or with the same definition', () => {
         expect(changes({ indexes: [index('i', ['a'])] }, { indexes: [index('i', ['a', 'b'])] })[0]).toMatchObject({ kind: 'index', status: 'change', properties: [{ name: 'columns', source: 'a', target: 'a, b' }] });
         expect(changes({ indexes: [index('i', ['a'])] }, { indexes: [index('j', ['a'])] })[0]).toMatchObject({ status: 'change', name: 'i', targetName: 'j', properties: [{ name: 'name', source: 'i', target: 'j' }] });
         expect(changes({ indexes: [index('i', ['a'])] }, { indexes: [index('j', ['b'])] }).map(({ status }) => status)).toEqual(['create', 'drop']);
      });

      it('with names chosen by the server on both sides are compared only by definition', () => {
         const mssql = { client: 'mssql' as ClientCode };
         const key = (name: string, columns = ['a']) => ({ indexes: [index(name, columns, { type: 'PRIMARY', isGeneratedName: true })] });
         expect(changes(key('PK__t__1'), key('PK__t__2'), mssql)).toEqual([]);
         expect(changes(key('PK__t__1', ['a', 'b']), key('PK__t__2'), mssql)).toMatchObject([{ status: 'change', properties: [{ name: 'columns' }] }]);
         // INTEG_1 of a database is not the one of the other
         const checks = (first: string, second: string) => ({ checks: [{ name: 'INTEG_1', clause: first }, { name: 'INTEG_2', clause: second }] });
         expect(changes(checks('CHECK (A > 0)', 'CHECK (B > 0)'), checks('CHECK (B > 0)', 'CHECK (A > 0)'), { client: 'firebird' })).toEqual([]);
      });

      it('unique ones, foreign keys and checks can be refused by the rows, removing them can\'t fail', () => {
         const all = { indexes: [index('u', ['a'], { type: 'UNIQUE' }), index('i', ['a', 'b'])], foreigns: [foreign('f')], checks: [{ name: 'c', clause: 'a > 0' }] };
         expect(changes(all, {}).map(({ kind, name, risk, reasons }) => [kind, name, risk, reasons])).toEqual([
            ['index', 'u', 'mayFail', ['duplicates']],
            ['index', 'i', 'safe', []],
            ['foreign', 'f', 'mayFail', ['orphans']],
            ['check', 'c', 'mayFail', ['invalidRows']]
         ]);
         expect(changes({}, all).every(({ status, risk }) => status === 'drop' && risk === 'safe')).toBe(true);
      });

      it('the schema of a foreign key counts only if it is another one', () => {
         expect(changes({ foreigns: [foreign('f', { refSchema: 'src' })] }, { foreigns: [foreign('f')] })).toEqual([]);
         expect(changes({ foreigns: [foreign('f', { refSchema: 'other' })] }, { foreigns: [foreign('f')] })[0].properties).toEqual([{ name: 'references', source: 'other.p (id)', target: 'p (id)' }]);
         // Of the source, seen from the destination: a mistake to show
         expect(changes({ foreigns: [foreign('f')] }, { foreigns: [foreign('f', { refSchema: 'src' })] })).toHaveLength(1);
      });

      it('an index made by MySQL for a foreign key is not told apart', () => {
         const mysql = { client: 'mysql' as ClientCode };
         expect(changes({ foreigns: [foreign('f')], indexes: [index('f', ['a'])] }, {}, mysql).map(({ kind }) => kind)).toEqual(['foreign']);
         expect(changes({ foreigns: [foreign('f')], indexes: [index('f', ['a'])] }, { foreigns: [foreign('f')], indexes: [index('mine', ['a', 'b'])] }, mysql)).toMatchObject([{ kind: 'index', status: 'drop', name: 'mine' }]);
         expect(changes({ foreigns: [foreign('f', { onDelete: 'RESTRICT' })] }, { foreigns: [foreign('f')] }, mysql)).toEqual([]);
         expect(changes({ foreigns: [foreign('f', { onDelete: 'RESTRICT' })] }, { foreigns: [foreign('f')] })).toHaveLength(1);
      });

      it('JSON of MariaDB is a text with a check', () => {
         const maria = { client: 'maria' as ClientCode };
         const json = { columns: [column('d', 'longtext', { collation: 'utf8mb4_bin' })], checks: [{ name: 'd', clause: 'json_valid(`d`)' }] };
         const { objects, ignored } = compareSchemas(schema([table('t', json)], maria), target([table('t', { columns: [column('d', 'json')] })], { client: 'mysql' }));
         expect(objects[0].status).toBe('equal');
         expect(ignored.collation).toBe(0);
         expect(changes(json, { columns: [column('d', 'longtext')] }, maria)).toMatchObject([{ kind: 'column', properties: [{ name: 'type', source: 'json', target: 'longtext' }] }]);
      });
   });

   describe('other objects', () => {
      const view = (definition: string, more: Partial<SnapshotObject> = {}): SnapshotObject => ({ type: 'view', name: 'v', definition, ...more });
      const objects = (a: SnapshotObject[], b: SnapshotObject[]) => compareSchemas(schema([], { objects: a }), target([], { objects: b })).objects;

      it('are compared without the name of their schema', () => {
         expect(only(objects([view('SELECT * FROM src.t')], [view('SELECT *\nFROM dst.t')])).status).toBe('equal');
         expect(only(objects([view('SELECT * FROM src.t')], [view('SELECT * FROM src.t')]))).toMatchObject({
            status: 'change', risk: 'safe', properties: [{ name: 'definition', source: 'SELECT * FROM src.t', target: 'SELECT * FROM src.t' }]
         });
      });

      it('functions of the same name are told apart by their arguments', () => {
         const f = (signature: string, definition = 'x'): SnapshotObject => ({ type: 'function', name: 'f', signature, definition });
         expect(objects([f('a integer'), f('m src.mood')], [f('m dst.mood'), f('a text')]).map(({ signature, status }) => [signature, status])).toEqual([
            ['a integer', 'create'], ['m src.mood', 'equal'], ['a text', 'drop']
         ]);
      });

      it('triggers of the same name on two tables are two', () => {
         const trigger = (name: string): SnapshotObject => ({ type: 'trigger', name: 'tr', table: name, definition: `ON ${name}` });
         expect(objects([trigger('a'), trigger('b')], [trigger('b')]).map(({ table, status }) => [table, status])).toEqual([['a', 'create'], ['b', 'equal']]);
      });

      it('a view and a table of the same name are two objects', () => {
         const diff = compareSchemas(schema([], { objects: [view('SELECT 1')] }), target([table('v')]));
         expect(diff.objects.map(({ type, status }) => [type, status])).toEqual([['table', 'drop'], ['view', 'create']]);
      });

      it('what they have besides the definition counts', () => {
         expect(only(objects([view('x', { properties: { state: 'disabled' } })], [view('x')])).properties).toEqual([{ name: 'state', source: 'disabled', target: null }]);
      });

      it('the security of a table changes without creating it again', () => {
         const risk = (source: Record<string, string>) => changes({ properties: source }, {}, { client: 'firebird' })[0].risk;
         expect([{ security: 'DEFINER' }, { temporary: 'DELETE ROWS' }].map(risk)).toEqual(['safe', 'mayFail']);
      });

      it('types used by the tables can\'t always be changed or removed', () => {
         const type = (definition: string): SnapshotObject => ({ type: 'type', name: 'mood', definition });
         expect(only(objects([type('ENUM (\'a\')')], [type('ENUM (\'a\', \'b\')')]))).toMatchObject({ status: 'change', risk: 'mayFail', reasons: ['inUse'] });
         expect(only(objects([], [type('ENUM (\'a\')')]))).toMatchObject({ status: 'drop', risk: 'mayFail', reasons: ['inUse'] });
      });
   });

   it('never creates or drops what one of the two sides can\'t read', () => {
      const objects: SnapshotObject[] = [{ type: 'procedure', name: 'P', definition: 'AS SELECT 1' }, { type: 'view', name: 'v', definition: 'SELECT 1' }];
      const notices = [{ code: 'unreadable' as const, names: ['P'] }];
      const described = (...args: Parameters<typeof compareSchemas>) => compareSchemas(...args).objects.map(({ name, status }) => [name, status]);
      expect(described(schema([], { notices }), target([], { objects }))).toEqual([['v', 'drop']]);
      expect(described(schema([], { objects }), target([], { notices }))).toEqual([['v', 'create']]);
      // The one that can't be read has the same name, but is of another type
      expect(described(schema([], { objects, notices }), target([], { objects, notices }))).toEqual([['P', 'equal'], ['v', 'equal']]);
   });

   it('carries what each side can\'t compare', () => {
      const notices = [{ code: 'partitions' as const, names: ['t'] }];
      expect(compareSchemas(schema([], { notices }), target([]))).toMatchObject({ source: { schema: 'src', notices }, target: { schema: 'dst', notices: [] } });
   });
});
