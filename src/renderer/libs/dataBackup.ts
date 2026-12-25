import type { ConnectionParams } from 'common/interfaces/antares';
import { decrypt } from 'common/libs/encrypter';
import type { ShortcutRecord } from 'common/shortcuts';
import type { AntaresTheme, ThemeAppearance } from 'common/themes/theme';

import type { CustomIcon, SidebarElement } from '@/stores/connections';
import type { ConnectionNote } from '@/stores/scratchpad';
import type { WorkspaceTab } from '@/stores/workspaces';

/**
 * Content of an .antares file (encrypted). Everything but the connections is optional:
 * files of older versions have only connections, folders and icons, and older versions ignore the rest.
 */
export interface BackupData {
   connections: ConnectionParams[];
   connectionsOrder: SidebarElement[];
   customIcons: CustomIcon[];
   /** Notes and saved queries: `cUid` is the uid of a connection of the file, or null (notes of every connection) */
   notes?: ConnectionNote[];
   /** Open tabs, by uid of a connection of the file */
   tabs?: Record<string, WorkspaceTab[]>;
   /** Portable settings, by field of the settings store (see PORTABLE_SETTINGS) */
   settings?: Record<string, unknown>;
   shortcuts?: ShortcutRecord[];
   /** Active theme: the theme itself unless it is a built-in one */
   theme?: { id: string; appearance: ThemeAppearance; definition?: AntaresTheme };
}

export type BackupSection = 'connections' | 'notes' | 'queries' | 'tabs' | 'settings' | 'theme';

/** Sections an imported file contains, in the order they are offered: the user picks which to import */
export const backupSections = (data: BackupData): { section: BackupSection; count?: number; name?: string }[] => {
   const sections: { section: BackupSection; count?: number; name?: string }[] = [];
   const count = (list: unknown[]) => Array.isArray(list) ? list.length : 0;
   const notes = Array.isArray(data?.notes) ? data.notes : [];

   if (count(data?.connections)) sections.push({ section: 'connections', count: count(data.connections) });
   const plainNotes = notes.filter(note => note?.type !== 'query').length;
   if (plainNotes) sections.push({ section: 'notes', count: plainNotes });
   if (notes.length - plainNotes) sections.push({ section: 'queries', count: notes.length - plainNotes });
   const tabs = data?.tabs && typeof data.tabs === 'object'
      ? Object.values(data.tabs).reduce((total, list) => total + count(list), 0)
      : 0;
   if (tabs) sections.push({ section: 'tabs', count: tabs });
   if ((data?.settings && typeof data.settings === 'object') || count(data?.shortcuts)) sections.push({ section: 'settings' });
   if (typeof data?.theme?.id === 'string') sections.push({ section: 'theme', name: data.theme.definition?.name || data.theme.id });
   return sections;
};

/** Decrypts an .antares file (hex of the encrypted JSON) */
export const readBackup = (fileContent: string, passkey: string):
   { status: 'success'; data: BackupData } | { status: 'wrongFormat' } | { status: 'wrongPassword' } => {
   let hash;
   try {
      hash = JSON.parse(Buffer.from(fileContent, 'hex').toString('utf-8'));
   }
   catch {
      return { status: 'wrongFormat' };
   }
   try {
      return { status: 'success', data: JSON.parse(decrypt(hash, passkey)) };
   }
   catch {
      return { status: 'wrongPassword' };
   }
};

/**
 * Settings that follow the user to another computer or person. Out: sizes of the panels, last export folder,
 * AI agents (commands and environment of this computer), the theme (its own option).
 */
export const PORTABLE_SETTINGS = [
   'locale',
   'allowPrerelease',
   'notificationsTimeout',
   'keepErrorNotifications',
   'dataTabLimit',
   'dataTypeColors',
   'confirmRowEdits',
   'showRowNumbers',
   'numberAlignment',
   'queryResultsLimit',
   'queryHistorySize',
   'queryToolbarPosition',
   'autoComplete',
   'lineWrap',
   'executeSelected',
   'defaultAutocommit',
   'autoCloseBrackets',
   'formatKeywordCase',
   'editorIndentation',
   // Before the sizes: linking them moves the editor size to the interface one
   'fontSizesLinked',
   'uiFontSize',
   'editorFontSize',
   'uiFont',
   'uiFontCustom',
   'editorFont',
   'editorFontCustom',
   'restoreTabs',
   'disableBlur',
   'chartPatterns',
   'reduceMotion',
   'defaultCopyType',
   'aiEnabled',
   'aiSaveChats'
] as const;

export type PortableSetting = typeof PORTABLE_SETTINGS[number];

const isNoteKind = (note: ConnectionNote, kinds: { notes: boolean; queries: boolean }) =>
   note.type === 'query' ? kinds.queries : kinds.notes;

