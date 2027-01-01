<template>
   <div class="column col-auto p-relative">
      <div ref="resizer" class="workspace-explorebar-resizer" />
      <div
         ref="explorebar"
         class="workspace-explorebar column"
         :style="{width: localWidth ? localWidth+'px' : ''}"
         tabindex="0"
         @keypress="explorebarSearch"
         @keydown="explorebarSearch"
      >
         <div class="workspace-explorebar-header">
            <div
               v-if="customizations.database && databases.length"
               class="workspace-explorebar-database-switch"
               :title="t('database.switchDatabase')"
            >
               <BaseSelect
                  :model-value="selectedDatabase"
                  :options="databases"
                  class="form-select select-sm text-bold my-0"
                  @keypress.stop=""
                  @keydown.stop=""
                  @update:model-value="chooseDatabase"
               />
            </div>
            <span v-else class="workspace-explorebar-title">{{ connectionName }}</span>
            <span v-if="workspace.connectionStatus === 'connected'" class="workspace-explorebar-tools">
               <div :title="t('database.createNewSchema')">
                  <BaseIcon
                     v-if="customizations.schemas"
                     v-button="t('database.createNewSchema')"
                     icon-name="database+plus"
                     :size="18"
                     class="c-hand mr-2"
                     @click="showNewDBModal"
                  />
               </div>
               <div v-if="customizations.dataFiles" :title="t('database.openDataFile')">
                  <BaseIcon
                     v-button="t('database.openDataFile')"
                     icon-name="file-text+arrow"
                     :size="18"
                     class="c-hand mr-2"
                     @click="emit('open-data-file')"
                  />
               </div>
               <div v-if="hasTools" class="dropdown tools-dropdown">
                  <a
                     class="dropdown-toggle c-hand mr-2"
                     tabindex="0"
                     role="button"
                     aria-haspopup="menu"
                     :title="t('general.tools')"
                     :aria-label="t('general.tools')"
                  >
                     <BaseIcon icon-name="tools" :size="18" />
                  </a>
                  <ul class="menu text-left" role="menu">
                     <li v-if="canAddDatabase" class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="isNewDatabaseModal = true"
                        >
                           <BaseIcon
                              icon-name="server+plus"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.createNewDatabase') }}…</span>
                        </a>
                     </li>
                     <li v-if="customizations.usersManagement" class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="emit('show-users')"
                        >
                           <BaseIcon
                              icon-name="users"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.manageUsers') }}</span>
                        </a>
                     </li>
                     <li v-if="customizations.attachDatabases" class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="emit('show-attached-databases')"
                        >
                           <BaseIcon
                              icon-name="link"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.attachedDatabases') }}</span>
                        </a>
                     </li>
                     <li v-if="customizations.extensions" class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="emit('show-extensions')"
                        >
                           <BaseIcon
                              icon-name="puzzle"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.extensions') }}</span>
                        </a>
                     </li>
                     <li v-if="customizations.processesList" class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="emit('show-processes')"
                        >
                           <BaseIcon
                              icon-name="chip"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.processesList') }}</span>
                        </a>
                     </li>
                     <li v-if="canImport" class="menu-item">
                        <a
                           v-button
                           v-tooltip="{ content: importBusy, disabled: !importBusy, placement: 'right' }"
                           role="menuitem"
                           tabindex="-1"
                           class="p-vcentered"
                           :class="importBusy ? 'is-busy' : 'c-hand'"
                           :aria-disabled="importBusy ? 'true' : undefined"
                           @click="importBusy || importSchema()"
                        >
                           <BaseIcon
                              icon-name="database+down"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.importSqlFile') }}</span>
                        </a>
                     </li>
                     <li class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="toggleConsole"
                        >
                           <BaseIcon
                              icon-name="terminal"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('application.console') }}</span>
                        </a>
                     </li>
                     <li v-if="customizations.variables" class="menu-item">
                        <a
                           v-button
                           role="menuitem"
                           tabindex="-1"
                           class="c-hand p-vcentered"
                           @click="emit('show-variables')"
                        >
                           <BaseIcon
                              icon-name="shapes"
                              :size="18"
                              class="mr-1"
                           />
                           <span>{{ t('database.variables') }}</span>
                        </a>
                     </li>
                  </ul>
               </div>
               <div :title="t('general.refresh')">
                  <BaseIcon
                     v-button="t('general.refresh')"
                     icon-name="refresh"
                     :size="18"
                     class="c-hand mr-2"
                     :class="{'rotate':isRefreshing}"
                     @click="refresh"
                  />
               </div>
               <div :title="t('connection.disconnect')">
                  <BaseIcon
                     v-button="t('connection.disconnect')"
                     icon-name="power"
                     :size="18"
                     class="c-hand"
                     @click="disconnect"
                  />
               </div>
            </span>
         </div>
         <div class="workspace-explorebar-search">
            <div v-if="workspace.connectionStatus === 'connected'" class="has-icon-right">
               <input
                  ref="searchInput"
                  v-model="searchTerm"
                  class="form-input input-sm"
                  :class="{'is-error': isSearchInvalid}"
                  type="text"
                  :aria-label="t('database.searchSchemasAndElements')"
                  :aria-invalid="isSearchInvalid"
                  :placeholder="t('database.searchSchemasAndElements')"
                  :title="searchHint"
               >
               <button
                  type="button"
                  class="search-regex"
                  :class="{'active': searchRegex}"
                  :title="t('database.useRegularExpression')"
                  :aria-label="t('database.useRegularExpression')"
                  :aria-pressed="searchRegex"
                  @mousedown.prevent
                  @click="searchRegex = !searchRegex"
               >
                  <span dir="ltr">.*</span>
               </button>
               <BaseIcon
                  v-if="!searchTerm"
                  class="form-icon"
                  icon-name="search"
                  :size="18"
               />
               <BaseIcon
                  v-else
                  v-button="t('general.clear')"
                  class="form-icon c-hand pr-1"
                  icon-name="backspace"
                  :size="18"
                  @click="searchTerm = ''"
               />
            </div>
         </div>
         <div
            ref="explorebarBody"
            class="workspace-explorebar-body"
            :aria-label="t('application.databaseExplorer')"
            role="tree"
            @click="focusExplorebar"
         >
            <WorkspaceExploreBarFavorites
               v-if="favorites.length"
               :uid="connection.uid"
               :favorites="favorites"
               :search="search"
               :several-schemas="workspace.structure.length > 1"
               @show-table-context="openTableContext"
            />
            <WorkspaceExploreBarSchema
               v-for="db of filteredSchemas"
               :key="db.name"
               ref="schema"
               :database="db"
               :connection="connection"
               @show-schema-context="openSchemaContext"
               @show-table-context="openTableContext"
               @show-misc-context="openMiscContext"
               @show-misc-folder-context="openMiscFolderContext"
            />
            <WorkspaceExploreBarDetached
               v-for="source of detachedDatabases"
               :key="source.name"
               :uid="connection.uid"
               :source="source"
            />
         </div>
      </div>
      <ModalNewSchema
         v-if="isNewDBModal"
         @close="hideNewDBModal"
         @reload="refresh"
      />
      <ModalNewDatabase
         v-if="isNewDatabaseModal"
         :uid="connection.uid"
         @close="isNewDatabaseModal = false"
         @created="onDatabaseCreated"
      />
      <ConfirmModal
         v-if="databaseToConfirm"
         :confirm-text="t('database.switchAnyway')"
         :disable-autofocus="true"
         @confirm="switchDatabase(databaseToConfirm)"
         @hide="databaseToConfirm = null"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning"
                  :size="24"
               /> {{ t('database.switchDatabase') }}
            </div>
         </template>
         <template #body>
            <p>{{ t('database.switchDatabaseTransactions', { database: databaseToConfirm }) }}</p>
         </template>
      </ConfirmModal>
      <ModalTableFromFile
         v-if="tableFile"
         :uid="connection.uid"
         :schema="tableFile.schema"
         :file="tableFile.path"
         @close="tableFile = null"
         @created="onTableFromFile"
      />
      <DatabaseContext
         v-if="isDatabaseContext"
         :selected-schema="selectedSchema"
         :context-event="databaseContextEvent"
         @close-context="closeDatabaseContext"
         @open-create-table-tab="openCreateElementTab('table')"
         @create-table-from-file="createTableFromFile()"
         @open-create-view-tab="openCreateElementTab('view')"
         @open-create-materialized-view-tab="openCreateElementTab('materialized-view')"
         @open-create-trigger-tab="openCreateElementTab('trigger')"
         @open-create-routine-tab="openCreateElementTab('routine')"
         @open-create-function-tab="openCreateElementTab('function')"
         @open-create-trigger-function-tab="openCreateElementTab('trigger-function')"
         @open-create-scheduler-tab="openCreateElementTab('scheduler')"
         @open-create-user-type-tab="openCreateElementTab('user-type')"
         @open-create-sequence-tab="openCreateElementTab('sequence')"
         @open-schema-diagram-tab="openSchemaDiagramTab()"
         @open-schema-comparison-tab="openSchemaComparisonTab()"
         @import-schema="importSchema(selectedSchema)"
      />
      <TableContext
         v-if="isTableContext"
         :selected-schema="selectedSchema"
         :selected-table="selectedTable"
         :context-event="tableContextEvent"
         @delete-table="deleteTable"
         @duplicate-table="duplicateTable"
         @close-context="closeTableContext"
      />
      <MiscContext
         v-if="isMiscContext"
         :selected-misc="selectedMisc"
         :selected-schema="selectedSchema"
         :context-event="miscContextEvent"
         @close-context="closeMiscContext"
         @reload="refresh"
      />
      <MiscFolderContext
         v-if="isMiscFolderContext"
         :selected-misc="selectedMisc"
         :selected-schema="selectedSchema"
         :context-event="miscContextEvent"
         @open-create-view-tab="openCreateElementTab('view')"
         @open-create-materialized-view-tab="openCreateElementTab('materialized-view')"
         @open-create-trigger-tab="openCreateElementTab('trigger')"
         @open-create-trigger-function-tab="openCreateElementTab('trigger-function')"
         @open-create-routine-tab="openCreateElementTab('routine')"
         @open-create-function-tab="openCreateElementTab('function')"
         @open-create-scheduler-tab="openCreateElementTab('scheduler')"
         @open-create-user-type-tab="openCreateElementTab('user-type')"
         @open-create-sequence-tab="openCreateElementTab('sequence')"
         @close-context="closeMiscFolderContext"
         @reload="refresh"
      />
   </div>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { withConnectionString } from 'common/libs/connectionString';
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { Component, computed, nextTick, onBeforeUnmount, onMounted, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalNewDatabase from '@/components/ModalNewDatabase.vue';
import ModalNewSchema from '@/components/ModalNewSchema.vue';
import ModalTableFromFile from '@/components/ModalTableFromFile.vue';
import WorkspaceExploreBarDetached from '@/components/WorkspaceExploreBarDetached.vue';
import WorkspaceExploreBarFavorites from '@/components/WorkspaceExploreBarFavorites.vue';
import MiscContext from '@/components/WorkspaceExploreBarMiscContext.vue';
import MiscFolderContext from '@/components/WorkspaceExploreBarMiscFolderContext.vue';
import WorkspaceExploreBarSchema from '@/components/WorkspaceExploreBarSchema.vue';
import DatabaseContext from '@/components/WorkspaceExploreBarSchemaContext.vue';
import TableContext from '@/components/WorkspaceExploreBarTableContext.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { useDataFiles } from '@/composables/useDataFiles';
import { useTreeNavigation } from '@/composables/useTreeNavigation';
import Application from '@/ipc-api/Application';
import Databases from '@/ipc-api/Databases';
import Schema from '@/ipc-api/Schema';
import Tables from '@/ipc-api/Tables';
import Views from '@/ipc-api/Views';
import { announce } from '@/libs/a11y/announce';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { CREATABLE_ELEMENTS } from '@/libs/commandPalette/items';
import { isSchemaVisible, isValidExplorebarSearch, schemaNameMatches } from '@/libs/explorebarSearch';
import { shownFavorites } from '@/libs/favoriteTables';
import { SQL_FILES } from '@/libs/importTarget';
import { getExplorebarWidth } from '@/libs/resizePanels';
import { useConnectionsStore } from '@/stores/connections';
import { useConsoleStore } from '@/stores/console';
import { useNotificationsStore } from '@/stores/notifications';
import { useSchemaExportStore } from '@/stores/schemaExport';
import { useSettingsStore } from '@/stores/settings';
import { onTaskEnded, useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   connection: Object as Prop<ConnectionParams>,
   isSelected: Boolean
});

