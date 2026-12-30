/**
 * Rows exported as SQL INSERT, from the grid and from the table, give back the same values: the types that valueIntegrity.spec.ts
 * leaves out (binary, spatial, vectors, long texts) and the sessions that read some literals in another way.
 */
import { formatRows } from 'common/libs/exportRows';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import tables from '../../src/main/ipc-handlers/tables';
import { formatValue } from '../../src/main/libs/db/core/formatValue';
import { TaskRegistry } from '../../src/main/libs/tasks/TaskRegistry';
import { fakeIpc } from '../helpers/fakeIpc';
import { EngineName, getTestEngines } from './helpers/engines';

const TABLE = 'it_sql_literals';

interface Case {
   type: string;
   value: string;
   /** SQL of the value as the server has it, to compare */
   text: (column: string) => string;
   /** Statement of the session where the rows are inserted again */
   session?: string;
   /** Bug still to fix, of who reads the value: what arrives here is already another one */
   lost?: string;
}

const same = (column: string) => column;
const spatialHex = (column: string) => `CONVERT(VARCHAR(MAX), CAST(${column} AS VARBINARY(MAX)), 2)`;
const mysqlHex = (column: string) => `CONCAT('=', HEX(${column}))`;
const bytes = '00017F80FF0A';

/** In a column of any shape, all of them must stay the same: a list of points is not a line */
const spatial = [
   'POINT(0.1234567890123456 -1.7976931348623157e308)',
   'LINESTRING(0 0, 1.5 2)',
   'POLYGON((0 0, 4 0, 4 4, 0 0), (1 0.5, 2 0.5, 2 1, 1 0.5))',
   'MULTIPOINT(0 0, 1 2)',
   'MULTILINESTRING((0 0, 1 1), (2 2, 3 3))',
   'MULTIPOLYGON(((0 0, 4 0, 4 4, 0 0)), ((9 9, 10 9, 10 10, 9 9)))',
   'GEOMETRYCOLLECTION(POINT(1 2), LINESTRING(0 0, 1 1))'
];

const mysqlCases = (spatialSql: (wkt: string, srid: number) => string): Case[] => [
   { type: 'VARBINARY(20)', value: `X'${bytes}'`, text: mysqlHex },
   { type: 'BINARY(16)', value: `X'${bytes}'`, text: mysqlHex },
   { type: 'BLOB', value: '\'\'', text: mysqlHex },
   ...spatial.flatMap(wkt => [0, 4326, 3857].map(srid => ({ type: 'GEOMETRY', value: spatialSql(wkt, srid), text: mysqlHex }))),
   { type: 'POINT', value: 'ST_GeomFromText(\'POINT(1.5 -2)\')', text: mysqlHex },
   { type: 'MULTIPOINT', value: `ST_GeomFromText('${spatial[3]}')`, text: mysqlHex },
   { type: 'TEXT', value: '\'it\'\'s "q" \\\\ b\\nn\'', text: mysqlHex, session: 'SET SESSION sql_mode = CONCAT(@@sql_mode, \',ANSI_QUOTES\')' }
];

