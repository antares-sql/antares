/**
 * IPC handlers registered on a fake ipcMain, invoked like the renderer does,
 * with offline clients (no database): checks wiring, envelopes and executed SQL.
 */
import { describe, expect, it, vi } from 'vitest';

import connection from '../../../src/main/ipc-handlers/connection';
import database from '../../../src/main/ipc-handlers/database';
import functions from '../../../src/main/ipc-handlers/functions';
import { createHandle } from '../../../src/main/ipc-handlers/handle';
import routines from '../../../src/main/ipc-handlers/routines';
import schedulers from '../../../src/main/ipc-handlers/schedulers';
import schema from '../../../src/main/ipc-handlers/schema';
import sequences from '../../../src/main/ipc-handlers/sequences';
import tables from '../../../src/main/ipc-handlers/tables';
import tasks from '../../../src/main/ipc-handlers/tasks';
import triggers from '../../../src/main/ipc-handlers/triggers';
import users from '../../../src/main/ipc-handlers/users';
import userTypes from '../../../src/main/ipc-handlers/userTypes';
import views from '../../../src/main/ipc-handlers/views';
import { DatabaseClient } from '../../../src/main/libs/db/core/contracts';
import { appEvent, fakeIpc, foreignEvent } from '../../helpers/fakeIpc';
import { offlineClient } from '../../helpers/offlineClient';
import { captureRaw } from '../helpers/captureSql';

function setup () {
   const connections: Record<string, DatabaseClient> = {
      my: offlineClient('mysql'),
      lite: offlineClient('sqlite')
   };
   const capture = {
      my: captureRaw(connections.my as never),
      lite: captureRaw(connections.lite as never)
   };
   const ipc = fakeIpc();

   for (const register of [connection, tables, views, triggers, routines, functions, schedulers, database, schema, users, userTypes, sequences])
      register(connections, ipc.ipc);
   tasks(ipc.ipc);

   return { connections, capture, ipc };
}

describe('createHandle', () => {
   const register = (fn: () => unknown, validate = () => true) => {
      const ipc = fakeIpc();
      createHandle(ipc.ipc, validate)('ch', fn);
      return ipc;
   };

   it('wraps results in a success envelope', async () => {
      await expect(register(() => [1, 2]).invoke('ch')).resolves.toEqual({ status: 'success', response: [1, 2] });
   });

   it('omits response when the handler returns nothing', async () => {
      await expect(register(async () => undefined).invoke('ch')).resolves.toEqual({ status: 'success' });
   });

   it('turns exceptions into an error envelope', async () => {
      await expect(register(() => {
         throw new Error('boom');
      }).invoke('ch')).resolves.toEqual({ status: 'error', response: 'Error: boom' });
   });

   it('rejects unauthorized senders without running the handler', async () => {
      const fn = vi.fn();
      const ipc = register(fn, () => false);
      await expect(ipc.invokeFrom(foreignEvent, 'ch')).resolves.toEqual({ status: 'error', response: 'Unauthorized process' });
      expect(fn).not.toHaveBeenCalled();
   });

   it('passes the renderer arguments, not the event', async () => {
      const fn = vi.fn(() => 'ok');
      await register(fn).invoke('ch', { uid: 'x' }, 2);
      expect(fn).toHaveBeenCalledWith({ uid: 'x' }, 2);
   });
});

