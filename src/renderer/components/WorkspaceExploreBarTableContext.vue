<template>
   <BaseContextMenu
      :context-event="contextEvent"
      @close-context="closeContext"
   >
      <!-- Open -->
      <div class="context-element" @click="openDataTab">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="table"
               :size="18"
            /> {{ t('database.openData') }}</span>
      </div>
      <div
         v-if="editAction"
         class="context-element"
         @click="editAction.open"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               :icon-name="`${elementIcon}+pencil`"
               :size="18"
            /> {{ editAction.label }}</span>
      </div>
      <div class="context-element" @click="toggleFavoriteTable">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               :icon-name="isFavoriteTable ? 'heart+minus' : 'heart+plus'"
               :size="18"
            /> {{ isFavoriteTable ? t('database.removeFromFavorites') : t('database.addToFavorites') }}</span>
      </div>

      <!-- Copy and export -->
      <div class="context-separator" role="separator" />
      <div class="context-element" @click="copyName(selectedTable.name)">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="copy"
               :size="18"
            /> {{ t('general.copyName') }}</span>
      </div>
      <div
         v-if="isTable && customizations.tableDdl && !isReadOnlySchema"
         class="context-element"
         @click="copyDdl"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="code"
               :size="18"
            /> {{ t('database.copyDdl') }}</span>
      </div>
      <div
         v-if="isTable && customizations.schemaExport && !isAttached"
         class="context-element"
         @click="showTableExportModal"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="table+up"
               :size="18"
            /> {{ t('database.exportTable') }}</span>
      </div>
      <div class="context-element">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="file+up"
               :size="18"
            /> {{ t('database.exportRowsToFile') }}</span>
         <BaseIcon
            class="mt-1"
            icon-name="chevron-right"
            :size="18"
         />
         <div class="context-submenu">
            <div
               v-for="format in exportFormats"
               :key="format.value"
               class="context-element"
               @click="exportRows(format.value)"
            >
               <span>{{ format.label }}</span>
            </div>
         </div>
      </div>
      <div
         v-if="canImportData"
         v-tooltip="{ content: importBusy, disabled: !importBusy, placement: 'right' }"
         class="context-element"
         :class="{ 'is-busy': importBusy }"
         :aria-disabled="importBusy ? 'true' : undefined"
         @click="importBusy || importData()"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="table+down"
               :size="18"
            /> {{ t('database.importDataInto') }}</span>
      </div>

      <!-- AI agent -->
      <template v-if="aiAllowed">
         <div class="context-separator" role="separator" />
         <div class="context-element" @click="toggleAiVisibility">
            <span class="d-flex">
               <BaseIcon
                  class="mt-1 mr-1"
                  icon-name="chat+spark"
                  :size="18"
               /> {{ hiddenFromAi ? t('ai.showToAgent') : t('ai.hideFromAgent') }}</span>
         </div>
      </template>

      <template v-if="!connection.readonly && !isReadOnlySchema">
         <template v-if="isTable && customizations.tableDuplicate">
            <div class="context-separator" role="separator" />
            <div class="context-element" @click="duplicateTable">
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="tables"
                     :size="18"
                  /> {{ t('database.duplicateTable') }}</span>
            </div>
         </template>

         <!-- Destructive, set apart and in the error color -->
         <div class="context-separator" role="separator" />
         <div
            v-if="isTable"
            v-tooltip="{ content: emptyBusy, disabled: !emptyBusy, placement: 'right' }"
            class="context-element is-danger"
            :class="{ 'is-busy': emptyBusy }"
            :aria-disabled="emptyBusy ? 'true' : undefined"
            @click="emptyBusy || showEmptyModal()"
         >
            <span class="d-flex">
               <BaseIcon
                  class="mt-1 mr-1"
                  icon-name="table+off"
                  :size="18"
               /> {{ t('database.emptyTable') }}</span>
         </div>
         <div
            v-tooltip="{ content: deleteBusy, disabled: !deleteBusy, placement: 'right' }"
            class="context-element is-danger"
            :class="{ 'is-busy': deleteBusy }"
            :aria-disabled="deleteBusy ? 'true' : undefined"
            @click="deleteBusy || showDeleteModal()"
         >
            <span class="d-flex">
               <BaseIcon
                  class="mt-1 mr-1"
                  :icon-name="`${elementIcon}+minus`"
                  :size="18"
               /> {{ isTable ? t('database.deleteTable') : t('database.deleteView') }}</span>
         </div>
      </template>

      <ConfirmModal
         v-if="isEmptyModal"
         :confirm-text="t('database.emptyTable')"
         destructive
         irreversible
         @confirm="emptyTable"
         @hide="hideEmptyModal"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  class="mr-1"
                  icon-name="table+off"
                  :size="24"
               /> <span class="cut-text">{{ t('database.emptyTable') }}</span>
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('database.emptyConfirm') }} "<b>{{ selectedTable.name }}</b>"?
            </div>
            <div v-if="customizations.tableTruncateDisableFKCheck">
               <label class="form-checkbox form-inline">
                  <input v-model="forceTruncate" type="checkbox"><i class="form-icon" /> {{ t('database.disableFKChecks') }}
               </label>
            </div>
         </template>
      </ConfirmModal>
      <ConfirmModal
         v-if="isDeleteModal"
         :confirm-text="t('general.delete')"
         destructive
         irreversible
         @confirm="deleteTable"
         @hide="hideDeleteModal"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  class="mr-1"
                  :icon-name="`${elementIcon}+minus`"
                  :size="24"
               />
               <span class="cut-text">{{ selectedTable.type === 'table' ? t('database.deleteTable') : t('database.deleteView') }}</span>
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('general.deleteConfirm') }} "<b>{{ selectedTable.name }}</b>"?
            </div>
         </template>
      </ConfirmModal>
      <ModalExportRows
         v-if="exportFormat"
         :format="exportFormat"
         :total="rowsTotal"
         :table="selectedTable.name"
         :sql-chunks="!!customizations.exportByChunks"
         :auto-increment="autoIncrement"
         @confirm="confirmExport"
         @hide="closeContext"
      />
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { TableField } from 'common/interfaces/antares';
import { FavoriteTable } from 'common/interfaces/favorites';
import { isTableExcluded, resolveAiPolicy } from 'common/libs/aiPolicy';
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import ModalExportRows from '@/components/ModalExportRows.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { RowsExportFormat, useRowsExport } from '@/composables/useRowsExport';
import Application from '@/ipc-api/Application';
import Tables from '@/ipc-api/Tables';
import { isAiAllowed } from '@/libs/ai/agentSettings';
import { generatedColumns, omittableColumns, readColumns } from '@/libs/autoIncrement';
import { copyText } from '@/libs/copyText';
import { ExportChoice, ExportTotal, isLargeExport, rowsFormats } from '@/libs/exportRows';
import { isFavorite, toggleFavorite } from '@/libs/favoriteTables';
import { iconOfElement } from '@/libs/tabLabel';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useSchemaExportStore } from '@/stores/schemaExport';
import { useSettingsStore } from '@/stores/settings';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   contextEvent: MouseEvent,
   selectedTable: Object,
   selectedSchema: String
});

