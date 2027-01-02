/** Global temporary tables of Firebird: only their rows are temporary, the tables are of the database as the others */
import { conflictKey } from 'common/interfaces/copy';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { previewFile } from '../../src/main/libs/dataCopy/prepareDataCopy';
import { copy } from './helpers/copy';
import { getTestEngines } from './helpers/engines';
import { differences } from './helpers/migrate';
import { openPlace, Place } from './helpers/places';

const SETUP = [
   'CREATE TABLE PLAIN (ID INTEGER)',
   'INSERT INTO PLAIN VALUES (1)',
   'CREATE GLOBAL TEMPORARY TABLE "kept" (ID INTEGER NOT NULL PRIMARY KEY, NAME VARCHAR(10) DEFAULT \'x\') ON COMMIT PRESERVE ROWS',
   'CREATE GLOBAL TEMPORARY TABLE CHILD (ID INTEGER, KEPT_ID INTEGER, CONSTRAINT TO_KEPT FOREIGN KEY (KEPT_ID) REFERENCES "kept" (ID)) ON COMMIT PRESERVE ROWS',
   'CREATE GLOBAL TEMPORARY TABLE EMPTIED (ID INTEGER, TWICE COMPUTED BY (ID * 2)) ON COMMIT DELETE ROWS',
   'CREATE INDEX BY_NAME ON "kept" (NAME)',
   'COMMENT ON TABLE "kept" IS \'for the session\'',
   'CREATE TRIGGER TR FOR EMPTIED BEFORE INSERT AS BEGIN NEW.ID = 5; END',
   'CREATE PROCEDURE P RETURNS (N INTEGER) AS BEGIN SELECT COUNT(*) FROM "kept" INTO :N; SUSPEND; END'
];

for (const engine of getTestEngines().filter(({ name }) => name === 'firebird')) {
   describe.sequential('firebird temporary tables', () => {
      let source: Place;
      let target: Place;

      const tablesOf = async ({ client, schema }: Place) => {
         const [{ tables }] = await client.getStructure(new Set([schema]));
         return tables.map(({ name, type }: { name: string; type: string }) => `${type} ${name}`).sort();
      };

      beforeAll(async () => {
         source = await openPlace(engine, 'it_gtt_src');
         target = await openPlace(engine, 'it_gtt_dst');
         await source.reset();
         for (const sql of SETUP) await source.client.raw(sql, { split: false });
      });
      beforeEach(() => target.reset());
      afterAll(async () => {
         await source?.close();
         await target?.close();
      });

      it('are listed with the others', async () => {
         expect(await tablesOf(source)).toEqual(['table CHILD', 'table EMPTIED', 'table PLAIN', 'table kept']);
      });

      it('are told from the others', async () => {
         const [{ tables }] = await source.client.getStructure(new Set([source.schema]));
         expect(Object.fromEntries(tables.map(({ name, temporary }: { name: string; temporary?: string }) => [name, temporary])))
            .toEqual({ PLAIN: undefined, kept: 'PRESERVE ROWS', CHILD: 'PRESERVE ROWS', EMPTIED: 'DELETE ROWS' });
      });

      it('are created with their keys and indexes', async () => {
         const field = (name: string) => ({ name, type: 'INTEGER', nullable: false, default: null as string });
         const create = (name: string, temporary: string, foreigns: object[] = []) => target.client.createTable({
            schema: target.schema,
            fields: [field('ID'), field('N')],
            indexes: [{ name: 'PRIMARY', type: 'PRIMARY', fields: ['ID'] }, { name: `BY_${name}`, type: 'INDEX', fields: ['N'] }],
            foreigns,
            options: { name, type: 'table', temporary }
         });
         await create('ORDINARY', '');
         await create('SESSION', 'PRESERVE ROWS');
         await create('CHILD', 'PRESERVE ROWS', [{ constraintName: 'TO_SESSION', field: 'N', refTable: 'SESSION', refField: 'ID', onUpdate: 'RESTRICT', onDelete: 'CASCADE' }]);
         await create('SINGLE', 'DELETE ROWS');
         const [{ tables }] = await target.client.getStructure(new Set([target.schema]));
         expect(Object.fromEntries(tables.map(({ name, temporary }: { name: string; temporary?: string }) => [name, temporary])))
            .toEqual({ ORDINARY: undefined, SESSION: 'PRESERVE ROWS', CHILD: 'PRESERVE ROWS', SINGLE: 'DELETE ROWS' });
         expect(await target.client.getTableIndexes({ schema: target.schema, table: 'SESSION' })).not.toEqual([]);
         expect(await target.client.getKeyUsage({ schema: target.schema, table: 'CHILD' })).toHaveLength(1);
      });

      it('are copied as they are', async () => {
         expect(await copy(source, target)).toEqual({ type: 'end', error: undefined, warnings: [] });
         expect(await differences(source, target, { comments: true, columnOrder: true })).toEqual([]);
         const { rows } = await target.client.raw('SELECT TRIM(RDB$RELATION_NAME) AS "name", RDB$RELATION_TYPE AS "type" FROM RDB$RELATIONS WHERE RDB$SYSTEM_FLAG = 0 ORDER BY 1');
         expect(rows.map(({ name, type }: { name: string; type: number }) => [name, type])).toEqual([['CHILD', 4], ['EMPTIED', 5], ['PLAIN', 0], ['kept', 4]]);
      });

      it('are replaced only if the user accepts it', async () => {
         await copy(source, target);
         const { type, conflicts } = await copy(source, target);
         expect(type).toBe('conflicts');
         expect(conflicts.map(({ name }) => name)).toEqual(expect.arrayContaining(['CHILD', 'EMPTIED', 'kept']));
         expect(await copy(source, target, { replace: conflicts.map(conflictKey) })).toMatchObject({ type: 'end', error: undefined });
         expect(await differences(source, target)).toEqual([]);
      });

      it('become ordinary ones in another engine, and the preview tells it', async () => {
         const tables = ['PLAIN', 'kept', 'EMPTIED'].map(table => ({ table, includeStructure: true, includeContent: true, includeDropStatement: false }));
         const { differences: found } = await previewFile(source.client, 'sqlite', { schema: source.schema, tables } as never);
         expect(found.filter(({ code }) => code === 'temporaryTable')).toEqual(['kept', 'EMPTIED'].map(table => ({ code: 'temporaryTable', level: 'lossy', table })));
      });
   });
}