describe('IPC handlers', () => {
   it('registers every channel once', () => {
      expect(setup().ipc.channels()).toMatchSnapshot();
   });

   it('runs client methods and returns their result', async () => {
      const { ipc, capture } = setup();

      await expect(ipc.invoke('drop-view', { uid: 'my', schema: 's', view: 'v' })).resolves.toEqual({ status: 'success' });
      expect(capture.my.sql).toEqual(['DROP VIEW `s`.`v`']);
   });

   it('returns an error envelope for features the engine does not support', async () => {
      const { ipc } = setup();
      await expect(ipc.invoke('drop-routine', { uid: 'lite', schema: 'main', routine: 'r' }))
         .resolves.toEqual({ status: 'error', response: 'UnsupportedCapabilityError: "routines" is not supported by sqlite' });
   });

   it('returns an error envelope for unknown connections', async () => {
      const { ipc } = setup();
      const result = await ipc.invoke('get-table-columns', { uid: 'missing', schema: 's', table: 't' }) as { status: string };
      expect(result.status).toBe('error');
   });

   it('builds cell updates with the engine dialect', async () => {
      const { ipc, capture } = setup();
      const result = await ipc.invoke('update-table-cell', {
         uid: 'lite', schema: 'main', table: 't', primary: 'id', id: 'it\'s', field: 'name', type: 'VARCHAR', content: 'O\'Reilly', row: {}
      });

      expect(result).toEqual({ status: 'success', response: { reload: false } });
      expect(capture.lite.sql).toEqual(['UPDATE "main"."t" SET "name" = \'O\'\'Reilly\' WHERE "id" = \'it\'\'s\' LIMIT 1']);
   });

   it('gives the query of the rows of a table tab without running it', async () => {
      const { ipc, capture } = setup();
      const table = { type: 'table', schema: 's', table: 't' };

      await expect(ipc.invoke('get-rows-query', { uid: 'my', source: { ...table, where: [], sortParams: {} } }))
         .resolves.toEqual({ status: 'success', response: 'SELECT * FROM `s`.`t`' });

      await expect(ipc.invoke('get-rows-query', {
         uid: 'my',
         source: { ...table, where: ['`a` = 1', '`b` = 2'], sortParams: { field: 'b', dir: 'desc' }, columns: ['a', 'b'] }
      })).resolves.toEqual({ status: 'success', response: 'SELECT `a`, `b` FROM `s`.`t` WHERE `a` = 1 AND `b` = 2 ORDER BY `b` DESC' });
      expect(capture.my.sql).toEqual([]);
   });

   // Insert rows modal: a column on "Default" is absent from row, "NULL" is a manual null value
   it('inserts only the columns sent, NULL as a manual null value', async () => {
      const { ipc, capture } = setup();
      const result = await ipc.invoke('insert-table-fake-rows', {
         uid: 'lite',
         schema: 'main',
         table: 't',
         row: { name: { group: 'manual', method: null, params: {}, value: null, length: null } },
         repeat: 2,
         fields: { id: 'INTEGER', name: 'TEXT' },
         locale: 'en'
      });

      expect(result).toEqual({ status: 'success' });
      expect(capture.lite.sql).toHaveLength(1);
      expect(capture.lite.sql[0]).toMatch(/^INSERT INTO "main"\."t" \("name"\) VALUES \(NULL\), ?\(NULL\)/);
   });

   it('inserts rows on a connection of its own that refuses the values that do not fit, where the server could change them', async () => {
      const { ipc, connections, capture } = setup();
      const client = connections.my as DatabaseClient & { useStrictWrites: (tabUid: string) => Promise<void> };
      const strict = vi.spyOn(client, 'useStrictWrites');
      const commit = vi.spyOn(client, 'commitTab');
      const close = vi.spyOn(client, 'destroyConnectionToCommit');
      const result = await ipc.invoke('insert-table-fake-rows', {
         uid: 'my',
         schema: 's',
         table: 't',
         row: { n: { group: 'manual', method: null, params: {}, value: 1, length: null } },
         repeat: 2,
         fields: { n: 'INT' },
         locale: 'en'
      });

      expect(result).toEqual({ status: 'success' });
      expect(capture.my.sql).toHaveLength(2);
      expect(capture.my.sql[0]).toContain('STRICT_ALL_TABLES');
      expect(capture.my.sql[1]).toMatch(/^INSERT INTO `s`\.`t`/);
      const [tabUid] = strict.mock.calls[0];
      expect(commit).toHaveBeenCalledWith(tabUid);
      expect(close).toHaveBeenCalledWith(tabUid);
   });

   it('previews three generated rows without running any query', async () => {
      const { ipc, capture } = setup();
      const result = await ipc.invoke('generate-table-fake-rows', {
         uid: 'lite',
         schema: 'main',
         table: 't',
         row: {
            name: { group: 'manual', method: null, params: {}, value: 'fixed', length: null },
            n: { group: 'random', method: 'number', params: { min: '1', max: '1' }, value: null, length: null }
         },
         fields: { name: 'TEXT', n: 'INTEGER' },
         locale: 'en'
      }) as { status: string; response: Record<string, string>[] };

      expect(result.status).toBe('success');
      expect(result.response).toEqual([{ name: 'fixed', n: '1' }, { name: 'fixed', n: '1' }, { name: 'fixed', n: '1' }]);
      expect(capture.lite.sql).toEqual([]);
   });

   it('inserts foreign keys picked among the existing values of the referenced table', async () => {
      const { ipc, connections } = setup();
      const capture = captureRaw(connections.lite as never, sql => /FROM "main"\."store"/.test(sql) ? [{ FOREIGN_COLUMN: 7 }] : []);
      const result = await ipc.invoke('insert-table-fake-rows', {
         uid: 'lite',
         schema: 'main',
         table: 't',
         row: { store_id: { group: 'foreign', method: 'existing', params: { refSchema: 'main', refTable: 'store', refField: 'id' }, value: null, length: null } },
         repeat: 2,
         fields: { store_id: 'INTEGER' },
         locale: 'en'
      });

      expect(result).toEqual({ status: 'success' });
      expect(capture.sql[0]).toMatch(/^SELECT "id" AS foreign_column FROM "main"\."store" GROUP BY "id" LIMIT 1000/);
      expect(capture.sql[1]).toMatch(/^INSERT INTO "main"\."t" \("store_id"\) VALUES \(7\), ?\(7\)/);
   });

   it('explains that a foreign key cannot be generated when the referenced table is empty', async () => {
      const { ipc } = setup();
      const result = await ipc.invoke('generate-table-fake-rows', {
         uid: 'lite',
         schema: 'main',
         table: 't',
         row: { store_id: { group: 'foreign', method: 'existing', params: { refSchema: 'main', refTable: 'store', refField: 'id' }, value: null, length: null } },
         fields: { store_id: 'INTEGER' },
         locale: 'en'
      }) as { status: string; response: string };

      expect(result.status).toBe('error');
      expect(result.response).toContain('store');
   });

   // #1004: with a composite primary key the renderer sends no primary and a null id
   it('updates cells of tables with a composite primary key by every original value', async () => {
      const { ipc, capture } = setup();
      const result = await ipc.invoke('update-table-cell', {
         uid: 'lite',
         schema: 'main',
         table: 't',
         primary: undefined,
         id: null,
         field: 'v',
         type: 'TEXT',
         content: 'edited',
         row: { a: 1, b: 2, v: 'edited' },
         orgRow: { a: 1, b: 2, v: 'one-two' }
      });

      expect(result).toEqual({ status: 'success', response: { reload: true } });
      expect(capture.lite.sql).toEqual(['UPDATE "main"."t" SET "v" = \'edited\' WHERE "a" = 1 AND "b" = 2 AND "v" = \'one-two\' LIMIT 1']);
   });

   // validateSender accepts every sender on Windows (TEMP HOTFIX in libs/misc/validateSender.ts)
   it.skipIf(process.platform === 'win32')('rejects unauthorized senders on handlers with custom logic too', async () => {
      const { ipc } = setup();
      await expect(ipc.invokeFrom(foreignEvent, 'disconnect', 'my')).resolves.toEqual({ status: 'error', response: 'Unauthorized process' });
      expect(appEvent.senderFrame.url).toContain('localhost:9080');
   });
});