const emit = defineEmits(['close-context', 'duplicate-table', 'delete-table']);

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { showExportModal } = useSchemaExportStore();
const { getConnectionByUid, editConnection } = useConnectionsStore();
const { aiEnabled } = storeToRefs(useSettingsStore());

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const {
   getWorkspace,
   newTab,
   addLoadingElement,
   removeLoadingElement,
   changeBreadcrumbs,
   refreshStructure
} = workspacesStore;

const { busyReason, importReason } = useBusyElements();
const tableTarget = computed(() => ({ uid: selectedWorkspace.value, schema: props.selectedSchema, table: props.selectedTable?.name }));
/** A background task uses the table: why it can't be emptied or deleted now */
const emptyBusy = computed(() => isTable.value ? busyReason(tableTarget.value, 'truncate') : null);
const deleteBusy = computed(() => isTable.value ? busyReason(tableTarget.value, 'drop') : null);
/** Rows of a file into the table: one import at a time per connection, and not into a table in use */
const importBusy = computed(() => importReason(selectedWorkspace.value) ?? busyReason(tableTarget.value, 'edit-rows'));

const isDeleteModal = ref(false);
const isEmptyModal = ref(false);
const forceTruncate = ref(false);

const workspace = computed(() => getWorkspace(selectedWorkspace.value));
const customizations = computed(() => workspace.value && workspace.value.customizations ? workspace.value.customizations : null);
const connection = computed(() => getConnectionByUid(selectedWorkspace.value));