/** The modals of the tools are in the workspace: the command palette opens them too */
const emit = defineEmits(['show-users', 'show-processes', 'show-variables', 'show-attached-databases', 'show-extensions', 'open-data-file']);

const { getConnectionByUid, getConnectionName } = useConnectionsStore();
const { addNotification } = useNotificationsStore();
const { importReason } = useBusyElements();

/** Asks first if background tasks are using the connection */
const disconnect = () => {
   useTasksStore().confirmDisconnect(props.connection.uid, () => disconnectWorkspace(props.connection.uid));
};
const { showExportModal } = useSchemaExportStore();
const { toggleConsole } = useConsoleStore();
const settingsStore = useSettingsStore();
const workspacesStore = useWorkspacesStore();

const { explorebarSize } = storeToRefs(settingsStore);

const { changeExplorebarSize } = settingsStore;
const {
   getWorkspace,
   switchConnection,
   removeConnected: disconnectWorkspace,
   refreshStructure,
   newTab,
   removeTabs,
   setSearchTerm,
   setDatabase,
   addLoadingElement,
   removeLoadingElement
} = workspacesStore;

const searchInput: Ref<HTMLInputElement> = ref(null);
const explorebar: Ref<HTMLInputElement> = ref(null);
const explorebarBody: Ref<HTMLDivElement> = ref(null);
useTreeNavigation(explorebarBody, { selectedSelector: '[data-tree-item].selected', label: t('application.databaseExplorer') });
const resizer: Ref<HTMLInputElement> = ref(null);
const databases: Ref<string[]> = ref([]);
const schema: Ref<Component & { selectSchema: (name: string) => void; $refs: {schemaAccordion: HTMLDetailsElement} }[]> = ref(null);
const isRefreshing = ref(false);
const isNewDBModal = ref(false);
const isNewDatabaseModal = ref(false);
/** Database to switch to, once the user accepts to lose the open transactions */
const databaseToConfirm = ref<string>(null);
const localWidth = ref(null);
const explorebarWidthInterval = ref(null);
const searchTermInterval = ref(null);
const isDatabaseContext = ref(false);
const isTableContext = ref(false);
const isMiscContext = ref(false);
const isMiscFolderContext = ref(false);
const databaseContextEvent = ref(null);
const tableContextEvent = ref(null);
const miscContextEvent = ref(null);
const selectedDatabase = ref(withConnectionString(props.connection).database);
const selectedSchema = ref('');
const selectedTable = ref(null);
const selectedMisc = ref(null);
// Kept in sync with the workspace filter, which outlives this component (e.g. disconnect and reconnect)
const searchTerm = ref(getWorkspace(props.connection.uid)?.searchTerm || '');
const searchRegex = ref(!!getWorkspace(props.connection.uid)?.searchRegex);
const isSearchInvalid = ref(false);

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const connectionName = computed(() => {
   return getConnectionName(props.connection.uid);
});