const cases: Record<EngineName, Case[]> = {
   mysql: mysqlCases((wkt, srid) => srid === 4326 ? `ST_GeomFromText('${wkt.replace('-1.7976931348623157e308', '-89.98765432109876')}', ${srid}, 'axis-order=long-lat')` : `ST_GeomFromText('${wkt}', ${srid})`),
   maria: mysqlCases((wkt, srid) => `ST_GeomFromText('${wkt}', ${srid})`),
   pg: [
      { type: 'BYTEA', value: `'\\x${bytes}'`, text: column => `${column}::text` },
      { type: 'POINT', value: '\'(1.5,-2)\'', text: column => `${column}::text` },
      { type: 'POINT[]', value: '\'{"(1.5,-2)","(0,1)"}\'', text: column => `${column}::text` },
      { type: 'CIRCLE', value: '\'<(1.5,-2),3>\'', text: column => `${column}::text` },
      { type: 'BOX', value: '\'(4,4),(0,0)\'', text: column => `${column}::text` },
      { type: 'POLYGON', value: '\'((0,0),(4,0),(4,4))\'', text: column => `${column}::text` },
      { type: 'INT4RANGE', value: '\'[1,5)\'', text: column => `${column}::text` },
      { type: 'TSVECTOR', value: '\'\'\'it\'\'\'\'s\'\':1 b:2\'', text: column => `${column}::text` }
   ],
   sqlite: [
      { type: 'BLOB', value: `X'${bytes}'`, text: column => `hex(${column})` },
      { type: 'BLOB', value: 'X\'\'', text: column => `typeof(${column}) || hex(${column})` },
      { type: 'BOOLEAN', value: '1', text: same }
   ],
   firebird: [
      { type: 'VARCHAR(20) CHARACTER SET OCTETS', value: `X'${bytes}'`, text: column => `CAST(HEX_ENCODE(${column}) AS VARCHAR(80))`, lost: 'read as a text' },
      { type: 'BLOB SUB_TYPE BINARY', value: `X'${bytes}'`, text: column => `CAST(HEX_ENCODE(${column}) AS VARCHAR(80))` },
      // Longer than a literal can be
      {
         type: 'BLOB SUB_TYPE TEXT',
         value: `CAST(RPAD('', 8000, 'è1') AS BLOB SUB_TYPE TEXT)${' || RPAD(\'\', 8000, \'è2\')'.repeat(2)}`,
         text: column => `CHAR_LENGTH(${column}) || ' ' || HASH(${column})`
      },
      {
         type: 'BLOB SUB_TYPE BINARY',
         value: `CAST(RPAD('', 8000, 'a1') AS BLOB SUB_TYPE BINARY)${' || RPAD(\'\', 8000, \'x2\')'.repeat(2)}`,
         text: column => `OCTET_LENGTH(${column}) || ' ' || HASH(${column})`
      }
   ],
   mssql: [
      { type: 'VARBINARY(20)', value: `0x${bytes}`, text: column => `CONVERT(VARCHAR(80), ${column}, 2)` },
      { type: 'BINARY(16)', value: `0x${bytes}`, text: column => `CONVERT(VARCHAR(80), ${column}, 2)` },
      { type: 'VARBINARY(MAX)', value: '0x', text: column => `CONCAT('=', CONVERT(VARCHAR(80), ${column}, 2))` },
      ...[
         ...spatial.map(wkt => wkt.replace('-1.7976931348623157e308', '-1.7976931348623157e200')), 'POINT EMPTY', 'POLYGON EMPTY', 'GEOMETRYCOLLECTION EMPTY', 'POINT(1 2 3 4)', 'POINT(1 2 NULL 4)', 'LINESTRING(0 0 1, 1 1 2)',
         'LINESTRING(0 0, 2 2, 2 0, 0 2)', 'CIRCULARSTRING(0 0, 1 1, 2 0, 3 -1, 4 0)', 'COMPOUNDCURVE((0 0, 1 0, 1 1), CIRCULARSTRING(1 1, 2 2, 3 1), (3 1, 5 5))',
         'COMPOUNDCURVE(CIRCULARSTRING(0 0, 1 1, 2 0), CIRCULARSTRING(2 0, 3 -1, 4 0))', 'CURVEPOLYGON(CIRCULARSTRING(0 0, 4 0, 4 4, 0 4, 0 0), (1 1, 2 1, 2 2, 1 1))',
         'CURVEPOLYGON(COMPOUNDCURVE(CIRCULARSTRING(0 0, 2 2, 4 0), (4 0, 0 0)))', 'GEOMETRYCOLLECTION(POINT EMPTY, MULTIPOINT(1 1, 2 2), GEOMETRYCOLLECTION(POINT(1 2), COMPOUNDCURVE((0 0, 1 0), CIRCULARSTRING(1 0, 2 2, 3 1))), POLYGON((0 0, 4 0, 4 4, 0 0)))'
      ].flatMap(wkt => [0, 4326].map(srid => ({ type: 'GEOMETRY', value: `geometry::STGeomFromText('${wkt}', ${srid})`, text: spatialHex }))),
      ...['POINT(9.191383 45.464211)', 'POLYGON((0 0, 4 0, 4 4, 0 0))', 'FULLGLOBE'].flatMap(wkt => [4326, 4258].map(srid => ({ type: 'GEOGRAPHY', value: `geography::STGeomFromText('${wkt}', ${srid})`, text: spatialHex }))),
      { type: 'HIERARCHYID', value: '\'/1/2/\'', text: column => `${column}.ToString()` },
      { type: 'XML', value: 'N\'<a b="è">it\'\'s</a>\'', text: column => `CONVERT(NVARCHAR(MAX), ${column})` },
      // The languages with the day before the month read 2024-05-12 as December 5
      ...['DATETIME', 'SMALLDATETIME', 'DATETIME2', 'DATETIMEOFFSET', 'DATE'].map(type => ({
         type, value: '\'2024-05-12T10:30:00\''.replace(type === 'DATE' ? /T[^']*/ : /$^/, ''), text: (column: string) => `CONVERT(VARCHAR(80), ${column}, 121)`, session: 'SET LANGUAGE French'
      }))
   ],
   duckdb: [
      { type: 'BLOB', value: '\'\\x00\\x01\\x7F\\x80\\xFF\'::BLOB', text: column => `hex(${column})` },
      { type: 'BIT', value: '\'101000000001\'::BIT', text: column => `${column}::VARCHAR` },
      { type: 'STRUCT(a INTEGER, b VARCHAR)', value: '{\'a\': 1, \'b\': \'it\'\'s, "q"\'}', text: column => `${column}::VARCHAR` },
      { type: 'MAP(VARCHAR, INTEGER)', value: 'MAP {\'k, 1\': 1}', text: column => `${column}::VARCHAR` }
   ]
};

for (const engine of getTestEngines()) {
   describe.sequential(`${engine.name} literals`, () => {
      let task = 0;
      const { name, schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const run = (sql: string, params = {}) => client.raw(sql, { schema, split: false, ...params });

      beforeAll(async () => {
         client = await engine.connect();
         tables({ [uid]: client }, ipc.ipc, new TaskRegistry());
         await run(`DROP TABLE ${table()}`).catch((): null => null);
      });
      afterAll(async () => {
         await client?.destroy();
      });

      for (const { type, value, text, session, lost } of cases[name]) {
         (lost ? it.fails : it)(`${type} ${value.slice(0, 90)}${session ? ` (${session})` : ''}`, async () => {
            const tabUid = 'it-literals';
            const file = path.join(os.tmpdir(), `antares-it-literals-${name}-${process.pid}.sql`);
            const read = async () => Object.values((await run(`SELECT ${text(q('v'))} AS ${q('t')} FROM ${table()}`)).rows[0] ?? {})[0];
            const insertAgain = async (sql: string) => {
               await run(`DELETE FROM ${table()}`);
               if (!session) return await run(sql.replace(/;$/, ''));
               try {
                  await run(session, { tabUid, autocommit: false });
                  await run(sql.replace(/;$/, ''), { tabUid, autocommit: false });
                  await client.commitTab(tabUid);
               }
               finally {
                  await client.destroyConnectionToCommit(tabUid);
               }
            };

            await run(`CREATE TABLE ${table()} (${q('v')} ${type})`);
            try {
               await run(`INSERT INTO ${table()} VALUES (${value})`);
               const before = await read();
               expect(before).toBeTruthy();

               const { rows, fields } = await client.raw(`SELECT * FROM ${table()}`, { schema, details: true });
               await insertAgain(formatRows({
                  type: 'sql', content: structuredClone(rows), table: TABLE, client: name, fields: Object.fromEntries(fields.map((field: { name: string }) => [field.name, field]))
               }));
               expect(await read(), 'grid').toEqual(before);

               expect(await ipc.invoke('export-rows', {
                  uid, file, overwrite: true, schema, table: TABLE, tabUid: 'it-rows', taskId: `rows-${++task}`, format: 'sql', source: { type: 'table', schema, table: TABLE }
               })).toEqual({ status: 'success', response: 1 });
               await insertAgain(fs.readFileSync(file, 'utf8'));
               expect(await read(), 'all the rows').toEqual(before);
            }
            finally {
               fs.rmSync(file, { force: true });
               await run(`DROP TABLE ${table()}`);
            }
         });
      }

      // Typed in a cell, or read from a file
      it.runIf(name === 'firebird')('a long text saved from a cell', async () => {
         const long = 'è1'.repeat(15000);
         await run(`CREATE TABLE ${table()} (${q('v')} BLOB SUB_TYPE TEXT)`);
         try {
            await run(`INSERT INTO ${table()} VALUES (${formatValue(client.dialect, 'BLOB-TEXT', long, { readFile: null }).sql})`);
            const { rows: [row] } = await run(`SELECT ${q('v')} FROM ${table()}`);
            expect(row.v === long).toBe(true);
         }
         finally {
            await run(`DROP TABLE ${table()}`);
         }
      });

      it.runIf(name === 'mssql')('a generated boolean', async () => {
         await run(`CREATE TABLE ${table()} (${q('v')} BIT)`);
         try {
            expect(await ipc.invoke('insert-table-fake-rows', {
               uid, schema, table: TABLE, locale: 'en', repeat: 3, fields: { v: 'BIT' }, row: { v: { group: 'random', method: 'boolean', params: {}, value: '', length: 0 } }
            })).toEqual({ status: 'success' });
         }
         finally {
            await run(`DROP TABLE ${table()}`);
         }
      });
   });
}