const isTable = computed(() => props.selectedTable?.type === 'table');
/** Icon of the element, to which each action adds its badge */
const elementIcon = computed(() => iconOfElement(props.selectedTable?.type));
/** In an attached database: not dumped with the connected one, nor shown to the AI agents */
const isAttached = computed(() => !!workspacesStore.getAttachedDatabase(selectedWorkspace.value, props.selectedSchema));
const isReadOnlySchema = computed(() => workspacesStore.isReadOnlySchema(selectedWorkspace.value, props.selectedSchema));

/** "Edit table" / "Edit view": the tab with its structure or definition, if the engine has one */
const editAction = computed(() => {
   if (isReadOnlySchema.value) return null;
   const type = props.selectedTable?.type;
   if (type === 'table' && customizations.value?.tableSettings)
      return { label: t('database.editTable'), open: openTableSettingTab };
   if (type === 'view' && customizations.value?.viewSettings)
      return { label: t('database.editView'), open: openViewSettingTab };
   if (type === 'materializedView' && customizations.value?.materializedViewSettings)
      return { label: t('database.editView'), open: openMaterializedViewSettingTab };
   return null;
});

const openDataTab = () => {
   newTab({
      uid: selectedWorkspace.value,
      elementName: props.selectedTable.name,
      schema: props.selectedSchema,
      type: 'data',
      elementType: props.selectedTable.type
   });

   changeBreadcrumbs({ schema: props.selectedSchema, [props.selectedTable.type]: props.selectedTable.name });
   closeContext();
};

const canImportData = computed(() => isTable.value && !!customizations.value?.dataImport?.length && !connection.value.readonly && !isReadOnlySchema.value);

/** Chooses the file, then the tab of the table opens "Insert rows" with it */
const importData = async () => {
   const { uid, schema, table } = tableTarget.value;
   const extensions = [...new Set(customizations.value.dataImport.map(extension => extension.split('.').pop()))];
   closeContext();
   const { canceled, filePaths } = await Application.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: t('database.dataFiles'), extensions }]
   });
   if (canceled || !filePaths?.length) return;

   useTasksStore().requestFileImport({ uid, schema, table, file: filePaths[0] });
   newTab({ uid, elementName: table, schema, type: 'data', elementType: 'table' });
   changeBreadcrumbs({ schema, table });
};

const copyDdl = async () => {
   const { selectedSchema: schema, selectedTable: { name: table } } = props;
   closeContext();

   try {
      const { status, response } = await Tables.getTableDll({ uid: selectedWorkspace.value, schema, table });
      if (status === 'success')
         copyText(response);
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }
};

/* Favorites, at the top of the explorer */
const favorite = computed((): FavoriteTable => ({
   schema: props.selectedSchema,
   name: props.selectedTable?.name,
   type: props.selectedTable?.type,
   ...(workspace.value?.database ? { database: workspace.value.database } : {})
}));
const isFavoriteTable = computed(() => isFavorite(connection.value?.favorites, favorite.value));

const toggleFavoriteTable = () => {
   editConnection({ ...connection.value, favorites: toggleFavorite(connection.value.favorites, favorite.value) });
   closeContext();
};

/* Tables hidden from the AI agent: the same list as in the connection form */
const aiAllowed = computed(() => aiEnabled.value && !isAttached.value && !!props.selectedTable && isAiAllowed(connection.value?.ai));
const hiddenFromAi = computed(() => !!props.selectedTable &&
   isTableExcluded(resolveAiPolicy(connection.value?.ai), props.selectedSchema, props.selectedTable.name));

const toggleAiVisibility = () => {
   const current = connection.value.ai?.excludedTables ?? [];
   const { selectedSchema: schema, selectedTable: { name } } = props;
   // Showing it again removes every entry that hides it (`table` alone or `schema.table`)
   const excludedTables = hiddenFromAi.value
      ? current.filter(entry => !isTableExcluded(resolveAiPolicy({ excludedTables: [entry] }), schema, name))
      : [...current, `${schema}.${name}`];
   editConnection({ ...connection.value, ai: { ...connection.value.ai, excludedTables } });
   closeContext();
};

const showTableExportModal = () => {
   showExportModal(props.selectedSchema, props.selectedTable.name);
   closeContext();
};

/* All the rows to a file, without opening the table: the same formats, options and task as the Export menu of its tab */
const { exportAll } = useRowsExport(selectedWorkspace.value);
/** The export dialog is open, for this format */
const exportFormat = ref<RowsExportFormat>(null);
/** Columns of the table, read for the SQL INSERT: the auto increment ones can be left out */
const exportColumns = ref<TableField[]>([]);
const autoIncrement = computed(() => omittableColumns(exportColumns.value).map(position => exportColumns.value[position].name));