const customizations = computed(() => {
   return workspace.value.customizations;
});

// Same debounced search the schemas filter their elements with
const search = computed(() => workspacesStore.getExplorebarSearch(props.connection.uid));

const searchHint = computed(() => {
   if (isSearchInvalid.value) return t('database.invalidRegularExpression');
   return searchRegex.value ? t('database.searchRegularExpressionHint') : t('database.searchSchemasAndElementsHint');
});

const filteredSchemas = computed(() => {
   if (!search.value.term) return workspace.value.structure;

   const loadedSchemas = workspace.value.loadedSchemas;
   return workspace.value.structure.filter(schema => isSchemaVisible(search.value, schema, loadedSchemas.has(schema.name)));
});

const favorites = computed(() => shownFavorites(getConnectionByUid(props.connection.uid)?.favorites, workspace.value.structure, {
   loadedSchemas: workspace.value.loadedSchemas,
   database: workspace.value.database,
   search: search.value
}));

const detachedDatabases = computed(() =>
   workspacesStore.getDetachedDatabases(props.connection.uid).filter(({ name }) => schemaNameMatches(search.value, name)));

watch(localWidth, (val: number) => {
   clearTimeout(explorebarWidthInterval.value);

   explorebarWidthInterval.value = setTimeout(() => {
      changeExplorebarSize(val);
   }, 500);
});

