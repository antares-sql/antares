import { ConnectionParams } from 'common/interfaces/antares';
import { encrypt } from 'common/libs/encrypter';
import { AntaresTheme } from 'common/themes/theme';
import { describe, expect, it } from 'vitest';

import {
   backupSections,
   exportNotes,
   exportSettings,
   exportTabs,
   importableSettings,
   importNotes,
   importTabs,
   matchConnections,
   readBackup
} from '@/libs/dataBackup';
import type { ConnectionNote } from '@/stores/scratchpad';

const note = (uid: string, cUid: string | null, type: ConnectionNote['type'] = 'note'): ConnectionNote =>
   ({ uid, cUid, type, note: `text ${uid}`, isArchived: false, date: new Date(0) });

const connection = (uid: string, host: string, name = uid) =>
   ({ uid, name, client: 'mysql', host, port: 3306, user: 'root', password: 'secret' }) as ConnectionParams;

describe('exportNotes', () => {
   const notes = [note('n1', 'c1'), note('n2', 'c2'), note('n3', null), note('q1', 'c1', 'query'), note('t1', 'c1', 'todo')];
   const exported = new Map([['c1', 'C:new']]);

   it('keeps the notes of the exported connections and the global ones, with the uids of the file', () => {
      expect(exportNotes(notes, exported, { notes: true, queries: true }).map(n => [n.uid, n.cUid]))
         .toEqual([['n1', 'C:new'], ['n3', null], ['q1', 'C:new'], ['t1', 'C:new']]);
   });

   it('splits notes (and todos) from saved queries', () => {
      expect(exportNotes(notes, exported, { notes: false, queries: true }).map(n => n.uid)).toEqual(['q1']);
      expect(exportNotes(notes, exported, { notes: true, queries: false }).map(n => n.uid)).toEqual(['n1', 'n3', 't1']);
   });
});

describe('importNotes', () => {
   it('moves the notes to the imported connections and skips those already here', () => {
      const incoming = [note('n1', 'f1'), note('n2', 'f2'), note('n3', null), note('n4', 'gone')];
      const added = importNotes([note('n2', 'x')], incoming, new Map([['f1', 'l1'], ['f2', 'l2']]));
      expect(added.map(n => [n.uid, n.cUid])).toEqual([['n1', 'l1'], ['n3', null]]);
   });

   it('ignores malformed entries', () => {
      expect(importNotes([], [null, { uid: 1 }] as unknown as ConnectionNote[], new Map())).toEqual([]);
   });
});

describe('tabs', () => {
   it('exports the tabs of the exported connections, by their uid in the file', () => {
      const stored: Record<string, { uid: string }[]> = { c1: [{ uid: 't1' }], c2: [{ uid: 't2' }], c3: [] };
      expect(exportTabs(uid => stored[uid] ?? [], new Map([['c1', 'F1'], ['c3', 'F3']])))
         .toEqual({ F1: [{ uid: 't1' }] });
   });

   it('imports the tabs only for connections without tabs', () => {
      const incoming = { F1: [{ uid: 't1' }], F2: [{ uid: 't2' }], F3: [{ uid: 't3' }] };
      const uids = new Map([['F1', 'l1'], ['F2', 'l2']]);
      expect(importTabs(incoming, uids, uid => uid === 'l2')).toEqual({ l1: [{ uid: 't1' }] });
   });
});

describe('settings', () => {
   it('exports only the portable settings', () => {
      const exported = exportSettings({ locale: 'it-IT', lineWrap: false, explorebarSize: 300, exportDirectory: '/tmp' });
      expect(exported).toEqual({ locale: 'it-IT', lineWrap: false });
   });

   it('imports known settings of the same type, with the font link before the sizes', () => {
      const current = { lineWrap: true, dataTabLimit: 1000, uiFontSize: 'medium', fontSizesLinked: true, explorebarSize: 1 };
      const incoming = { uiFontSize: 'large', lineWrap: 'no', dataTabLimit: 50, fontSizesLinked: false, explorebarSize: 2 };
      expect(importableSettings(incoming, current))
         .toEqual([['dataTabLimit', 50], ['fontSizesLinked', false], ['uiFontSize', 'large']]);
   });
});

describe('matchConnections', () => {
   it('maps duplicates to the existing connections and keeps the new ones', () => {
      const current = [connection('l1', 'db1', 'Mine')];
      const incoming = [connection('f1', 'db1', 'Theirs'), connection('f2', 'db2')];
      const { uids, newConnections } = matchConnections(current, incoming, true);
      expect([...uids]).toEqual([['f1', 'l1'], ['f2', 'f2']]);
      expect(newConnections.map(c => c.uid)).toEqual(['f2']);
      expect(incoming[0].password).toBe('secret');
   });

   it('imports everything when duplicates are not ignored', () => {
      const { uids, newConnections } = matchConnections([connection('l1', 'db1')], [connection('f1', 'db1')], false);
      expect([...uids]).toEqual([['f1', 'f1']]);
      expect(newConnections).toHaveLength(1);
   });
});

describe('backupSections', () => {
   it('lists only the sections the file contains, with their size', () => {
      expect(backupSections({
         connections: [connection('f1', 'db1'), connection('f2', 'db2')],
         connectionsOrder: [],
         customIcons: [],
         notes: [note('n1', null), note('t1', null, 'todo'), note('q1', null, 'query')],
         tabs: { f1: [{ uid: 'a' }, { uid: 'b' }], f2: [] },
         theme: { id: 'chrome', appearance: 'light', definition: { name: 'Chrome' } as AntaresTheme }
      })).toEqual([
         { section: 'connections', count: 2 },
         { section: 'notes', count: 2 },
         { section: 'queries', count: 1 },
         { section: 'tabs', count: 2 },
         { section: 'theme', name: 'Chrome' }
      ]);
   });

   it('reads the files of older versions (connections only)', () => {
      expect(backupSections({ connections: [connection('f1', 'db1')], connectionsOrder: [], customIcons: [] }))
         .toEqual([{ section: 'connections', count: 1 }]);
      expect(backupSections({ connections: [], connectionsOrder: [], customIcons: [], settings: {} }))
         .toEqual([{ section: 'settings' }]);
   });
});

describe('readBackup', () => {
   const file = Buffer.from(JSON.stringify(encrypt(JSON.stringify({ connections: [] }), 'password123')), 'utf-8').toString('hex');

   it('decrypts a file, or tells a wrong password from a wrong file', () => {
      expect(readBackup(file, 'password123')).toEqual({ status: 'success', data: { connections: [] } });
      expect(readBackup(file, 'password124').status).toBe('wrongPassword');
      expect(readBackup('not a backup', 'password123').status).toBe('wrongFormat');
   });
});