/**
 * Notes to export: those of the exported connections and those of every connection (`cUid` null),
 * with the uids the connections have in the file.
 */
export const exportNotes = (
   notes: ConnectionNote[],
   connectionUids: Map<string, string>,
   kinds: { notes: boolean; queries: boolean }
): ConnectionNote[] => notes
   .filter(note => isNoteKind(note, kinds))
   .filter(note => note.cUid === null || connectionUids.has(note.cUid))
   .map(note => ({ ...note, cUid: note.cUid === null ? null : connectionUids.get(note.cUid) }));

/**
 * Notes of a file to add: those not here yet (same uid, e.g. the file was already imported), moved to the
 * connections they were imported as (`connectionUids`: uid in the file → uid here).
 */
export const importNotes = (
   current: ConnectionNote[],
   incoming: ConnectionNote[],
   connectionUids: Map<string, string>
): ConnectionNote[] => {
   const known = new Set(current.map(note => note.uid));
   return (Array.isArray(incoming) ? incoming : [])
      .filter(note => typeof note?.uid === 'string' && typeof note?.note === 'string' && !known.has(note.uid))
      .filter(note => !note.cUid || connectionUids.has(note.cUid))
      .map(note => ({ ...note, cUid: note.cUid ? connectionUids.get(note.cUid) : null }));
};

/** Open tabs of the exported connections, by the uids the connections have in the file */
export const exportTabs = (
   tabsOf: (uid: string) => WorkspaceTab[],
   connectionUids: Map<string, string>
): Record<string, WorkspaceTab[]> => {
   const tabs: Record<string, WorkspaceTab[]> = {};
   for (const [localUid, fileUid] of connectionUids) {
      const connectionTabs = tabsOf(localUid);
      if (Array.isArray(connectionTabs) && connectionTabs.length) tabs[fileUid] = connectionTabs;
   }
   return tabs;
};

/**
 * Open tabs of a file, by uid of the connection here. A connection that already has tabs keeps them:
 * adding the file ones would duplicate them at each import.
 */
export const importTabs = (
   incoming: Record<string, WorkspaceTab[]>,
   connectionUids: Map<string, string>,
   hasTabs: (uid: string) => boolean
): Record<string, WorkspaceTab[]> => {
   const tabs: Record<string, WorkspaceTab[]> = {};
   if (!incoming || typeof incoming !== 'object') return tabs;
   for (const [fileUid, connectionTabs] of Object.entries(incoming)) {
      const localUid = connectionUids.get(fileUid);
      if (!localUid || !Array.isArray(connectionTabs) || !connectionTabs.length || hasTabs(localUid)) continue;
      tabs[localUid] = connectionTabs.filter(tab => typeof tab?.uid === 'string');
   }
   return tabs;
};

/** Portable settings of the settings store state */
export const exportSettings = (state: Record<string, unknown>): Record<string, unknown> =>
   Object.fromEntries(PORTABLE_SETTINGS.filter(key => key in state).map(key => [key, state[key]]));

/** Settings of a file to apply: known ones only, of the same type as the current value */
export const importableSettings = (
   incoming: Record<string, unknown>,
   current: Record<string, unknown>
): [PortableSetting, unknown][] => {
   if (!incoming || typeof incoming !== 'object') return [];
   return PORTABLE_SETTINGS
      .filter(key => key in incoming && typeof incoming[key] === typeof current[key])
      .map(key => [key, incoming[key]]);
};

/**
 * Connection of the file → connection here. With `ignoreDuplicates` a connection already here (same
 * parameters but name and secrets) is not imported: its notes and tabs go to the existing one.
 */
export const matchConnections = (
   current: ConnectionParams[],
   incoming: ConnectionParams[],
   ignoreDuplicates: boolean
): { uids: Map<string, string>; newConnections: ConnectionParams[] } => {
   const fingerprint = (connection: ConnectionParams) => {
      const c = { ...connection };
      delete c.uid;
      delete c.name;
      delete c.password;
      delete c.ask;
      delete c.key;
      delete c.cert;
      delete c.ca;
      delete c.sshKey;
      return JSON.stringify(c);
   };
   const existing = new Map<string, string>();
   if (ignoreDuplicates)
      for (const connection of current) existing.set(fingerprint(connection), connection.uid);

   const uids = new Map<string, string>();
   const newConnections: ConnectionParams[] = [];
   for (const connection of incoming) {
      const duplicateOf = existing.get(fingerprint(connection));
      if (duplicateOf) uids.set(connection.uid, duplicateOf);
      else {
         uids.set(connection.uid, connection.uid);
         newConnections.push(connection);
      }
   }
   return { uids, newConnections };
};
