import { detectClient, isUnsupportedVersion, resolveCustomizations } from 'common/customizations/resolve';
import { AiTabState } from 'common/interfaces/ai';
import {
   ClientCode,
   CollationInfos,
   ConnectionParams,
   EventInfos,
   FunctionInfos,
   RoutineInfos,
   SequenceInfos,
   ServerVersion,
   TableInfos,
   TriggerFunctionInfos,
   TriggerInfos,
   TypesGroup,
   UserTypeInfos
} from 'common/interfaces/antares';
import { AttachDatabaseParams, AttachedDatabase, AttachedSource } from 'common/interfaces/attachedDatabases';
import { ChartConfig, ResultView } from 'common/interfaces/charts';
import { Customizations } from 'common/interfaces/customizations';
import { SavedExtension } from 'common/interfaces/extensions';
import { TableFilterState } from 'common/interfaces/tableApis';
import { lostDatabases, resolveAttachedSource } from 'common/libs/attachedDatabases';
import { withConnectionString } from 'common/libs/connectionString';
import { pgTypeIdentifier } from 'common/libs/pgIdentifiers';
import { uidGen } from 'common/libs/uidGen';
import { featuresVersion } from 'common/libs/versionUtils';
import Store from 'electron-store';
import { defineStore } from 'pinia';

import { i18n } from '@/i18n';
import Connection from '@/ipc-api/Connection';
import Databases from '@/ipc-api/Databases';
import Schema from '@/ipc-api/Schema';
import Users from '@/ipc-api/Users';
import { addClosedTab, isEmptyQuery, isSameElement } from '@/libs/closedTabs';
import { parseExplorebarSearch } from '@/libs/explorebarSearch';
import { restoreTabs } from '@/libs/restoredTabs';
import { SavedComparison } from '@/libs/schemaComparison';
import {
   activeGroup,
   moveToGroup,
   normalizeGroups,
   selectInGroups,
   selectionAfterClose,
   TabGroup,
   tabGroup
} from '@/libs/tabGroups';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';

/** How long a connection waits for its extensions and attached databases: the others are added when they answer */
const ATTACH_WAIT = 5000;

/** Schemas being loaded by ensureSchemaLoaded, by `uid\0schema` */
const schemaLoads = new Map<string, Promise<void>>();

export interface WorkspaceTabTableState {
   filters?: TableFilterState;
   /** WHERE clauses of `filters`, built when they were applied */
   where?: string[];
   hiddenColumns?: string[];
}

export interface WorkspaceTab {
   uid: string;
   tab?: string;
   index?: number;
   selected?: boolean;
   type?: string;
   database?: string;
   schema?: string;
   elementName?: string;
   elementNewName?: string;
   /** Types of the parameters, for a routine with the name of others */
   overload?: string;
   elementType?: string;
   isChanged?: boolean;
   content?: string;
   autorun?: boolean;
   filePath?: string;
   /** Table data tabs: filters and hidden columns, restored with the tab */
   tableState?: WorkspaceTabTableState;
   /** Split editor: 1 for the tabs of the right group */
   group?: TabGroup;
   /** Query tab written by the AI agent (§9 of the AI spec) */
   ai?: AiTabState;
   /** Query tabs: chart of the result, restored with the tab. `null` in updates removes it */
   chart?: ChartConfig;
   /** Query tabs: whether the result shows as grid or chart */
   resultView?: ResultView;
   /** Schema comparison tabs: what is compared, restored with the tab. The result is read again */
   comparison?: SavedComparison;
}

export interface WorkspaceStructure {
   name: string;
   /** Schemas of another database, attached to the connected one: they can only be read, unless the engine has `editAttached` */
   attached?: AttachedDatabase;
   functions: FunctionInfos[];
   procedures: RoutineInfos[];
   schedulers: EventInfos[];
   tables: TableInfos[];
   triggers: TriggerInfos[];
   triggerFunctions: TriggerFunctionInfos[];
   userTypes?: UserTypeInfos[];
   sequences?: SequenceInfos[];
   size: number;
}

export interface Breadcrumb {
   function?: string;
   routine?: string;
   query?: string;
   scheduler?: string;
   schema?: string;
   table?: string;
   trigger?: string;
   triggerFunction?: string;
   userType?: string;
   sequence?: string;
   view?: string;
   materializedView?: string;
   /** With `function`, `triggerFunction` or `routine`: which one of those with its name */
   overload?: string;
}

export interface Workspace {
   uid: string;
   client?: ClientCode;
   database?: string;
   connectionStatus: 'connected' | 'connecting' | 'disconnected' | 'failed';
   /** Opened for something that needed it, not by the user, who has not been there yet */
   isOpenedByApp?: boolean;
   /** The active tab: with split groups the one of the active group */
   selectedTab: string;
   /** Split editor: the tab the other group was showing */
   inactiveGroupTab?: string;
   searchTerm: string;
   /** The search of the explorer is a regular expression, always a valid one */
   searchRegex?: boolean;
   tabs: WorkspaceTab[];
   structure: WorkspaceStructure[];
   /** Default collation of new schemas, tables and columns (engines with collations) */
   defaultCollation: string | null;
   collations: CollationInfos[];
   users: { host: string; name: string; password?: string }[];
   breadcrumbs: Breadcrumb;
   loadingElements: { name: string; schema: string; type: string }[];
   loadedSchemas: Set<string>;
   dataTypes?: { [key: string]: TypesGroup[] };
   indexTypes?: string[];
   customizations?: Customizations;
   version?: ServerVersion;
   engines?: Record<string, string | boolean | number>[];
}

const persistentStore = new Store({ name: 'tabs' });
/** Connections whose tabs have the database of the connection string, beside the tabs of each one */
const CONVERTED_DATABASES = 'convertedDatabases';
const tabIndex: Record<string, number> = {};

