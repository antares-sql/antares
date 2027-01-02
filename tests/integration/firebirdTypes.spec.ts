/**
 * Firebird 3/4 types (BOOLEAN, INT128, DECFLOAT, TIME/TIMESTAMP WITH TIME ZONE): read back by
 * introspection (they used to be UNKNOWN), created by the designer DDL and offered on Firebird 4+.
 * On Firebird 3 (legacy test profile) only the types offered are checked.
 */
import { resolveCustomizations } from 'common/customizations/resolve';
import { buildProcedureCall, buildRoutineArguments } from 'common/libs/routineCalls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const TABLE = 'it_fb_types';

for (const engine of getTestEngines().filter(e => e.name === 'firebird')) {
   describe.sequential('firebird types', () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;

      const field = (name: string, type: string, props: Record<string, unknown> = {}) => ({
         schema,
         table: TABLE,
         name,
         orgName: name,
         type,
         nullable: true,
         unsigned: false,
         zerofill: false,
         default: null as string,
         numScale: null as number,
         ...props
      });

      const columnTypes = async () => {
         const columns: { name: string; type: string; numPrecision: number; numScale: number }[] = await client.getTableColumns({ schema, table: TABLE });
         return Object.fromEntries(columns.map(c => [c.name, c.type]));
      };

      let firebird4: boolean;

      beforeAll(async () => {
         client = await engine.connect();
         await client.loadServerVersion();
         firebird4 = client.isServerVersionInRange({ minVersion: '4.0' });
         await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE "${TABLE}"`).catch((): null => null);
            await client.destroy();
         }
      });

      // The parameters were saved with other types: DECIMAL(10,2) as BIGINT, VARCHAR(20) with its length in bytes
      it('keeps the types of the parameters of a procedure when saving it back', async () => {
         const precision = firebird4 ? 30 : 18;
         const clean = async () => {
            for (const sql of ['DROP PROCEDURE "it_fb_params"', `DROP TABLE "${TABLE}"`, 'DROP DOMAIN "it_fb_Domain"'])
               await client.raw(sql).catch((): null => null);
         };
         const catalog = async () => (await client.raw(`
            SELECT TRIM(p.RDB$PARAMETER_NAME) AS NAME, p.RDB$PARAMETER_TYPE AS KIND, p.RDB$NULL_FLAG AS NOT_NULL, p.RDB$PARAMETER_MECHANISM AS MECHANISM,
               TRIM(p.RDB$RELATION_NAME) AS RELATION, TRIM(p.RDB$FIELD_NAME) AS FIELD, IIF(p.RDB$FIELD_SOURCE STARTING WITH 'RDB$', NULL, TRIM(p.RDB$FIELD_SOURCE)) AS DOMAIN_NAME,
               COALESCE(p.RDB$COLLATION_ID, f.RDB$COLLATION_ID) AS COLLATION_ID, f.RDB$CHARACTER_SET_ID AS CHARSET, f.RDB$FIELD_TYPE AS TYPE, f.RDB$FIELD_SUB_TYPE AS SUB_TYPE,
               f.RDB$FIELD_LENGTH AS LEN, f.RDB$FIELD_PRECISION AS PREC, f.RDB$FIELD_SCALE AS SCALE
            FROM RDB$PROCEDURE_PARAMETERS p JOIN RDB$FIELDS f ON f.RDB$FIELD_NAME = p.RDB$FIELD_SOURCE
            WHERE p.RDB$PROCEDURE_NAME = 'it_fb_params' ORDER BY p.RDB$PARAMETER_TYPE, p.RDB$PARAMETER_NUMBER`)).rows;
         const save = async (change = (params: Record<string, unknown>[]) => params) => {
            const info = await client.getRoutineInformations({ schema, routine: 'it_fb_params' });
            await client.alterRoutine({ routine: { ...info, schema, parameters: change(info.parameters), oldName: 'it_fb_params' } });
         };

         await clean();
         try {
            await client.raw('CREATE DOMAIN "it_fb_Domain" AS VARCHAR(15) CHECK (VALUE <> \'x\')');
            await client.raw(`CREATE TABLE "${TABLE}" (ID INTEGER, "Code" NUMERIC(6,3))`);
            await client.raw(`CREATE PROCEDURE "it_fb_params" (
               AMOUNT DECIMAL(10,2), SMALL NUMERIC(4,1), BIG NUMERIC(${precision},5), N INTEGER NOT NULL, T TIME,
               NAME VARCHAR(20), LATIN VARCHAR(20) CHARACTER SET WIN1252 NOT NULL COLLATE WIN_PTBR, FIXED CHAR(3), BYTES VARCHAR(8) CHARACTER SET OCTETS,
               TXT BLOB SUB_TYPE TEXT, BIN BLOB, D "it_fb_Domain", TD TYPE OF "it_fb_Domain", C TYPE OF COLUMN "${TABLE}"."Code"
            ) RETURNS (TOTAL DECIMAL(12,4), LABEL VARCHAR(40)) AS BEGIN TOTAL = AMOUNT; LABEL = NAME; SUSPEND; END`, { split: false });

            const { parameters } = await client.getRoutineInformations({ schema, routine: 'it_fb_params' });
            expect(Object.fromEntries(parameters.map((p: { name: string; type: string; length: unknown }) => [p.name, [p.type, p.length]]))).toEqual({
               AMOUNT: ['DECIMAL', '10,2'],
               SMALL: ['NUMERIC', '4,1'],
               BIG: ['NUMERIC', `${precision},5`],
               N: ['INTEGER', null],
               T: ['TIME', null],
               NAME: ['VARCHAR', 20],
               LATIN: ['VARCHAR', 20],
               FIXED: ['CHAR', 3],
               BYTES: ['VARBINARY', 8],
               TXT: ['BLOB-TEXT', null],
               BIN: ['BLOB', null],
               D: ['VARCHAR', 15],
               TD: ['VARCHAR', 15],
               C: ['NUMERIC', '6,3'],
               TOTAL: ['DECIMAL', '12,4'],
               LABEL: ['VARCHAR', 40]
            });

            const before = await catalog();
            await save();
            expect(await catalog()).toEqual(before);

            // Only the edited parameter changes. The length of the window is a text
            await save(params => params.map(param => param.name === 'NAME' ? { ...param, length: '30' } : param.name === 'N' ? { ...param, type: 'BLOB-TEXT' } : param));
            const after = await catalog();
            const isEdited = ({ NAME }: { NAME: string }) => ['NAME', 'N'].includes(NAME);
            expect(after.filter((row: { NAME: string }) => !isEdited(row))).toEqual(before.filter((row: { NAME: string }) => !isEdited(row)));
            expect(after.find((row: { NAME: string }) => row.NAME === 'NAME').LEN).toBe(before.find((row: { NAME: string }) => row.NAME === 'NAME').LEN * 1.5);
            expect(after.find((row: { NAME: string }) => row.NAME === 'N')).toMatchObject({ TYPE: 261, SUB_TYPE: 1, NOT_NULL: 1 });
         }
         finally {
            await clean();
         }
      });

      // #1127: as in PostgreSQL, the default values were not read and saving the procedure removed them
      it('keeps the default values of the parameters of a procedure when saving it back', async () => {
         const drop = () => client.raw('DROP PROCEDURE "it_fb_defaults"').catch((): null => null);
         const call = async (args: string[]) => (await client.raw(`SELECT * FROM "it_fb_defaults"${args.length ? `(${args.join(',')})` : ''}`)).rows;
         const read = () => client.getRoutineInformations({ schema, routine: 'it_fb_defaults' });
         const expected = [undefined, '1.5', '\'x, \'\'=y\'\' z\'', 'CURRENT_TIMESTAMP', '\'è\'', 'NULL', undefined];
         const defaultsOf = (info: { parameters: { default?: string }[] }) => info.parameters.map(param => param.default);

         await drop();
         try {
            await client.raw(`CREATE PROCEDURE "it_fb_defaults" (A INTEGER, D DECIMAL(10,2) = 1.5, B VARCHAR(20) DEFAULT 'x, ''=y'' z', C TIMESTAMP default CURRENT_TIMESTAMP,
               L VARCHAR(9) CHARACTER SET WIN1252 NOT NULL COLLATE WIN_PTBR = 'è', N INTEGER = NULL) RETURNS (R VARCHAR(80)) AS BEGIN R = A || D || B || L; SUSPEND; END`, { split: false });
            const info = await read();
            expect(defaultsOf(info)).toEqual(expected);

            await client.alterRoutine({ routine: { ...info, schema, oldName: 'it_fb_defaults' } });
            expect(defaultsOf(await read())).toEqual(expected);
            expect(await call(['1'])).toMatchObject([{ R: '11.50x, \'=y\' zè' }]);

            // All with a default: called without arguments. A left out one before a given one is written with its value
            const parameters = info.parameters.map((param: { name: string }) => param.name === 'A' ? { ...param, default: '7' } : param);
            await client.alterRoutine({ routine: { ...info, parameters, schema, oldName: 'it_fb_defaults' } });
            const inputs = parameters.filter((param: { context: string }) => param.context === 'IN');
            await client.raw(buildProcedureCall('firebird', 'it_fb_defaults', buildRoutineArguments('firebird', inputs, [])));
            expect(await call(buildRoutineArguments('firebird', inputs, []))).toMatchObject([{ R: '71.50x, \'=y\' zè' }]);
            expect(await call(buildRoutineArguments('firebird', inputs, ['', '', 'z']))).toMatchObject([{ R: '71.50zè' }]);
         }
         finally {
            await drop();
         }
      });

      // Without SQL SECURITY a procedure runs as its caller: it was saved as DEFINER. Firebird 3 doesn't have the clause
      it('keeps the SQL SECURITY of a procedure when saving it back', async () => {
         const drop = () => client.raw('DROP PROCEDURE "it_fb_security"').catch((): null => null);
         const stored = async () => firebird4
            ? (await client.raw('SELECT RDB$SQL_SECURITY AS S FROM RDB$PROCEDURES WHERE RDB$PROCEDURE_NAME = \'it_fb_security\'')).rows[0].S
            : null;
         const save = async (change = {}) => {
            const info = await client.getRoutineInformations({ schema, routine: 'it_fb_security' });
            await client.alterRoutine({ routine: { ...info, ...change, schema, oldName: 'it_fb_security' } });
            return info.security;
         };

         await drop();
         try {
            const cases: [clause: string, security: string, value: boolean | null][] = [['', '', null]];
            if (firebird4) cases.push([' SQL SECURITY INVOKER', 'INVOKER', false], [' SQL SECURITY DEFINER', 'DEFINER', true]);

            for (const [clause, security, value] of cases) {
               await client.raw(`CREATE PROCEDURE "it_fb_security" RETURNS (N INTEGER)${clause} AS BEGIN N = 1; SUSPEND; END`, { split: false });
               expect(await stored()).toBe(value);
               expect(await save()).toBe(security);
               expect(await stored()).toBe(value);
               await drop();
            }
         }
         finally {
            await drop();
         }
      });

      it('offers the Firebird 4 types on the server version', async () => {
         const { number } = await client.getVersion();
         const names = resolveCustomizations('firebird', number).dataTypes.flatMap(group => group.types.map(type => type.name));
         const firebird4Types = ['INT128', 'DECFLOAT(16)', 'DECFLOAT(34)', 'TIME WITH TIME ZONE', 'TIMESTAMP WITH TIME ZONE'];
         expect(names).toContain('BOOLEAN');
         if (firebird4) expect(names).toEqual(expect.arrayContaining(firebird4Types));
         else expect(names.filter(name => firebird4Types.includes(name))).toEqual([]);
         expect(resolveCustomizations('firebird', '3.0.12').dataTypes.flatMap(group => group.types.map(type => type.name)))
            .not.toContain('INT128');
      });

      it('creates the columns and reads their types back', async ({ skip }) => {
         if (!firebird4) skip();
         await client.createTable({
            schema,
            fields: [
               field('FLAG', 'BOOLEAN'),
               field('BIG', 'INT128'),
               field('D16', 'DECFLOAT(16)'),
               field('D34', 'DECFLOAT(34)'),
               field('T_TZ', 'TIME WITH TIME ZONE'),
               field('TS_TZ', 'TIMESTAMP WITH TIME ZONE')
            ],
            indexes: [],
            foreigns: [],
            checks: [],
            options: { name: TABLE }
         });
         await client.raw(`ALTER TABLE "${TABLE}" ADD "AMOUNT" NUMERIC(30, 2)`);

         expect(await columnTypes()).toEqual({
            FLAG: 'BOOLEAN',
            BIG: 'INT128',
            D16: 'DECFLOAT(16)',
            D34: 'DECFLOAT(34)',
            T_TZ: 'TIME WITH TIME ZONE',
            TS_TZ: 'TIMESTAMP WITH TIME ZONE',
            // Stored as INT128 (precision over 18)
            AMOUNT: 'NUMERIC'
         });
      });

      it('keeps the DECFLOAT precision when a column is changed', async ({ skip }) => {
         if (!firebird4) skip();
         const fields = await client.getTableColumns({ schema, table: TABLE });
         const d16 = fields.find((c: { name: string }) => c.name === 'D16');
         const renamed = { ...d16, name: 'D16B', orgName: 'D16' };

         await client.alterTable({
            schema,
            table: TABLE,
            additions: [],
            changes: [renamed],
            deletions: [],
            tableStructure: { name: TABLE, fields: fields.map((c: { name: string }) => c.name === 'D16' ? renamed : c), foreigns: [], indexes: [] },
            indexChanges: { additions: [], changes: [], deletions: [] },
            foreignChanges: { additions: [], changes: [], deletions: [] },
            checkChanges: { additions: [], changes: [], deletions: [] },
            options: {}
         });

         expect((await columnTypes()).D16B).toBe('DECFLOAT(16)');
      });

      it('creates binary columns and texts, that stay so when they are changed', async () => {
         const name = 'it_fb_binary';
         const uuid = '00017F80FF0A275CC3A8112233445566';
         const read = async () => {
            const columns: { name: string; type: string; charLength: number }[] = await client.getTableColumns({ schema, table: name });
            const { rows: [row], fields } = await client.raw(`SELECT * FROM "${name}"`);
            return {
               columns: columns.map(({ name, type, charLength }) => [name, type, charLength]),
               fields: fields.map(({ name, type }: { name: string; type: string }) => [name, type]),
               values: Object.values(row).map(value => Buffer.isBuffer(value) ? value.toString('hex').toUpperCase() : value)
            };
         };
         await client.raw(`DROP TABLE "${name}"`).catch((): null => null);
         await client.createTable({
            schema,
            fields: [field('ID', 'CHAR-BINARY', { numLength: 16 }), field('HASH', 'VARBINARY', { numLength: 20 }), field('NOTE', 'BLOB-TEXT')],
            indexes: [],
            foreigns: [],
            checks: [],
            options: { name }
         });
         try {
            await client.raw(`INSERT INTO "${name}" VALUES (X'${uuid}', X'0001FF', 'note')`);
            const types = [['ID', 'CHAR-BINARY'], ['HASH', 'VARBINARY'], ['NOTE', 'BLOB-TEXT']];
            const before = await read();
            expect(before).toMatchObject({ fields: types, values: [uuid, '0001FF', 'note'] });
            expect(before.columns.map(([name, type]) => [name, type])).toEqual(types);
            expect(before.columns.slice(0, 2).map(([, , length]) => length)).toEqual([16, 20]);

            const fields = await client.getTableColumns({ schema, table: name });
            const changes = fields.slice(0, 2).map((column: { name: string }) => ({ ...column, orgName: column.name, name: `${column.name}2` }));
            await client.alterTable({
               schema,
               table: name,
               additions: [],
               changes,
               deletions: [],
               tableStructure: { name, fields: [...changes, fields[2]], foreigns: [], indexes: [] },
               indexChanges: { additions: [], changes: [], deletions: [] },
               foreignChanges: { additions: [], changes: [], deletions: [] },
               checkChanges: { additions: [], changes: [], deletions: [] },
               options: {}
            });
            expect(await read()).toMatchObject({ fields: [['ID2', 'CHAR-BINARY'], ['HASH2', 'VARBINARY'], ['NOTE', 'BLOB-TEXT']], values: before.values });
         }
         finally {
            await client.raw(`DROP TABLE "${name}"`);
         }
      });

      it('reads TIME values as text', async () => {
         const { rows } = await client.raw('SELECT CAST(\'10:20:30.1234\' AS TIME) AS T FROM RDB$DATABASE');
         expect(rows[0].T).toBe('10:20:30.1234');
      });

      it('reads time zone values as text, with their time zone', async ({ skip }) => {
         if (!firebird4) skip();
         const { rows } = await client.raw(`SELECT CAST('2024-01-01 10:00:00.1234 Europe/Rome' AS TIMESTAMP WITH TIME ZONE) AS TS,
            CAST('10:20:30.5 +02:00' AS TIME WITH TIME ZONE) AS T FROM RDB$DATABASE`);
         expect(rows[0]).toEqual({ TS: '2024-01-01 10:00:00.1234 Europe/Rome', T: '10:20:30.5000 +02:00' });
      });
   });
}