watch(() => props.isSelected, (val: boolean) => {
   if (val) localWidth.value = explorebarSize.value;
});

// An invalid regular expression, e.g. one half typed, leaves the elements found by the last valid search
const applySearch = () => {
   clearTimeout(searchTermInterval.value);
   isSearchInvalid.value = !isValidExplorebarSearch(searchTerm.value, searchRegex.value);
   if (!isSearchInvalid.value)
      setSearchTerm(searchTerm.value, props.connection.uid, searchRegex.value);
};

watch(searchTerm, () => {
   clearTimeout(searchTermInterval.value);
   searchTermInterval.value = setTimeout(applySearch, 200);
});

watch(searchRegex, applySearch);

/** Asks first if background tasks are using the connection, as disconnecting does */
const switchDatabase = (database: string) => {
   databaseToConfirm.value = null;
   useTasksStore().confirmDisconnect(props.connection.uid, () => {
      selectedDatabase.value = database;
      switchConnection({ ...props.connection, database });
   });
};

/** Another database is another connection: the transactions left open in the tabs would be lost without a word */
const hasOpenTransactions = async () => {
   const { uid } = props.connection;
   const answers = await Promise.all(workspace.value.tabs
      .filter(tab => tab.type === 'query')
      .map(tab => Schema.isTabInTransaction({ uid, tabUid: tab.uid })));
   // When the server can't tell, there might be one
   return answers.some(({ status, response }) => status !== 'success' || !!response);
};