const exportFormats = computed((): { value: RowsExportFormat; label: string }[] => [
   ...rowsFormats(t('application.phpArray')),
   ...(customizations.value?.parquetExport ? [{ value: 'parquet' as const, label: 'Parquet' }] : [])
]);

/** The count of the explorer, an estimate; views and tables without statistics have none */
const rowsTotal = computed((): ExportTotal | null => {
   const rows = Number(props.selectedTable?.rows);
   return rows > 0 ? { count: rows, estimate: true, capped: false } : null;
});

const exportRows = async (format: RowsExportFormat) => {
   if (format === 'sql') exportColumns.value = await readColumns(selectedWorkspace.value, tableTarget.value);
   const hasOptions = format === 'csv' || (format === 'sql' && (customizations.value.exportByChunks || autoIncrement.value.length > 0));
   if (hasOptions || isLargeExport(rowsTotal.value)) exportFormat.value = format;
   else confirmExport({ all: true }, format);
};

const confirmExport = ({ csvOptions, sqlOptions, omitAutoIncrement }: ExportChoice, format = exportFormat.value) => {
   const { schema, table } = tableTarget.value;
   const omitted = format === 'sql'
      ? [...generatedColumns(exportColumns.value), ...(omitAutoIncrement ? omittableColumns(exportColumns.value) : [])]
      : [];
   const columns = omitted.length
      ? exportColumns.value.filter((_, position) => !omitted.includes(position)).map(column => column.name)
      : undefined;
   closeContext();
   exportAll(table, format, { tabUid: uidGen('T'), source: { type: 'table', schema, table, columns } }, { table: sqlOptions?.targetTable || table, csvOptions, sqlOptions });
};

const copyName = (name: string) => {
   copyText(name);
   closeContext();
};

const showDeleteModal = () => {
   isDeleteModal.value = true;
};

const hideDeleteModal = () => {
   isDeleteModal.value = false;
   closeContext();
};

const showEmptyModal = () => {
   isEmptyModal.value = true;
};

const hideEmptyModal = () => {
   isEmptyModal.value = false;
   closeContext();
};

const closeContext = () => {
   emit('close-context');
};

const openTableSettingTab = () => {
   newTab({
      uid: selectedWorkspace.value,
      elementName: props.selectedTable.name,
      schema: props.selectedSchema,
      type: 'table-props',
      elementType: 'table'
   });

   changeBreadcrumbs({
      schema: props.selectedSchema,
      table: props.selectedTable.name
   });

   closeContext();
};

const openViewSettingTab = () => {
   newTab({
      uid: selectedWorkspace.value,
      elementType: 'view',
      elementName: props.selectedTable.name,
      schema: props.selectedSchema,
      type: 'view-props'
   });

   changeBreadcrumbs({
      schema: props.selectedSchema,
      view: props.selectedTable.name
   });

   closeContext();
};

const openMaterializedViewSettingTab = () => {
   newTab({
      uid: selectedWorkspace.value,
      elementType: 'materializedView',
      elementName: props.selectedTable.name,
      schema: props.selectedSchema,
      type: 'materialized-view-props'
   });

   changeBreadcrumbs({
      schema: props.selectedSchema,
      materializedView: props.selectedTable.name
   });

   closeContext();
};

const duplicateTable = () => {
   emit('duplicate-table', { schema: props.selectedSchema, table: props.selectedTable });
};

const emptyTable = async () => {
   // Closed with the dialog: from here on the menu can't emit events, and another connection may get selected
   const uid = selectedWorkspace.value;
   closeContext();

   addLoadingElement({
      name: props.selectedTable.name,
      schema: props.selectedSchema,
      type: 'table'
   });

   try {
      const { status, response } = await Tables.truncateTable({
         uid,
         table: props.selectedTable.name,
         schema: props.selectedSchema,
         force: forceTruncate.value
      });

      if (status === 'success')
         refreshStructure(uid);
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   removeLoadingElement({
      name: props.selectedTable.name,
      schema: props.selectedSchema,
      type: 'table'
   });
};

const deleteTable = () => {
   emit('delete-table', { schema: props.selectedSchema, table: props.selectedTable });
};
</script>