export const useWorkspacesStore = defineStore('workspaces', {
   state: () => ({
      workspaces: [] as Workspace[],
      selectedWorkspace: null as string,
      /** Tabs closed by the user in this session, by connection (never saved) */
      closedTabs: {} as Record<string, WorkspaceTab[]>,
      /** Databases being attached now */
      attaching: [] as { uid: string; name: string }[]
   }),
   getters: {
      getSelected: state => {
         if (!state.workspaces.length) return 'NEW';
         if (state.selectedWorkspace) return state.selectedWorkspace;
         const connectionsStore = useConnectionsStore();
         if (connectionsStore.lastConnections.length) {
            return [...connectionsStore.lastConnections].sort((a, b) => {
               if (a.time < b.time) return 1;
               else if (a.time > b.time) return -1;
               return 0;
            })[0].uid;
         }

         return state.workspaces[0].uid;
      },
      getWorkspace: state => (uid: string) => {
         return state.workspaces.find(workspace => workspace.uid === uid);
      },
      getWorkspaceTab (state) {
         return (tUid: string): WorkspaceTab => {
            if (!this.getSelected) return;
            const workspace = state.workspaces.find(workspace => workspace.uid === this.getSelected);
            if ('tabs' in workspace)
               return workspace.tabs.find(tab => tab.uid === tUid);
            return null;
         };
      },
      getConnected: state => {
         return state.workspaces
            .filter(workspace => workspace.connectionStatus === 'connected')
            .map(workspace => workspace.uid);
      },
      /** The attached database a schema belongs to, none for the schemas of the connected one */
      getAttachedDatabase: state => (uid: string, schema: string): AttachedDatabase | undefined => {
         return state.workspaces.find(workspace => workspace.uid === uid)?.structure.find(({ name }) => name === schema)?.attached;
      },
      /** The schema of an attached database that can't be changed */
      isReadOnlySchema: state => (uid: string, schema: string): boolean => {
         const workspace = (state.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         return !workspace?.customizations?.editAttached && !!workspace?.structure.find(({ name }) => name === schema)?.attached;
      },
      /** Databases saved with the connection that are not attached now */
      getDetachedDatabases: state => (uid: string): AttachedSource[] => {
         const structure = (state.workspaces as Workspace[]).find(workspace => workspace.uid === uid)?.structure ?? [];
         const saved: AttachedSource[] = useConnectionsStore().getConnectionByUid(uid)?.attached ?? [];
         return saved.filter(({ name }) => !structure.some(({ attached }) => attached?.name === name));
      },
      isAttaching: state => (uid: string, name: string) => state.attaching.some(database => database.uid === uid && database.name === name),
      getLoadedSchemas: state => (uid: string) => {
         return state.workspaces.find(workspace => workspace.uid === uid).loadedSchemas;
      },
      /** Parsed search of the explorer */
      getExplorebarSearch: state => (uid: string) => {
         const { searchTerm, searchRegex } = state.workspaces.find(workspace => workspace.uid === uid);
         return parseExplorebarSearch(searchTerm, searchRegex);
      },
      /** Data types of the engine plus the user-defined types of the loaded schemas, as written in the tables of `schema` */
      getDataTypes: state => (uid: string, schema: string): TypesGroup[] => {
         const workspace = state.workspaces.find(workspace => workspace.uid === uid);
         const dataTypes = (workspace.dataTypes || []) as unknown as TypesGroup[];
         const userTypes = workspace.structure
            .flatMap(_schema => (_schema.userTypes || []).map(type => pgTypeIdentifier(_schema.name, type.name, schema)))
            .sort((a, b) => Number(a.includes('.')) - Number(b.includes('.')) || a.localeCompare(b));

         if (!userTypes.length) return dataTypes;

         return [
            ...dataTypes,
            {
               group: 'user-defined',
               types: userTypes.map(name => ({ name, length: false, scale: false, collation: false, unsigned: false, zerofill: false }))
            }
         ];
      }
   },
   actions: {
      /** Closed tabs that can be opened again: the ones of the current database, as the open tabs */
      getClosedTabs (uid: string): WorkspaceTab[] {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const closed = (this.closedTabs as Record<string, WorkspaceTab[]>)[uid] || [];
         if (!workspace) return [];
         return closed.filter(tab => !isEmptyQuery(tab) &&
            (tab.type === 'query' || !workspace.customizations?.database || tab.database === workspace.database) &&
            !workspace.tabs.some(open => isSameElement(open, tab)));
      },
      /** Tabs saved for a connection (restored at its next connection) */
      getStoredTabs (uid: string): WorkspaceTab[] {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         if (workspace?.connectionStatus === 'connected') return JSON.parse(JSON.stringify(workspace.tabs));
         const stored = persistentStore.get(uid, []);
         return Array.isArray(stored) ? stored as WorkspaceTab[] : [];
      },
      /** Tabs of an imported .antares file: shown at the next connection, never over open ones */
      importStoredTabs (uid: string, tabs: WorkspaceTab[]) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         if (workspace?.connectionStatus === 'connected' || this.getStoredTabs(uid).length) return;
         persistentStore.set(uid, JSON.parse(JSON.stringify(tabs)));
      },
      selectWorkspace (uid: string) {
         if (!uid)
            this.selectedWorkspace = this.workspaces.length ? this.workspaces[0].uid : 'NEW';
         else
            this.selectedWorkspace = uid;

         const workspace = this.getWorkspace(uid);
         if (workspace?.isOpenedByApp) {
            workspace.isOpenedByApp = false;
            useConnectionsStore().updateLastConnection(uid);
         }
      },
      /** `isAutomatic`: not opened by the user, so it's not the last one used until they go to it */
      async connectWorkspace (connection: ConnectionParams & { connString?: string }, args?: {mode?: string; signal?: AbortSignal; isAutomatic?: boolean}) {
         const { database } = withConnectionString(connection);
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === connection.uid
            ? {
               ...workspace,
               structure: [] as WorkspaceStructure[],
               breadcrumbs: {},
               loadedSchemas: new Set(),
               // When switching database the workspace stays 'connected' and its tabs mounted: change the database
               // (which mounts the tabs of the new one) only once the new client exists in main, see below
               database: args?.mode === 'switch' ? workspace.database : database,
               connectionStatus: args?.mode === 'switch' ? 'connected' : 'connecting'
            }
            : workspace);

         const connectionsStore = useConnectionsStore();
         const notificationsStore = useNotificationsStore();
         const settingsStore = useSettingsStore();
         return new Promise((resolve, reject) => {
            const abortHandler = () => {
               this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === connection.uid
                  ? {
                     ...workspace,
                     structure: [] as WorkspaceStructure[],
                     breadcrumbs: {},
                     loadedSchemas: new Set(),
                     connectionStatus: 'disconnected'
                  }
                  : workspace);
               return reject(new Error('Connection aborted by user'));
            };

            args?.signal?.addEventListener('abort', abortHandler);

            (async () => {
               try {
                  const { status, response } = await Connection.connect(connection);

                  if (status === 'error') {
                     notificationsStore.addNotification({ status, message: response });
                     this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === connection.uid
                        ? {
                           ...workspace,
                           structure: [] as WorkspaceStructure[],
                           breadcrumbs: {},
                           loadedSchemas: new Set(),
                           connectionStatus: 'failed'
                        }
                        : workspace);

                     return reject(new Error(response));
                  }
                  else if (status === 'abort')
                     return reject(new Error('Connection aborted by user'));
                  else if (!this.getWorkspace(connection.uid)) {
                     // Connection deleted while connecting: close the client main has just opened
                     Connection.disconnect(connection.uid);
                     return resolve(false);
                  }
                  else {
                     // The last one is also the one selected when none was chosen
                     const isOpenedByApp = !!args?.isAutomatic && this.getSelected !== connection.uid;
                     this.getWorkspace(connection.uid).isOpenedByApp = isOpenedByApp;
                     if (!isOpenedByApp) connectionsStore.updateLastConnection(connection.uid);

                     const { status: versionStatus, response: versionResponse } = await Schema.getVersion(connection.uid);
                     let version: Workspace['version'] = null;

                     if (versionStatus === 'error')
                        notificationsStore.addNotification({ status: versionStatus, message: versionResponse });
                     else
                        version = versionResponse;

                     // A MySQL connection can point to MariaDB and vice versa: the server decides
                     const client = detectClient(connection.client, version);

                     if (client !== connection.client)
                        connectionsStore.editConnection({ ...connection, client });

                     // Unknown version: base customizations, without versioned overrides and types
                     const serverFeaturesVersion = featuresVersion(version);
                     const clientCustomizations = resolveCustomizations(client, serverFeaturesVersion);
                     const dataTypes = clientCustomizations.dataTypes;
                     const indexTypes = clientCustomizations.indexTypes;

                     if (isUnsupportedVersion(clientCustomizations, serverFeaturesVersion)) {
                        notificationsStore.addNotification({
                           status: 'warning',
                           message: i18n.global.t('connection.unsupportedServerVersion', {
                              name: version.name,
                              version: version.number,
                              minVersion: clientCustomizations.minSupportedVersion
                           })
                        });
                     }

                     if (clientCustomizations.extensions)
                        await this.loadSavedExtensions(connection.uid);

                     const structure = clientCustomizations.attachDatabases
                        ? await this.structureWithAttached(connection.uid, response)
                        : response;

                     if (args?.signal?.aborted || !this.getWorkspace(connection.uid)) { // While attaching
                        Connection.disconnect(connection.uid);
                        return resolve(false);
                     }

                     this._convertSavedDatabase(connection.uid);
                     const cachedTabs: WorkspaceTab[] = settingsStore.restoreTabs ? restoreTabs(persistentStore.get(connection.uid, []) as WorkspaceTab[]) : [];

                     if (cachedTabs.length) {
                        tabIndex[connection.uid] = cachedTabs.reduce((acc: number, curr) => {
                           if (curr.index > acc) acc = curr.index;
                           return acc;
                        }, null);
                     }

                     const selectedTab = cachedTabs.length
                        ? database
                           ? cachedTabs.filter(tab => tab.type === 'query' || tab.database === database)[0]?.uid
                           : cachedTabs[0].uid
                        : null;

                     this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === connection.uid
                        ? {
                           ...workspace,
                           client,
                           dataTypes,
                           indexTypes,
                           customizations: clientCustomizations,
                           database,
                           structure,
                           connectionStatus: 'connected',
                           tabs: cachedTabs,
                           selectedTab,
                           inactiveGroupTab: null as string,
                           version
                        }
                        : workspace);

                     args?.signal?.removeEventListener('abort', abortHandler);
                     this.refreshCollations(connection.uid);
                     this.refreshDefaultCollation(connection.uid);
                     this.refreshEngines(connection.uid);
                     this.refreshUsers(connection.uid);
                     resolve(true);
                  }
               }
               catch (err) {
                  notificationsStore.addNotification({ status: 'error', message: err.stack });
               }
            })();
         });
      },
      /**
       * Until 1.1.0-beta.3 the tabs and the favorites of a connection with a connection string had the database of its
       * form, and not the one they were really in: converted once, as later they can be of both
       */
      _convertSavedDatabase (uid: string) {
         const connectionsStore = useConnectionsStore();
         const connection = connectionsStore.getConnectionByUid(uid);
         const converted = persistentStore.get(CONVERTED_DATABASES, []) as string[];
         if (!connection?.connString || converted.includes(uid)) return;

         const { database } = withConnectionString(connection);
         const convert = <T extends { database?: string }>(items: T[]) =>
            items.map(item => (item.database || null) === (connection.database || null) ? { ...item, database } : item);

         if (database !== connection.database) {
            persistentStore.set(uid, convert(persistentStore.get(uid, []) as WorkspaceTab[]));
            if (connection.favorites?.length) connectionsStore.editConnection({ ...connection, favorites: convert(connection.favorites) });
         }
         persistentStore.set(CONVERTED_DATABASES, [...converted, uid]);
      },
      /** `sessionUid`: the open connection to load them in, if it's not the one of the workspace */
      async loadSavedExtensions (uid: string, sessionUid = uid) {
         const saved: SavedExtension[] = useConnectionsStore().getConnectionByUid(uid)?.extensions ?? [];
         if (!saved.length) return;

         // The code of third parties is downloaded only when the user asks for it
         const loading = Promise.all(saved.map(async ({ name, isCommunity }) => {
            const { status, response } = await Databases.loadExtension({ uid: sessionUid, name, isCommunity, canDownload: !isCommunity });
            if (status !== 'error' || this.getWorkspace(sessionUid)?.connectionStatus === 'disconnected') return;
            useNotificationsStore().addNotification({
               status: 'warning',
               message: `${i18n.global.t('database.extensionFailed', { name })} ${response}`
            });
         }));
         await Promise.race([loading, new Promise(resolve => setTimeout(resolve, ATTACH_WAIT))]);
      },
      /** Loads an extension, now and every time it connects: resolves to the error, if any */
      async addExtension ({ uid, extension }: { uid: string; extension: SavedExtension }): Promise<string | null> {
         const { status, response } = await Databases.loadExtension({ uid, ...extension, canDownload: true });
         if (status === 'error') return String(response);

         const connectionsStore = useConnectionsStore();
         const connection = connectionsStore.getConnectionByUid(uid);
         const saved: SavedExtension[] = connection.extensions ?? [];
         const loaded = response as SavedExtension;
         connectionsStore.editConnection({ ...connection, extensions: [...saved.filter(({ name }) => name !== loaded.name), loaded] });
         return null;
      },
      /** It stays loaded until the disconnection */
      removeExtension ({ uid, name }: { uid: string; name: string }) {
         const connectionsStore = useConnectionsStore();
         const connection = connectionsStore.getConnectionByUid(uid);
         connectionsStore.editConnection({ ...connection, extensions: connection.extensions.filter((extension: SavedExtension) => extension.name !== name) });
      },
      /** Attaches the databases saved with the connection, and returns the structure with their schemas */
      async structureWithAttached (uid: string, structure: WorkspaceStructure[]): Promise<WorkspaceStructure[]> {
         const saved = useConnectionsStore().getConnectionByUid(uid)?.attached ?? [];
         // Already there if the window was reloaded
         const missing = saved.filter((source: AttachedSource) => !structure.some(({ attached }) => attached?.name === source.name));
         if (!missing.length) return structure;

         const attaching = Promise.all(missing.map((source: AttachedSource) => this.attachSavedDatabase(uid, source))).then(() => true);
         const isDone = await Promise.race([attaching, new Promise<boolean>(resolve => setTimeout(() => resolve(false), ATTACH_WAIT))]);
         if (!isDone) {
            attaching.then(() => {
               if (this.getWorkspace(uid)?.connectionStatus === 'connected') this.refreshStructure(uid);
            });
            return structure;
         }

         const { status, response } = await Schema.getStructure({ uid, schemas: new Set() });
         return status === 'success' ? response : structure;
      },
      async runAttach (params: { uid: string } & AttachDatabaseParams) {
         const { uid, name } = params;
         this.attaching.push({ uid, name });
         try {
            return await Databases.attachDatabase(params);
         }
         finally {
            this.attaching = this.attaching.filter((database: { uid: string; name: string }) => database.uid !== uid || database.name !== name);
         }
      },
      async attachSavedDatabase (uid: string, source: AttachedSource) {
         const connectionsStore = useConnectionsStore();
         const params = resolveAttachedSource(source, connectionsStore.connections);
         const { status, response } = params
            ? await this.runAttach({ uid, ...params })
            : { status: 'error', response: i18n.global.t('database.attachedUnavailable') };
         if (status !== 'error') return;

         useNotificationsStore().addNotification({
            status: 'warning',
            message: `${i18n.global.t('database.attachFailed', { name: source.name })} ${response}`
         });
         // Its connection was deleted: it can't come back
         const connection = connectionsStore.getConnectionByUid(uid);
         if (connection && source.connection && !connectionsStore.getConnectionByUid(source.connection))
            connectionsStore.editConnection({ ...connection, attached: connection.attached.filter(({ name }: AttachedSource) => name !== source.name) });
      },
      /** Attaches a database to a connection, now and every time it connects: resolves to the error, if any */
      async attachDatabase ({ uid, source }: { uid: string; source: AttachedSource }): Promise<string | null> {
         const connectionsStore = useConnectionsStore();
         const params = resolveAttachedSource(source, connectionsStore.connections);
         if (!params) return i18n.global.t('database.attachedUnavailable');

         const { status, response } = await this.runAttach({ uid, ...params });
         if (status === 'error') return String(response);

         const connection = connectionsStore.getConnectionByUid(uid);
         const saved: AttachedSource[] = connection.attached ?? [];
         connectionsStore.editConnection({ ...connection, attached: [...saved.filter(({ name }) => name !== source.name), source] });
         await this.refreshStructure(uid);
         return null;
      },
      async detachDatabase ({ uid, name }: { uid: string; name: string }): Promise<string | null> {
         const { status, response } = await Databases.detachDatabase({ uid, name });
         if (status === 'error') return String(response);

         const connectionsStore = useConnectionsStore();
         const connection = connectionsStore.getConnectionByUid(uid);
         if (connection.attached?.some((source: AttachedSource) => source.name === name))
            connectionsStore.editConnection({ ...connection, attached: connection.attached.filter((source: AttachedSource) => source.name !== name) });

         // As for the elements that are deleted, their tabs are closed
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const schemas = workspace.structure.filter(({ attached }) => attached?.name === name).map(schema => schema.name);
         for (const { schema, elementName, elementType } of workspace.tabs.filter(tab => tab.type !== 'query' && schemas.includes(tab.schema)))
            this.removeTabs({ uid, schema, elementName, elementType });

         this.forgetAttached(uid, [name]);
         await this.refreshStructure(uid);
         return null;
      },
      /** Removes the schemas of databases not attached anymore */
      forgetAttached (uid: string, names: string[]) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         if (!workspace) return;
         const isGone = ({ attached }: WorkspaceStructure) => !!attached && names.includes(attached.name);

         for (const { name } of workspace.structure.filter(isGone)) {
            workspace.loadedSchemas.delete(name);
            if (workspace.breadcrumbs.schema === name) workspace.breadcrumbs = {};
         }
         workspace.structure = workspace.structure.filter(schema => !isGone(schema));
      },
      async refreshStructure (uid: string) {
         const notificationsStore = useNotificationsStore();

         try {
            const { status, response } = await Schema.getStructure({ uid, schemas: this.getLoadedSchemas(uid) });

            if (status === 'error')
               notificationsStore.addNotification({ status, message: response });
            else {
               const lost = lostDatabases(this.getWorkspace(uid)?.structure ?? [], response);
               if (lost.length) {
                  this.forgetAttached(uid, lost);
                  notificationsStore.addNotification({ status: 'warning', message: i18n.global.t('database.attachedLost', { name: lost.join(', ') }) });
               }

               this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
                  ? {
                     ...workspace,
                     structure: response
                  }
                  : workspace);
            }
         }
         catch (err) {
            notificationsStore.addNotification({ status: 'error', message: err.stack });
         }
      },
      /** Reloads the elements of a schema: resolves to false if they couldn't be read */
      async refreshSchema ({ uid, schema }: {uid: string; schema: string}): Promise<boolean> {
         const notificationsStore = useNotificationsStore();

         try {
            const { status, response } = await Schema.getStructure({ uid, schemas: new Set([schema]) });
            if (status === 'error') {
               notificationsStore.addNotification({ status, message: response });
               return false;
            }
            else {
               const schemaElements = (response as WorkspaceStructure[]).find(_schema => _schema.name === schema);
               if (lostDatabases(this.getWorkspace(uid)?.structure ?? [], response).length) {
                  await this.refreshStructure(uid);
                  if (!schemaElements) return false;
               }

               this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
                  if (workspace.uid === uid) {
                     const schemaIndex = workspace.structure.findIndex(s => s.name === schema);

                     if (schemaIndex !== -1)
                        workspace.structure[schemaIndex] = schemaElements;
                     else
                        workspace.structure.push(schemaElements);
                  }
                  return workspace;
               });
               return true;
            }
         }
         catch (err) {
            notificationsStore.addNotification({ status: 'error', message: err.stack });
            return false;
         }
      },
      /**
       * Loads the elements of a schema unless they are already known (the explorer loads a schema only when it is
       * opened): a view that lists the tables of a schema calls it first. Concurrent calls share the same request.
       */
      ensureSchemaLoaded ({ uid, schema }: {uid: string; schema: string}): Promise<void> {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         if (!workspace || !schema || workspace.loadedSchemas.has(schema)) return Promise.resolve();

         const key = `${uid}\u0000${schema}`;
         if (!schemaLoads.has(key)) {
            schemaLoads.set(key, this.refreshSchema({ uid, schema })
               .then((loaded: boolean) => {
                  if (loaded) (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid)?.loadedSchemas.add(schema);
               })
               .finally(() => schemaLoads.delete(key)));
         }

         return schemaLoads.get(key);
      },
      async refreshCollations (uid: string) {
         const notificationsStore = useNotificationsStore();

         try {
            const { status, response } = await Schema.getCollations(uid);
            if (status === 'error')
               notificationsStore.addNotification({ status, message: response });
            else {
               this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
                  ? {
                     ...workspace,
                     collations: response
                  }
                  : workspace);
            }
         }
         catch (err) {
            notificationsStore.addNotification({ status: 'error', message: err.stack });
         }
      },
      async refreshDefaultCollation (uid: string) {
         const notificationsStore = useNotificationsStore();

         try {
            const { status, response } = await Schema.getDefaultCollation(uid);
            if (status === 'error')
               notificationsStore.addNotification({ status, message: String(response) });
            else {
               this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
                  ? {
                     ...workspace,
                     defaultCollation: response
                  }
                  : workspace);
            }
         }
         catch (err) {
            notificationsStore.addNotification({ status: 'error', message: err.stack });
         }
      },
      async refreshEngines (uid: string) {
         const notificationsStore = useNotificationsStore();

         try {
            const { status, response } = await Schema.getEngines(uid);
            if (status === 'error')
               notificationsStore.addNotification({ status, message: response });
            else {
               this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
                  ? {
                     ...workspace,
                     engines: response
                  }
                  : workspace);
            }
         }
         catch (err) {
            notificationsStore.addNotification({ status: 'error', message: err.stack });
         }
      },
      async refreshUsers (uid: string) {
         const notificationsStore = useNotificationsStore();

         try {
            const { status, response } = await Users.getUsers(uid);
            if (status === 'error')
               notificationsStore.addNotification({ status, message: response });
            else {
               this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
                  ? {
                     ...workspace,
                     users: response
                  }
                  : workspace);
            }
         }
         catch (err) {
            notificationsStore.addNotification({ status: 'error', message: err.stack });
         }
      },
      removeConnected (uid: string) {
         Connection.disconnect(uid);
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               structure: [] as WorkspaceStructure[],
               breadcrumbs: {},
               loadedSchemas: new Set(),
               searchTerm: '',
               isOpenedByApp: false,
               connectionStatus: 'disconnected'
            }
            : workspace);

         this.selectTab({ uid, tab: 0 });
      },
      async switchConnection (connection: ConnectionParams & { connString?: string }) {
         await Connection.disconnect(connection.uid);
         return this.connectWorkspace({ ...connection, isDatabaseSwitched: true }, { mode: 'switch' });
      },
      addWorkspace (uid: string) {
         const workspace: Workspace = {
            uid,
            connectionStatus: 'disconnected',
            selectedTab: '0',
            searchTerm: '',
            tabs: [],
            structure: [],
            defaultCollation: null,
            collations: [],
            users: [],
            breadcrumbs: {},
            loadingElements: [],
            loadedSchemas: new Set()
         };

         this.workspaces.push(workspace);
      },
      /** Removes the workspace of a deleted connection, closing its connection in main if open, and its saved tabs */
      removeWorkspace (uid: string) {
         if (this.getWorkspace(uid)?.connectionStatus === 'connected')
            Connection.disconnect(uid);

         persistentStore.delete(uid);
         delete this.closedTabs[uid];

         this.workspaces = this.workspaces.filter((w: Workspace) => w.uid !== uid);
         if (uid === this.selectedWorkspace) this.selectedWorkspace = 'NEW';
      },
      changeBreadcrumbs (payload: Breadcrumb) {
         const breadcrumbsObj: Breadcrumb = {
            schema: null,
            table: null,
            trigger: null,
            triggerFunction: null,
            userType: null,
            sequence: null,
            routine: null,
            function: null,
            scheduler: null,
            view: null,
            materializedView: null,
            query: null,
            overload: null
         };

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === this.getSelected
            ? {
               ...workspace,
               breadcrumbs: { ...breadcrumbsObj, ...payload }
            }
            : workspace);
      },
      addLoadedSchema (schema: string) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === this.getSelected)
               workspace.loadedSchemas.add(schema);
            return workspace;
         });
      },
      addLoadingElement (element: { name: string; schema: string; type: string }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === this.getSelected)
               workspace.loadingElements.push(element);
            return workspace;
         });
      },
      removeLoadingElement (element: { name: string; schema: string; type: string }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === this.getSelected) {
               const loadingElements = workspace.loadingElements.filter(el =>
                  el.schema !== element.schema &&
                  el.name !== element.name &&
                  el.type !== element.type
               );

               workspace = { ...workspace, loadingElements };
            }
            return workspace;
         });
      },
      setSearchTerm (term: string, uid: string = this.getSelected, isRegex = false) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               searchTerm: term,
               searchRegex: isRegex
            }
            : workspace);
      },
      setDatabase (databaseName: string) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === this.getSelected
            ? {
               ...workspace,
               database: databaseName
            }
            : workspace);
      },
      _addTab ({ uid, tab, content, type, autorun, schema, database, elementName, elementType, overload, filePath, chart }: WorkspaceTab) {
         if (type === 'query')
            tabIndex[uid] = tabIndex[uid] ? ++tabIndex[uid] : 1;

         const newTab: WorkspaceTab = {
            uid: tab,
            index: type === 'query' ? tabIndex[uid] : null,
            selected: false,
            type,
            database,
            schema,
            elementName,
            elementType,
            ...(overload === undefined ? {} : { overload }),
            content: content || '',
            autorun: !!autorun,
            filePath: filePath || '',
            // A saved query with a chart shows it as soon as it runs
            ...(chart ? { chart, resultView: 'chart' as const } : {})
         };

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === uid) {
               // New tabs open in the group of the active tab
               if (activeGroup(workspace.tabs, workspace.selectedTab) === 1) newTab.group = 1;

               return {
                  ...workspace,
                  tabs: [...workspace.tabs, newTab]
               };
            }
            else
               return workspace;
         });

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      _replaceTab ({ uid, tab: tUid, type, database, schema, content, elementName, elementType, overload, filePath, chart }: WorkspaceTab) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === uid) {
               return {
                  ...workspace,
                  tabs: workspace.tabs.map(tab => {
                     if (tab.uid === tUid) {
                        // Filters and hidden columns belong to the element shown: a temp tab reused for another one starts clean
                        const isSameElement = tab.elementName === elementName && tab.schema === schema;
                        return {
                           ...tab,
                           ...(isSameElement ? {} : { tableState: undefined }),
                           type,
                           ...(database !== undefined ? { database } : {}),
                           schema,
                           content,
                           elementName,
                           elementType,
                           overload,
                           filePath,
                           // `undefined` is not saved: a null chart leaves the stored tab without one
                           ...(chart !== undefined ? { chart: chart ?? undefined, resultView: chart ? 'chart' as const : 'grid' as const } : {})
                        };
                     }

                     return tab;
                  })
               };
            }
            else
               return workspace;
         });

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      newTab ({ uid, content, type, autorun, schema, elementName, elementType, overload, filePath, chart }: WorkspaceTab) {
         let tabUid;
         const workspaceTabs = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);

         switch (type) {
            case 'new-table':
            case 'new-view':
            case 'new-materialized-view':
            case 'new-trigger':
            case 'new-trigger-function':
            case 'new-function':
            case 'new-routine':
            case 'new-scheduler':
            case 'new-user-type':
            case 'new-sequence':
               tabUid = uidGen('T');
               this._addTab({
                  uid,
                  tab: tabUid,
                  content,
                  type,
                  autorun,
                  database: workspaceTabs.database,
                  schema,
                  elementName,
                  elementType,
                  filePath
               });
               break;
            case 'temp-data':
            case 'temp-trigger-props':
            case 'temp-trigger-function-props':
            case 'temp-function-props':
            case 'temp-routine-props':
            case 'temp-scheduler-props':
            case 'temp-user-type-props':
            case 'temp-sequence-props': {
               const existentTab = workspaceTabs
                  ? workspaceTabs.tabs.find(tab =>
                     tab.schema === schema &&
                     tab.elementName === elementName &&
                     tab.elementType === elementType &&
                     tab.overload === overload &&
                     tab.database === workspaceTabs.database &&
                     [type, type.replace('temp-', '')].includes(tab.type))
                  : false;

               if (existentTab) { // if tab exists
                  tabUid = existentTab.uid;
               }
               else {
                  // Only the temp tab of the current database: the ones of the other databases are hidden, and
                  // reusing one would load this element in a tab bound to another database.
                  // With split groups each group has its own temp tab: the active group's one is reused
                  const group = workspaceTabs ? activeGroup(workspaceTabs.tabs, workspaceTabs.selectedTab) : 0;
                  const tempTabs = workspaceTabs
                     ? workspaceTabs.tabs.filter(tab => tab.type.includes('temp-') &&
                        tabGroup(tab) === group &&
                        (!workspaceTabs.customizations?.database || tab.database === workspaceTabs.database))
                     : false;

                  if (tempTabs && tempTabs.length) { // if temp tab already opened
                     for (const tab of tempTabs) {
                        if (tab.isChanged) {
                           this._replaceTab({ // make permanent a temp table with unsaved changes
                              uid,
                              tab: tab.uid,
                              type: tab.type.replace('temp-', ''),
                              schema: tab.schema,
                              elementName: tab.elementName,
                              elementType: tab.elementType,
                              overload: tab.overload,
                              filePath: tab.filePath
                           });

                           tabUid = uidGen('T');
                           this._addTab({
                              uid,
                              tab: tabUid,
                              content,
                              type,
                              autorun,
                              database: workspaceTabs.database,
                              schema,
                              elementName,
                              elementType,
                              overload,
                              filePath
                           });
                        }
                        else {
                           this._replaceTab({
                              uid,
                              tab: tab.uid,
                              type,
                              schema,
                              elementName,
                              elementType,
                              overload,
                              filePath
                           });
                           tabUid = tab.uid;
                        }
                     }
                  }
                  else {
                     tabUid = uidGen('T');
                     this._addTab({
                        uid,
                        tab: tabUid,
                        content,
                        type,
                        autorun,
                        database: workspaceTabs.database,
                        schema,
                        elementName,
                        elementType,
                        overload,
                        filePath
                     });
                  }
               }
            }
               break;
            case 'data':
            case 'table-props':
            case 'view-props':
            case 'materialized-view-props':
            case 'trigger-props':
            case 'trigger-function-props':
            case 'function-props':
            case 'routine-props':
            case 'scheduler-props':
            case 'user-type-props':
            case 'sequence-props':
            case 'schema-diagram':
            case 'schema-diff': {
               const existentTab = workspaceTabs
                  ? workspaceTabs.tabs.find(tab =>
                     tab.schema === schema &&
                     tab.elementName === elementName &&
                     tab.elementType === elementType &&
                     tab.overload === overload &&
                     tab.database === workspaceTabs.database &&
                     [`temp-${type}`, type].includes(tab.type))
                  : false;

               if (existentTab) {
                  this._replaceTab({ uid,
                     tab: existentTab.uid,
                     type,
                     database: workspaceTabs.database,
                     schema,
                     elementName,
                     elementType,
                     overload,
                     filePath
                  });
                  tabUid = existentTab.uid;
               }
               else {
                  tabUid = uidGen('T');
                  this._addTab({ uid,
                     tab: tabUid,
                     content,
                     type,
                     autorun,
                     database: workspaceTabs.database,
                     schema,
                     elementName,
                     elementType,
                     overload,
                     filePath
                  });
               }
            }
               break;
            default:
               tabUid = uidGen('T');
               this._addTab({ uid,
                  tab: tabUid,
                  content,
                  type,
                  autorun,
                  database: workspaceTabs.database,
                  schema,
                  elementName,
                  elementType,
                  filePath,
                  chart
               });
               break;
         }

         this.selectTab({ uid, tab: tabUid });
      },
      /** After closing tabs: selects another one if the active tab is gone (`closedGroup`: the group it was in) */
      checkSelectedTabExists (uid: string, closedGroup: TabGroup = 0) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const isSelectedExistent = workspace
            ? workspace.tabs.some(tab => tab.uid === workspace.selectedTab)
            : false;

         if (!isSelectedExistent && workspace.tabs.length) {
            const tabs = workspace.customizations?.database
               ? workspace.tabs.filter(tab => tab.type === 'query' || tab.database === workspace.database)
               : workspace.tabs;
            const next = selectionAfterClose(tabs, workspace, closedGroup);
            if (next) this.selectTab({ uid, tab: next });
         }
      },
      updateTabTableState ({ uid, tab: tUid, tableState }: { uid: string; tab: string; tableState: WorkspaceTabTableState }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               tabs: workspace.tabs.map(tab => tab.uid === tUid ? { ...tab, tableState } : tab)
            }
            : workspace);

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      /** Chart and result view of a query tab: only the values given change, a null chart removes it */
      updateTabChart ({ uid, tab: tUid, chart, resultView }: { uid: string; tab: string; chart?: ChartConfig | null; resultView?: ResultView }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               tabs: workspace.tabs.map(tab => tab.uid === tUid
                  ? {
                     ...tab,
                     ...(chart !== undefined ? { chart: chart ?? undefined } : {}),
                     ...(resultView !== undefined ? { resultView } : {})
                  }
                  : tab)
            }
            : workspace);

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      updateTabComparison ({ uid, tab: tUid, comparison }: { uid: string; tab: string; comparison: SavedComparison }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               tabs: workspace.tabs.map(tab => tab.uid === tUid ? { ...tab, comparison } : tab)
            }
            : workspace);

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      /** Opens a query tab written by the AI agent and selects it */
      newAiQueryTab ({ uid, content, ai }: { uid: string; content: string; ai: AiTabState }): string {
         const tabUid = uidGen('T');
         const workspace = (this.workspaces as Workspace[]).find(w => w.uid === uid);
         this._addTab({ uid, tab: tabUid, content, type: 'query', database: workspace?.database, schema: workspace?.breadcrumbs?.schema });
         this.setTabAi({ uid, tab: tabUid, ai });
         this.selectTab({ uid, tab: tabUid });
         return tabUid;
      },
      /** Merges `ai` into the AI state of a tab */
      setTabAi ({ uid, tab: tUid, ai }: { uid: string; tab: string; ai: Partial<AiTabState> }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               tabs: workspace.tabs.map(tab => tab.uid === tUid ? { ...tab, ai: { ...tab.ai, ...ai } as AiTabState } : tab)
            }
            : workspace);

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      /** Gives the AI agent access to a query tab, or revokes it: the tab then is an ordinary query tab again */
      setTabAccess ({ uid, tab: tUid, access }: { uid: string; tab: string; access: boolean }) {
         if (access) {
            this.setTabAi({ uid, tab: tUid, ai: { access } });
            return;
         }
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? {
               ...workspace,
               // `undefined` is not saved: the stored tab has no AI state left
               tabs: workspace.tabs.map(tab => tab.uid === tUid ? { ...tab, ai: undefined } : tab)
            }
            : workspace);

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      updateTabContent ({ uid, tab, type, schema, content, elementName, filePath, chart }: WorkspaceTab) {
         this._replaceTab({ uid, tab, type, schema, content, elementName, filePath, chart });

         // The editor saves the text a moment later: the last keys before closing a tab arrive when it is closed
         if (this.closedTabs[uid]) {
            this.closedTabs[uid] = (this.closedTabs[uid] as WorkspaceTab[]).map(closed => closed.uid === tab
               ? { ...closed, schema, content, elementName, filePath }
               : closed);
         }
      },
      /** `overload` is the one of the old name, `newOverload` of the new one: only the tabs of that routine change */
      renameTabs ({ uid, schema, elementName, elementNewName, elementType, overload, newOverload }: WorkspaceTab & { newOverload?: string }) {
         if (elementType === 'procedure') elementType = 'routine';
         // A table, a procedure and a function can have the same name
         const isRoutine = ['routine', 'function', 'triggerFunction'].includes(elementType);
         const renamed = (tab: WorkspaceTab): WorkspaceTab =>
            tab.type !== 'query' && tab.elementName === elementName && tab.schema === schema && (!isRoutine || (tab.elementType === elementType && tab.overload === overload))
               ? { ...tab, elementName: elementNewName, overload: newOverload }
               : tab;

         if (this.closedTabs[uid])
            this.closedTabs[uid] = (this.closedTabs[uid] as WorkspaceTab[]).map(renamed);

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? { ...workspace, tabs: workspace.tabs.map(renamed) }
            : workspace);

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      /** Closes a tab as the user asked: it can be opened again. `removeTab` is for the tabs with nothing left to show */
      closeTab ({ uid, tab: tUid }: {uid: string; tab: string}) {
         const tab = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid)?.tabs.find(tab => tab.uid === tUid);
         if (!tab) return;
         this.closedTabs[uid] = addClosedTab((this.closedTabs[uid] || []) as WorkspaceTab[], tab);
         this.removeTab({ uid, tab: tUid });
      },
      /** Opens a closed tab again, the last one without `tab`, in `group` or in the group in use */
      reopenTab ({ uid, tab: tUid, group }: {uid: string; tab?: string; group?: TabGroup}) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const closed: WorkspaceTab[] = this.getClosedTabs(uid);
         const reopened = tUid ? closed.find(tab => tab.uid === tUid) : closed[0];
         if (!reopened) return;

         this.closedTabs[uid] = (this.closedTabs[uid] as WorkspaceTab[]).filter(tab => tab.uid !== reopened.uid);

         // A new uid: in main the old one can still be closing its connection
         const tab: WorkspaceTab = { ...reopened, uid: uidGen('T') };
         if ((group ?? activeGroup(workspace.tabs, workspace.selectedTab)) === 1) tab.group = 1;
         const tabs = normalizeGroups([...workspace.tabs, tab]);

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid ? { ...workspace, tabs } : workspace);
         persistentStore.set(uid, tabs);
         this.selectTab({ uid, tab: tab.uid });
      },
      removeTab ({ uid, tab: tUid }: {uid: string; tab: string}) {
         let closedGroup: TabGroup = 0;
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === uid) {
               closedGroup = tabGroup(workspace.tabs.find(tab => tab.uid === tUid));
               return {
                  ...workspace,
                  tabs: normalizeGroups(workspace.tabs.filter(tab => tab.uid !== tUid))
               };
            }
            else
               return workspace;
         });

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
         this.checkSelectedTabExists(uid, closedGroup);
      },
      removeTabs ({ uid, schema, elementName, elementType, overload }: WorkspaceTab) { // Multiple tabs based on schema and element name
         if (elementType === 'procedure') elementType = 'routine'; // TODO: pass directly "routine"

         // The element is gone: its closed tabs too
         if (this.closedTabs[uid]) {
            this.closedTabs[uid] = (this.closedTabs[uid] as WorkspaceTab[]).filter(tab =>
               tab.schema !== schema ||
               tab.elementName !== elementName ||
               tab.elementType !== elementType ||
               tab.overload !== overload);
         }

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === uid) {
               return {
                  ...workspace,
                  tabs: normalizeGroups(workspace.tabs.filter(tab =>
                     tab.schema !== schema ||
                     tab.elementName !== elementName ||
                     tab.elementType !== elementType ||
                     tab.overload !== overload
                  ))
               };
            }
            else
               return workspace;
         });

         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
         this.checkSelectedTabExists(uid);
      },
      selectTab ({ uid, tab }: {uid: string; tab: string}) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? { ...workspace, ...selectInGroups(workspace.tabs, workspace, tab) }
            : workspace
         );
      },
      /** Tabs of the active group, the ones next/previous tab and tab N shortcuts cycle through */
      getActiveGroupTabs (uid: string): WorkspaceTab[] {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const group = activeGroup(workspace.tabs, workspace.selectedTab);
         return workspace.tabs.filter(tab => tabGroup(tab) === group);
      },
      selectNextTab ({ uid }: {uid: string }) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const tabs: WorkspaceTab[] = this.getActiveGroupTabs(uid);
         if (!tabs.length) return;

         let newIndex = tabs.findIndex(tab => tab.selected || tab.uid === workspace.selectedTab) + 1;

         if (newIndex > tabs.length -1)
            newIndex = 0;

         this.selectTab({ uid, tab: tabs[newIndex].uid });
      },
      selectPrevTab ({ uid }: {uid: string }) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const tabs: WorkspaceTab[] = this.getActiveGroupTabs(uid);
         if (!tabs.length) return;

         let newIndex = tabs.findIndex(tab => tab.selected || tab.uid === workspace.selectedTab) - 1;

         if (newIndex < 0)
            newIndex = tabs.length -1;

         this.selectTab({ uid, tab: tabs[newIndex].uid });
      },
      updateTabs ({ uid, tabs }: {uid: string; tabs: WorkspaceTab[]}) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? { ...workspace, tabs }
            : workspace
         );
         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      /**
       * New order of a group's tab bar (drag and drop). A tab dropped there from the other group
       * moves to this group and becomes the active tab
       */
      updateGroupTabs ({ uid, group, tabs }: {uid: string; group: TabGroup; tabs: WorkspaceTab[]}) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const listed = new Set(tabs.map(tab => tab.uid));
         const current = new Map(workspace.tabs.map(tab => [tab.uid, tab]));
         const arrived = tabs.find(tab => tabGroup(current.get(tab.uid)) !== group);

         // Tabs keep their current data: the list only gives the order
         const ordered = tabs.filter(tab => current.has(tab.uid)).map(tab => {
            const { group: _old, ...rest } = current.get(tab.uid); // eslint-disable-line @typescript-eslint/no-unused-vars
            return group === 1 ? { ...rest, group } : rest;
         });
         const others = workspace.tabs.filter(tab => !listed.has(tab.uid));
         const nextTabs = normalizeGroups([...ordered, ...others]);
         const selection = arrived // Same selection rules of a move from the context menu
            ? moveToGroup(workspace.tabs, workspace, arrived.uid, group).selection
            : { selectedTab: workspace.selectedTab, inactiveGroupTab: workspace.inactiveGroupTab };

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? { ...workspace, tabs: nextTabs, ...selection }
            : workspace
         );
         persistentStore.set(uid, nextTabs);
      },
      /** Moves a tab to the other group (splitting the workspace if it was not) and activates it */
      moveTabToGroup ({ uid, tab, group }: {uid: string; tab: string; group: TabGroup}) {
         const workspace = (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid);
         const moved = moveToGroup(workspace.tabs, workspace, tab, group);

         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? { ...workspace, tabs: moved.tabs, ...moved.selection }
            : workspace
         );
         persistentStore.set(uid, moved.tabs);
      },
      /** Closes the split: all the tabs in a single group */
      joinTabGroups ({ uid }: {uid: string}) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => workspace.uid === uid
            ? { ...workspace, tabs: workspace.tabs.map(({ group, ...tab }) => tab), inactiveGroupTab: null as string } // eslint-disable-line @typescript-eslint/no-unused-vars
            : workspace
         );
         persistentStore.set(uid, (this.workspaces as Workspace[]).find(workspace => workspace.uid === uid).tabs);
      },
      setUnsavedChanges ({ uid, tUid, isChanged }: { uid: string; tUid: string; isChanged: boolean }) {
         this.workspaces = (this.workspaces as Workspace[]).map(workspace => {
            if (workspace.uid === uid) {
               return {
                  ...workspace,
                  tabs: workspace.tabs.map(tab => {
                     if (tab.uid === tUid)
                        return { ...tab, isChanged };

                     return tab;
                  })
               };
            }
            else
               return workspace;
         });
      }
   }
});