const chooseDatabase = async (database: string) => {
   const current = selectedDatabase.value;
   if (database === current) return;

   // The select shows its choice at once: back to the connected database until the switch is sure
   selectedDatabase.value = database;
   await nextTick();
   selectedDatabase.value = current;

   if (await hasOpenTransactions()) databaseToConfirm.value = database;
   else switchDatabase(database);
};

const loadDatabases = async () => {
   try {
      const { status, response } = await Databases.getDatabases(props.connection.uid);
      if (status === 'success') databases.value = response;
      else addNotification({ status: 'error', message: response });
      return status === 'success';
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
      return false;
   }
};

const onDatabaseCreated = async (database: string) => {
   await loadDatabases();
   await chooseDatabase(database);
};

localWidth.value = explorebarSize.value;

onMounted(async () => {
   resizer.value.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();

      window.addEventListener('mousemove', resize);
      window.addEventListener('mouseup', stopResize);
   });

   if (props.isSelected) {
      announce(t('application.connectedTo', { name: getConnectionName(props.connection.uid) }));
      // The Connect button is gone: keyboard users go on from the explorer instead of the page body
      if (isKeyboardModality() && (!document.activeElement || document.activeElement === document.body))
         nextTick(() => explorebarBody.value?.focus());
   }

   if (workspace.value.structure.length === 1) { // Auto-open if just one schema
      schema.value[0].selectSchema(workspace.value.structure[0].name);
      schema.value[0].$refs.schemaAccordion.open = true;
   }

   if (customizations.value.database && await loadDatabases() && !selectedDatabase.value) { // '' or missing in connections saved without a database (#781)
      selectedDatabase.value = databases.value[0];
      setDatabase(selectedDatabase.value);
   }
});

const refresh = async () => {
   if (!isRefreshing.value) {
      isRefreshing.value = true;
      await refreshStructure(props.connection.uid);
      isRefreshing.value = false;
   }
};

const canImport = computed(() => customizations.value?.schemaImport && !getConnectionByUid(props.connection.uid)?.readonly);
const canAddDatabase = computed(() => customizations.value?.databaseAdd && !getConnectionByUid(props.connection.uid)?.readonly);
const importBusy = computed(() => importReason(props.connection.uid));

const hasTools = computed(() => canImport.value ||
   canAddDatabase.value ||
   customizations.value?.processesList ||
   customizations.value?.usersManagement ||
   customizations.value?.attachDatabases ||
   customizations.value?.extensions ||
   customizations.value?.variables);

// Keeps the type-to-search active after a click, without stealing the focus from the clicked tree item
const focusExplorebar = (event: MouseEvent) => {
   if (!(event.target as HTMLElement).closest('summary, [data-tree-item]'))
      explorebar.value.focus();
};