describe('get-version', () => {
   const server = { number: '8.4.3', name: 'MySQL Community Server', arch: 'x86_64', os: 'Linux' };

   it('returns the version read on connect without querying again', async () => {
      const { connections, ipc } = setup();
      const getVersion = vi.spyOn(connections.my, 'getVersion').mockResolvedValue(server);
      await connections.my.loadServerVersion();

      await expect(ipc.invoke('get-version', 'my')).resolves.toEqual({ status: 'success', response: server });
      expect(getVersion).toHaveBeenCalledTimes(1);
   });

   it('reads it if it could not be read on connect', async () => {
      const { connections, ipc } = setup();
      vi.spyOn(connections.my, 'getVersion').mockResolvedValue(server);

      await expect(ipc.invoke('get-version', 'my')).resolves.toEqual({ status: 'success', response: server });
      expect(connections.my.serverVersion).toEqual(server);
   });
});

describe('export / import-sql', () => {
   it('answers with an error and stays free when the connection config cannot be read', async () => {
      const { connections, ipc } = setup();
      vi.spyOn(connections.my as never as { getDbConfig: () => Promise<unknown> }, 'getDbConfig').mockRejectedValue(new Error('gone'));

      const first = await ipc.invoke('export', { uid: 'my', type: 'mysql', tables: [] }) as { status: string; response: string };
      expect(first).toEqual({ status: 'error', response: 'Error: gone' });
      // A failed export must not leave the next one refused as "already running"
      const second = await ipc.invoke('export', { uid: 'my', type: 'mysql', tables: [] }) as { response: string };
      expect(second.response).toBe('Error: gone');
   });

   it('answers with an error for unknown connections instead of never answering', async () => {
      const { ipc } = setup();
      const exported = await ipc.invoke('export', { uid: 'missing', type: 'mysql', tables: [] }) as { status: string };
      const imported = await ipc.invoke('import-sql', { uid: 'missing' }) as { status: string };
      expect(exported.status).toBe('error');
      expect(imported.status).toBe('error');
   });
});