const explorebarSearch = (event: KeyboardEvent) => {
   const isLetter = (event.key >= 'a' && event.key <= 'z');
   const isNumber = (event.key >= '0' && event.key <= '9');
   if (isLetter || isNumber)
      searchInput.value.focus();
};

const resize = (e: MouseEvent) => {
   const el = explorebar.value;
   const rtl = document.documentElement.dir === 'rtl';
   let explorebarWidth = getExplorebarWidth(e.pageX, el.getBoundingClientRect(), rtl);
   if (explorebarWidth > 500) explorebarWidth = 500;
   if (explorebarWidth < 150) explorebarWidth = 150;
   localWidth.value = explorebarWidth;
};

const stopResize = () => {
   window.removeEventListener('mousemove', resize);
   window.removeEventListener('mouseup', stopResize);
};

const showNewDBModal = () => {
   isNewDBModal.value = true;
};

const hideNewDBModal = () => {
   isNewDBModal.value = false;
};

const openCreateElementTab = (element: string, schema = selectedSchema.value) => {
   closeDatabaseContext();
   closeMiscFolderContext();

   newTab({
      uid: workspace.value.uid,
      schema,
      elementName: '',
      elementType: element,
      type: `new-${element}`
   });
};

/** Tabs about a whole schema */
const openSchemaTab = (type: 'schema-diagram' | 'schema-diff', schema: string) => {
   closeDatabaseContext();

   newTab({
      uid: workspace.value.uid,
      schema,
      elementName: schema,
      elementType: 'schema',
      type
   });
};
const openSchemaDiagramTab = (schema = selectedSchema.value) => openSchemaTab('schema-diagram', schema);
const openSchemaComparisonTab = (schema = selectedSchema.value) => openSchemaTab('schema-diff', schema);

/** `schema`: the destination proposed by the dialog, that asks for one anyway */
const importSchema = async (schema?: string) => {
   // Command palette: the menu items are already disabled
   if (importBusy.value) {
      addNotification({ status: 'warning', message: importBusy.value });
      return;
   }
   const result = await Application.showOpenDialog({ properties: ['openFile'], filters: SQL_FILES });
   // A dialog of the background tasks: it can be minimized while the import goes on
   if (result && !result.canceled)
      useTasksStore().openDialog({ type: 'import-sql', uid: props.connection.uid, schema, file: result.filePaths[0] });
};

const { chooseTableFile } = useDataFiles(props.connection.uid);
/** Data file a table is being created from */
const tableFile = ref<{ schema: string; path: string }>(null);

const createTableFromFile = async (schema = selectedSchema.value) => {
   closeDatabaseContext();
   const path = await chooseTableFile(t('database.newTableFromFile'));
   if (path) tableFile.value = { schema, path };
};

/** The new table is shown in the explorer and opened */
const onTableFromFile = async (table: string) => {
   if (!tableFile.value) return;
   const { schema } = tableFile.value;
   tableFile.value = null;
   await refresh();
   newTab({ uid: props.connection.uid, schema, elementName: table, elementType: 'table', type: 'data' });
};

/** Schema the command palette acts on: the one selected in the explorer */
const currentSchema = () => workspace.value.breadcrumbs.schema;

// Emitted by the command palette, handled by the selected workspace only
const paletteListeners: [string, () => void][] = [
   ['refresh-structure', () => refresh()],
   ['disconnect-workspace', disconnect],
   ['create-new-schema', showNewDBModal],
   ['create-new-database', () => {
      isNewDatabaseModal.value = true;
   }],
   ['open-data-file', () => emit('open-data-file')],
   ['open-schema-diagram', () => currentSchema() && openSchemaDiagramTab(currentSchema())],
   ['open-schema-comparison', () => currentSchema() && openSchemaComparisonTab(currentSchema())],
   ['create-table-from-file', () => currentSchema() && createTableFromFile(currentSchema())],
   ['export-schema', () => currentSchema() && showExportModal(currentSchema())],
   ['import-schema', () => importSchema(currentSchema())],
   ...CREATABLE_ELEMENTS.map(({ element }): [string, () => void] =>
      [`create-element-${element}`, () => currentSchema() && openCreateElementTab(element, currentSchema())])
];

const togglePaletteListeners = (enabled: boolean) => {
   for (const [event, listener] of paletteListeners) {
      ipcRenderer.removeListener(event, listener);
      if (enabled) ipcRenderer.on(event, listener);
   }
};

watch(() => props.isSelected, togglePaletteListeners, { immediate: true });
/** A table created from a file in background (its dialog closed): shown in the explorer when ready */
const stopRefreshOnImport = onTaskEnded(task => {
   if (task.kind === 'import-file' && task.uid === props.connection.uid && task.status === 'completed' && !tableFile.value) refresh();
});

onBeforeUnmount(() => {
   togglePaletteListeners(false);
   stopRefreshOnImport();
});

const openSchemaContext = (payload: { schema: string; event: PointerEvent }) => {
   selectedSchema.value = payload.schema;
   databaseContextEvent.value = payload.event;
   isDatabaseContext.value = true;
};

const closeDatabaseContext = () => {
   isDatabaseContext.value = false;
};

const openTableContext = (payload: { schema: string; table: string; event: PointerEvent }) => {
   selectedTable.value = payload.table;
   selectedSchema.value = payload.schema;
   tableContextEvent.value = payload.event;
   isTableContext.value = true;
};

const closeTableContext = () => {
   isTableContext.value = false;
};

const openMiscContext = (payload: { schema: string; misc: string; event: PointerEvent }) => {
   selectedMisc.value = payload.misc;
   selectedSchema.value = payload.schema;
   miscContextEvent.value = payload.event;
   isMiscContext.value = true;
};

const openMiscFolderContext = (payload: { schema: string; type: string; event: PointerEvent }) => {
   selectedMisc.value = payload.type;
   selectedSchema.value = payload.schema;
   miscContextEvent.value = payload.event;
   isMiscFolderContext.value = true;
};

const closeMiscContext = () => {
   isMiscContext.value = false;
};

const closeMiscFolderContext = () => {
   isMiscFolderContext.value = false;
};

/** Event of the open context menu, whatever its kind */
const openContextEvent = computed<MouseEvent>(() => {
   if (isDatabaseContext.value) return databaseContextEvent.value;
   if (isTableContext.value) return tableContextEvent.value;
   if (isMiscContext.value || isMiscFolderContext.value) return miscContextEvent.value;
   return null;
});

// The element a menu is open on keeps the look of its hover, also under the dialogs opened from the menu.
// An attribute and not a class: Vue would remove it when it updates the classes of the element
watch(openContextEvent, (event, _, onCleanup) => {
   const element = (event?.target as HTMLElement)?.closest('[data-tree-item], summary');
   if (!element) return;
   element.setAttribute('data-context-open', '');
   onCleanup(() => element.removeAttribute('data-context-open'));
});

const deleteTable = async (payload: { schema: string; table: { name: string; type: string }; event: PointerEvent }) => {
   closeTableContext();

   addLoadingElement({
      name: payload.table.name,
      schema: payload.schema,
      type: 'table'
   });

   try {
      let res;

      if (payload.table.type === 'table') {
         res = await Tables.dropTable({
            uid: props.connection.uid,
            table: payload.table.name,
            schema: payload.schema
         });
      }
      else if (payload.table.type === 'view') {
         res = await Views.dropView({
            uid: props.connection.uid,
            view: payload.table.name,
            schema: payload.schema
         });
      }
      else if (payload.table.type === 'materializedView') {
         res = await Views.dropMaterializedView({
            uid: props.connection.uid,
            view: payload.table.name,
            schema: payload.schema
         });
      }

      const { status, response } = res;

      if (status === 'success') {
         refresh();

         removeTabs({
            uid: props.connection.uid as string,
            elementName: payload.table.name as string,
            elementType: payload.table.type,
            schema: payload.schema as string
         });
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   removeLoadingElement({
      name: payload.table.name,
      schema: payload.schema,
      type: 'table'
   });
};

const duplicateTable = async (payload: { schema: string; table: { name: string }; event: PointerEvent }) => {
   closeTableContext();

   addLoadingElement({
      name: payload.table.name,
      schema: payload.schema,
      type: 'table'
   });

   try {
      const { status, response } = await Tables.duplicateTable({
         uid: props.connection.uid,
         table: payload.table.name,
         schema: payload.schema
      });

      if (status === 'success')
         refresh();
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   removeLoadingElement({
      name: payload.table.name,
      schema: payload.schema,
      type: 'table'
   });
};
</script>

<style lang="scss">
  .workspace-explorebar-resizer {
    position: absolute;
    width: 4px;
    right: -2px;
    top: 0;
    height: calc(100vh - #{$excluding-size});
    cursor: ew-resize;
    z-index: 99;
    transition: background 0.2s;

    &:hover {
      background: var(--primary-color-dark);
    }
  }

  .workspace-explorebar {
    width: $explorebar-width;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    align-items: center;
    text-align: left;
    z-index: 8;
    flex: initial;
    position: relative;
    padding: 0;

    &:focus {
      outline: none;
    }

    .workspace-explorebar-header {
      position: relative; // the tools menu is placed on it
      width: 100%;
      height: $tabbar-height;
      padding: 0 0.3rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.6rem;
      font-weight: 700;
      text-transform: uppercase;

      .workspace-explorebar-title {
        flex: 1 1 auto;
        min-width: 0;
        margin-right: 0.3rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        display: block;
      }

      .workspace-explorebar-tools {
        display: flex;
        align-items: center;
        flex: none;

        > div > svg,
        .dropdown-toggle svg {
          opacity: 0.6;
          transition: opacity 0.2s;
          display: flex;
          align-items: center;

          &:hover {
            opacity: 1;
          }
        }

        .tools-dropdown {
          // Aligned to the end of the header: from its button it would come out of a narrow explorer
          position: static;

          .dropdown-toggle {
            display: block;
            color: inherit;

            // Spectre's a:focus shadow shows after a click too: the keyboard ring comes from main.scss
            &:focus {
              box-shadow: none;

              svg {
                opacity: 1;
              }
            }
          }

          .menu {
            left: auto;
            right: 0.3rem;
            min-width: 0;
            max-width: calc(100% - 0.6rem); // of the header: the connections bar covers what comes out of it
            font-weight: normal;
            text-transform: none; // the header is uppercase

            .menu-item a {
              border-radius: $border-radius;
              color: inherit;
              line-height: 1rem; // even, as the icons: an odd one puts them half a pixel below the text
              margin: 0 -0.4rem;
              padding: 0.2rem 0.4rem;
              text-decoration: none;
              white-space: nowrap;

              > span {
                overflow: hidden;
                text-overflow: ellipsis;
              }
            }
          }
        }
      }
    }

    .workspace-explorebar-database-switch {
      width: 100%;
      display: flex;
      justify-content: space-between;
      z-index: 20;
      min-width: 0;
      margin-right: 5px;
      margin-left: -4px;
      height: 24px;
      text-transform: none; // the header is uppercase, the names are shown as they are

      .form-select.select-sm {
         font-size: 0.6rem;
         height: 1.2rem;
         line-height: 1rem;
      }
    }

    .workspace-explorebar-search {
      width: 100%;
      display: flex;
      justify-content: space-between;
      font-size: 0.6rem;
      height: 32px;
      margin: 0 0 5px 0;
      z-index: 10;

      .has-icon-right {
        width: 100%;
        padding: 0.1rem;

        .form-icon {
          opacity: 0.5;
          transition: opacity 0.2s;
        }

        .form-input {
          height: 28px;
          padding-left: 0.2rem;
          padding-right: 52px;
          text-overflow: ellipsis;
          border-radius: $border-radius;

          &:focus ~ .form-icon {
            opacity: 0.9;
          }

          &::placeholder {
            opacity: 0.6;
          }
        }

        .search-regex {
          position: absolute;
          top: 50%;
          right: 29px;
          transform: translateY(-50%);
          z-index: 1;
          width: 22px;
          height: 20px;
          padding: 0;
          border: 0;
          border-radius: $border-radius;
          background: transparent;
          color: inherit;
          font-size: 0.6rem;
          font-weight: 700;
          line-height: 20px;
          cursor: pointer;

          span {
            opacity: 0.5;
            transition: opacity 0.2s;
          }

          &:hover span {
            opacity: 0.9;
          }

          &.active {
            background: var(--primary-color);
            color: var(--primary-color-text);

            span {
              opacity: 1;
            }
          }
        }
      }
    }

    .workspace-explorebar-body {
      width: 100%;
      height: calc(100vh - #{$tabbar-height} - 37px - #{$excluding-size});
      overflow: overlay;
      padding: 0 0.1rem;
    }
  }
</style>
