<template>
   <div v-show="isVisible" class="workspace-query-tab column col-12 columns col-gapless">
      <div class="workspace-query-runner column col-12">
         <BaseToolbar class="workspace-query-runner-footer">
            <div class="workspace-query-buttons">
               <!-- In use by a background task: greyed with the reason, not disabled (a disabled button gets no hover) -->
               <button
                  v-tooltip="{ content: saveBusy, disabled: !saveBusy }"
                  class="btn btn-primary btn-sm"
                  :disabled="!isChanged"
                  :class="{'loading':isSaving, 'is-busy': saveBusy}"
                  :aria-disabled="saveBusy ? 'true' : undefined"
                  :aria-description="saveBusy || undefined"
                  :title="saveBusy ? undefined : t('general.save')"
                  @click="saveChanges"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="save"
                     :size="24"
                  />
                  <span>{{ t('general.save') }}</span>
               </button>
               <button
                  :disabled="!isChanged || isSaving"
                  class="btn btn-link btn-sm mr-0"
                  :title="t('database.discardChanges')"
                  @click="clearChanges"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="restore"
                     :size="24"
                  />
                  <span>{{ t('general.restore') }}</span>
               </button>

               <div class="divider-vert py-3" />
               <BaseToolbarOverflow>
                  <button
                     :disabled="isSaving"
                     class="btn btn-dark btn-sm"
                     :title="t('database.addNewField')"
                     @click="addField"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="list+plus"
                        :size="24"
                     />
                     <span>{{ t('general.add') }}</span>
                  </button>
                  <button
                     :disabled="isSaving"
                     class="btn btn-dark btn-sm"
                     :class="{ badge: areIndexesChanged }"
                     :title="windowTitle(t('database.manageIndexes'), areIndexesChanged)"
                     @click="showIntdexesModal"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="key"
                        :size="24"
                     />
                     <span>{{ t('database.indexes') }}</span>
                  </button>
                  <button
                     class="btn btn-dark btn-sm mr-0"
                     :class="{ badge: areForeignsChanged }"
                     :disabled="isSaving"
                     :title="windowTitle(t('database.manageForeignKeys'), areForeignsChanged)"
                     @click="showForeignModal"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="key+arrow"
                        :size="24"
                     />
                     <span>{{ t('database.foreignKeys') }}</span>
                  </button>
                  <button
                     v-if="workspace.customizations.tableCheck && originalTableChecks !== false"
                     class="btn btn-dark btn-sm ml-2 mr-0"
                     :class="{ badge: areChecksChanged }"
                     :disabled="isSaving"
                     :title="windowTitle(t('database.manageTableChecks'), areChecksChanged)"
                     @click="showTableChecksModal"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="table+check"
                        :size="24"
                     />
                     <span>{{ t('database.tableChecks') }}</span>
                  </button>

                  <div class="divider-vert py-3" />

                  <button
                     v-if="workspace.customizations.tableDdl"
                     class="btn btn-dark btn-sm"
                     :disabled="isSaving"
                     :title="t('database.ddl')"
                     @click="showDdlModal"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="code"
                        :size="24"
                     />
                     <span>{{ t('database.ddl') }}</span>
                  </button>
               </BaseToolbarOverflow>
            </div>
         </BaseToolbar>
      </div>
      <div class="container">
         <div class="columns mb-4">
            <div class="column col-auto">
               <div class="form-group">
                  <label class="form-label">{{ t('general.name') }}</label>
                  <input
                     v-model="localOptions.name"
                     class="form-input"
                     :class="{ 'is-changed': isOptionChanged('name') }"
                     type="text"
                  >
               </div>
            </div>
            <div v-if="workspace.customizations.comment" class="column">
               <div class="form-group">
                  <label class="form-label">{{ t('database.comment') }}</label>
                  <input
                     v-model="localOptions.comment"
                     class="form-input"
                     :class="{ 'is-changed': isOptionChanged('comment') }"
                     type="text"
                  >
               </div>
            </div>

            <div v-if="workspace.customizations.autoIncrement && localOptions.autoIncrement !== undefined" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.autoIncrement') }}
                  </label>
                  <input
                     ref="firstInput"
                     v-model="localOptions.autoIncrement"
                     class="form-input"
                     :class="{ 'is-changed': isOptionChanged('autoIncrement') }"
                     type="number"
                     :disabled="localOptions.autoIncrement === null"
                  >
               </div>
            </div>
            <div v-if="temporaryRows" class="column col-auto">
               <div class="form-group" :title="`${t(`database.temporaryTableHint.${temporaryRows}`)}\n${t('database.tableTypeFixed')}`">
                  <label class="form-label">{{ t('database.tableType') }}</label>
                  <input
                     class="form-input"
                     type="text"
                     :value="t(`database.temporaryTable.${temporaryRows}`)"
                     :size="t(`database.temporaryTable.${temporaryRows}`).length"
                     disabled
                  >
               </div>
            </div>
            <div v-if="workspace.customizations.collations" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.collation') }}
                  </label>
                  <BaseSelect
                     v-model="localOptions.collation"
                     :options="workspace.collations"
                     :max-visible-options="1000"
                     option-label="collation"
                     option-track-by="collation"
                     class="form-select"
                     :class="{ 'is-changed': isOptionChanged('collation') }"
                  />
               </div>
            </div>
            <div v-if="workspace.customizations.engines" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.engine') }}
                  </label>
                  <BaseSelect
                     v-model="localOptions.engine"
                     class="form-select"
                     :class="{ 'is-changed': isOptionChanged('engine') }"
                     :options="workspace.engines"
                     option-label="name"
                     option-track-by="name"
                  />
               </div>
            </div>
         </div>
      </div>
      <div class="workspace-query-results column col-12 p-relative">
         <BaseLoader v-if="isLoading" />
         <WorkspaceTabPropsTableFields
            v-if="localFields"
            ref="indexTable"
            :fields="localFields"
            :indexes="localIndexes"
            :foreigns="localKeyUsage"
            :saved="savedStructure"
            :tab-uid="tabUid"
            :conn-uid="connection.uid"
            :index-types="workspace.indexTypes"
            :table="table"
            :schema="schema"
            mode="table"
            @duplicate-field="duplicateField"
            @remove-field="removeField"
            @add-new-index="addNewIndex"
            @add-to-index="addToIndex"
            @rename-field="renameField"
         />
      </div>
      <WorkspaceTabPropsTableIndexesModal
         v-if="isIndexesModal"
         :local-indexes="localIndexes"
         :saved-indexes="originalIndexes"
         :table="table"
         :fields="localFields"
         :index-types="workspace.indexTypes"
         :workspace="workspace"
         @hide="hideIndexesModal"
         @indexes-update="indexesUpdate"
      />
      <WorkspaceTabPropsTableForeignModal
         v-if="isForeignModal"
         :local-key-usage="localKeyUsage"
         :saved-key-usage="originalKeyUsage"
         :connection="connection"
         :table="table"
         :schema="schema"
         :schema-tables="schemaTables"
         :schema-tables-loading="isLoadingSchemaTables"
         :fields="localFields"
         :workspace="workspace"
         @hide="hideForeignModal"
         @foreigns-update="foreignsUpdate"
      />
      <WorkspaceTabPropsTableDdlModal
         v-if="isDdlModal"
         :table="table"
         :schema="schema"
         :workspace="workspace"
         @hide="hideDdlModal"
      />
      <WorkspaceTabPropsTableChecksModal
         v-if="isTableChecksModal"
         :local-checks="localTableChecks || []"
         :saved-checks="originalTableChecks || []"
         :table="table"
         :workspace="workspace"
         @hide="hideTableChecksModal"
         @checks-update="checksUpdate"
      />
   </div>
</template>

<script setup lang="ts">
import { AlterTableParams, TableCheck, TableField, TableForeign, TableIndex, TableInfos, TableOptions } from 'common/interfaces/antares';
import { diffTableFields, diffTableForeigns } from 'common/libs/tableDiff';
import { groupTableIndexes, renameIndexColumn, TableIndexRow } from 'common/libs/tableIndexes';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import BaseToolbarOverflow from '@/components/BaseToolbarOverflow.vue';
import WorkspaceTabPropsTableChecksModal from '@/components/WorkspaceTabPropsTableChecksModal.vue';
import WorkspaceTabPropsTableDdlModal from '@/components/WorkspaceTabPropsTableDdlModal.vue';
import WorkspaceTabPropsTableFields from '@/components/WorkspaceTabPropsTableFields.vue';
import WorkspaceTabPropsTableForeignModal from '@/components/WorkspaceTabPropsTableForeignModal.vue';
import WorkspaceTabPropsTableIndexesModal from '@/components/WorkspaceTabPropsTableIndexesModal.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { useSchemaTables } from '@/composables/useSchemaTables';
import Tables from '@/ipc-api/Tables';
import { takeIndexesRequest } from '@/libs/pendingIndexes';
import { progressiveName } from '@/libs/progressiveName';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   connection: Object,
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean,
   table: String,
   schema: String
});

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { busyReason } = useBusyElements();
/** A background task uses the table: its structure can't change now (shortcut and button) */
const saveBusy = computed(() => busyReason({ uid: props.connection.uid, schema: props.schema, table: props.table }, 'alter'));

const {
   getWorkspace,
   refreshStructure,
   renameTabs,
   changeBreadcrumbs,
   setUnsavedChanges
} = workspacesStore;

const indexTable: Ref<Component & {tableWrapper: HTMLDivElement }> = ref(null);
const firstInput: Ref<HTMLInputElement> = ref(null);
const isLoading = ref(false);
const isSaving = ref(false);
const isIndexesModal = ref(false);
const isForeignModal = ref(false);
const isTableChecksModal = ref(false);
const isDdlModal = ref(false);

const originalFields: Ref<TableField[]> = ref([]);
const localFields: Ref<TableField[]> = ref([]);
const originalKeyUsage: Ref<TableForeign[]> = ref([]);
const localKeyUsage: Ref<TableForeign[]> = ref([]);
const originalIndexes: Ref<TableIndex[]> = ref([]);
const localIndexes: Ref<TableIndex[]> = ref([]);
const originalTableChecks: Ref<TableCheck[] | false> = ref([]);
const localTableChecks: Ref<TableCheck[] | false> = ref([]);
const tableOptions: Ref<TableOptions> = ref(null);
const localOptions: Ref<TableOptions> = ref({} as TableOptions);
const lastTable = ref(null);
const newFieldsCounter = ref(0);

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const defaultCollation = computed(() => {
   if (workspace.value.customizations.collations)
      return workspace.value.defaultCollation || '';
   return '';
});

const { tables: schemaTables, isLoading: isLoadingSchemaTables } = useSchemaTables(() => props.connection.uid, () => props.schema);

const areForeignsChanged = computed(() => JSON.stringify(originalKeyUsage.value) !== JSON.stringify(localKeyUsage.value));
const areIndexesChanged = computed(() => JSON.stringify(originalIndexes.value) !== JSON.stringify(localIndexes.value));
const areChecksChanged = computed(() => JSON.stringify(originalTableChecks.value) !== JSON.stringify(localTableChecks.value));
const isChanged = computed(() => {
   return JSON.stringify(originalFields.value) !== JSON.stringify(localFields.value) ||
      areForeignsChanged.value ||
      areIndexesChanged.value ||
      areChecksChanged.value ||
      JSON.stringify(tableOptions.value) !== JSON.stringify(localOptions.value);
});

const temporaryRows = computed(() => workspace.value.structure.find(({ name }) => name === props.schema)?.tables.find(({ name }) => name === props.table)?.temporary);

const savedStructure = computed(() => ({
   fields: originalFields.value,
   indexes: originalIndexes.value,
   foreigns: originalKeyUsage.value
}));

const isOptionChanged = (option: keyof TableOptions) => String(tableOptions.value?.[option] ?? '') !== String(localOptions.value[option] ?? '');

/** Tooltip of the button of a window: the dot on it is not enough to tell what it means */
const windowTitle = (title: string, isWindowChanged: boolean) => isWindowChanged ? `${title} (${t('application.unsavedChanges')})` : title;

const getTableOptions = async (params: {uid: string; schema: string; table: string}) => {
   const db = workspace.value.structure.find(db => db.name === props.schema);

   if (db && db.tables.length && props.table && props.connection.showTableSize) // structure already has the full table options
      tableOptions.value = db.tables.find(table => table.name === props.table);
   else {
      const { status, response } = await Tables.getTableOptions(params);

      if (status === 'success')
         tableOptions.value = response;
      else
         addNotification({ status: 'error', message: response });
   }
};

const getFieldsData = async () => {
   if (!props.table) return;

   localFields.value = [];
   lastTable.value = props.table;
   newFieldsCounter.value = 0;
   isLoading.value = true;

   const params = {
      uid: props.connection.uid,
      schema: props.schema,
      table: props.table
   };

   try {
      await getTableOptions(params);
      localOptions.value = JSON.parse(JSON.stringify(tableOptions.value ?? {}));
   }
   catch (err) {
      console.error(err);
   }

   try { // Columns data
      const { status, response } = await Tables.getTableColumns(params);
      if (status === 'success') {
         originalFields.value = response.map((field: TableField) => {
            if (field.autoIncrement)
               field.defaultType = 'autoincrement';
            else if (field.default === null)
               field.defaultType = 'noval';
            else if (field.default === 'NULL')
               field.defaultType = 'null';
            else if (typeof field.default === 'string' && isNaN(+field.default) && field.default.charAt(0) !== '\'')
               field.defaultType = 'expression';
            else {
               field.defaultType = 'custom';
               if (isNaN(+field.default) && !field.default.includes('\''))
                  field.default = `'${field.default}'`;
            }

            return { ...field, _antares_id: uidGen() };
         });
         localFields.value = JSON.parse(JSON.stringify(originalFields.value));
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   try { // Indexes
      const { status, response } = await Tables.getTableIndexes(params);

      if (status === 'success') {
         originalIndexes.value = groupTableIndexes(response.filter((index: TableIndexRow) => index.type !== 'FOREIGN KEY'))
            .map(index => ({ _antares_id: uidGen(), ...index }));

         localIndexes.value = JSON.parse(JSON.stringify(originalIndexes.value));
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   try { // Key usage (foreign keys)
      const { status, response } = await Tables.getKeyUsage(params);

      if (status === 'success') {
         originalKeyUsage.value = response.map((foreign: TableForeign) => {
            return {
               _antares_id: uidGen(),
               ...foreign
            };
         });
         localKeyUsage.value = JSON.parse(JSON.stringify(originalKeyUsage.value));
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isLoading.value = false;
   openAskedIndexes();

   if (workspace.value.customizations.tableCheck) {
      try { // Table checks
         const { status, response } = await Tables.getTableChecks(params);

         if (status === 'success') {
            if (response === false) {
               originalTableChecks.value = false;
               localTableChecks.value = false;
            }
            else {
               originalTableChecks.value = response.map((check: TableCheck) => {
                  return {
                     _antares_id: uidGen(),
                     ...check
                  };
               });
               localTableChecks.value = JSON.parse(JSON.stringify(originalTableChecks.value));
            }
         }
         else
            addNotification({ status: 'error', message: response });
      }
      catch (err) {
         addNotification({ status: 'error', message: err.stack });
      }
   }
};

const saveChanges = async () => {
   if (isSaving.value || saveBusy.value) return;
   isSaving.value = true;

   // FIELDS (only added, removed, modified or moved columns)
   const { additions, changes, deletions } = diffTableFields(originalFields.value, localFields.value);

   // OPTIONS
   const options = Object.keys(localOptions.value).reduce((acc: {[key:string]: TableInfos}, option: keyof TableInfos) => {
      if (localOptions.value[option] !== tableOptions.value[option])
         // eslint-disable-next-line @typescript-eslint/no-explicit-any
         acc[option] = localOptions.value[option] as any;
      return acc;
   }, {});

   // INDEXES
   const indexChanges = {
      additions: [] as TableIndex[],
      changes: [] as TableIndex[],
      deletions: [] as TableIndex[]
   };
   const originalIndexIDs = originalIndexes.value.reduce((acc, curr) => [...acc, curr._antares_id], []);
   const localIndexIDs = localIndexes.value.reduce((acc, curr) => [...acc, curr._antares_id], []);

   // Index Additions
   indexChanges.additions = localIndexes.value.filter(index => !originalIndexIDs.includes(index._antares_id));

   // Index Changes
   originalIndexes.value.forEach(originalIndex => {
      const lI = localIndexes.value.findIndex(localIndex => localIndex._antares_id === originalIndex._antares_id);
      if (JSON.stringify(originalIndex) !== JSON.stringify(localIndexes.value[lI])) {
         if (localIndexes.value[lI]) {
            indexChanges.changes.push({
               ...localIndexes.value[lI],
               oldName: originalIndex.name,
               oldType: originalIndex.type,
               oldWhere: originalIndex.where
            });
         }
      }
   });

   // Index Deletions
   indexChanges.deletions = originalIndexes.value.filter(index => !localIndexIDs.includes(index._antares_id));

   // FOREIGN KEYS
   const { foreigns, ...foreignChanges } = diffTableForeigns(originalKeyUsage.value, localKeyUsage.value);

   // CHECKS
   const checkChanges = {
      additions: [] as TableCheck[],
      changes: [] as TableCheck[],
      deletions: [] as TableCheck[]
   };

   if (originalTableChecks.value !== false && localTableChecks.value !== false) {
      const originalCheckIDs = originalTableChecks.value.reduce((acc, curr) => [...acc, curr._antares_id], []);
      const localCheckIDs = localTableChecks.value.reduce((acc, curr) => [...acc, curr._antares_id], []);

      // Check Additions
      checkChanges.additions = localTableChecks.value.filter(check => !originalCheckIDs.includes(check._antares_id));

      // Check Changes
      originalTableChecks.value.forEach(originalCheck => {
         const lI = Array.isArray(localTableChecks.value)
            ? localTableChecks.value.findIndex(localCheck => localCheck._antares_id === originalCheck._antares_id)
            : -1;
         if (Array.isArray(localTableChecks.value) && JSON.stringify(originalCheck) !== JSON.stringify(localTableChecks.value[lI])) {
            if (localTableChecks.value[lI]) {
               checkChanges.changes.push({
                  ...localTableChecks.value[lI],
                  oldName: originalCheck.name
               });
            }
         }
      });

      // Check Deletions
      checkChanges.deletions = originalTableChecks.value.filter(check => !localCheckIDs.includes(check._antares_id));
   }

   // ALTER
   const params = {
      uid: props.connection.uid,
      schema: props.schema,
      table: props.table,
      tableStructure: {
         name: localOptions.value.name,
         fields: localFields.value,
         foreigns,
         indexes: localIndexes.value
      },
      additions,
      changes,
      deletions,
      indexChanges,
      foreignChanges,
      checkChanges,
      options
   } as unknown as AlterTableParams;

   try {
      const { status, response } = await Tables.alterTable(params);

      if (status === 'success') {
         const oldName = tableOptions.value.name;

         await refreshStructure(props.connection.uid);

         if (oldName !== localOptions.value.name) {
            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: oldName,
               elementNewName: localOptions.value.name,
               elementType: 'table'
            });

            changeBreadcrumbs({ schema: props.schema, table: localOptions.value.name });
         }
         else
            getFieldsData();
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isSaving.value = false;
   newFieldsCounter.value = 0;
};

const clearChanges = () => {
   localFields.value = JSON.parse(JSON.stringify(originalFields.value));
   localIndexes.value = JSON.parse(JSON.stringify(originalIndexes.value));
   localKeyUsage.value = JSON.parse(JSON.stringify(originalKeyUsage.value));
   localTableChecks.value = JSON.parse(JSON.stringify(originalTableChecks.value));
   localOptions.value = JSON.parse(JSON.stringify(tableOptions.value ?? {}));
   newFieldsCounter.value = 0;
};

const addField = () => {
   // The removed fields too: until the table is saved their names are still in the database
   const names = [...originalFields.value, ...localFields.value].map(field => field.name);
   localFields.value.push({
      _antares_id: uidGen(),
      name: progressiveName(t('database.field', 1), names),
      key: '',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      type: (workspace.value.dataTypes[0] as any).types[0].name,
      schema: props.schema,
      numPrecision: null,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      numLength: (workspace.value.dataTypes[0] as any).types[0].length,
      datePrecision: null,
      charLength: null,
      nullable: false,
      unsigned: false,
      zerofill: false,
      order: localFields.value.length + 1,
      default: null,
      charset: null,
      collation: defaultCollation.value,
      autoIncrement: false,
      onUpdate: '',
      comment: '',
      alias: '',
      tableAlias: '',
      orgTable: ''
   });

   setTimeout(() => {
      const scrollable = indexTable.value.tableWrapper;
      scrollable.scrollTop = scrollable.scrollHeight + 30;
   }, 20);
};

const renameField = (payload: {index: string; new: string; old: string}) => {
   renameIndexColumn(localIndexes.value, payload.old, payload.new);

   localKeyUsage.value = localKeyUsage.value.map(key => {
      if (key.field === payload.old)
         key.field = payload.new;
      return key;
   });
};

const duplicateField = (uid: string) => {
   const fieldToClone = Object.assign({}, localFields.value.find(field => field._antares_id === uid));
   fieldToClone._antares_id = uidGen();
   fieldToClone.name = `${fieldToClone.name}_copy`;
   fieldToClone.order = localFields.value.length + 1;
   localFields.value = [...localFields.value, fieldToClone];

   setTimeout(() => {
      const scrollable = indexTable.value.tableWrapper;
      scrollable.scrollTop = scrollable.scrollHeight + 30;
   }, 20);
};

const removeField = (uid: string) => {
   const removed = localFields.value.find(field => field._antares_id === uid);
   localFields.value = localFields.value.filter(field => field._antares_id !== uid);
   localIndexes.value.forEach(index => { // An index is not lost for a column it only includes
      if (removed && index.include?.includes(removed.name)) index.include = index.include.filter(name => name !== removed.name);
   });
   // Clear foreign keys, with all of their columns
   const removedKeys = localKeyUsage.value
      .filter(fk => !localFields.value.some(field => field.name === fk.field))
      .map(fk => fk.constraintName);
   localKeyUsage.value = localKeyUsage.value.filter(fk => !removedKeys.includes(fk.constraintName));
   localIndexes.value = localIndexes.value.filter(index =>// Clear indexes
      localFields.value.some(field =>
         index.fields.includes(field.name)
      )
   );
};

const addNewIndex = (payload: { index: string; field: string }) => {
   localIndexes.value = [...localIndexes.value, {
      _antares_id: uidGen(),
      name: payload.index === 'PRIMARY' ? 'PRIMARY' : payload.field,
      fields: [payload.field],
      type: payload.index,
      comment: '',
      indexType: 'BTREE',
      indexComment: '',
      cardinality: 0
   }];
};

const addToIndex = (payload: { index: string; field: string }) => {
   localIndexes.value = localIndexes.value.map(index => {
      if (index._antares_id === payload.index) index.fields.push(payload.field);
      return index;
   });
};

/** Opened from a full scan in the plan of a query: straight to the indexes */
const openAskedIndexes = () => {
   if (takeIndexesRequest(props.connection.uid, props.schema, props.table)) isIndexesModal.value = true;
};

const showIntdexesModal = () => {
   isIndexesModal.value = true;
};

const hideIndexesModal = () => {
   isIndexesModal.value = false;
};

const indexesUpdate = (indexes: TableIndex[]) => {
   localIndexes.value = indexes;
};

const showForeignModal = () => {
   isForeignModal.value = true;
};

const hideForeignModal = () => {
   isForeignModal.value = false;
};

const showTableChecksModal = () => {
   isTableChecksModal.value = true;
};

const hideTableChecksModal = () => {
   isTableChecksModal.value = false;
};

const showDdlModal = () => {
   isDdlModal.value = true;
};

const hideDdlModal = () => {
   isDdlModal.value = false;
};

const foreignsUpdate = (foreigns: TableForeign[]) => {
   localKeyUsage.value = foreigns;
};

const checksUpdate = (checks: TableCheck[]) => {
   localTableChecks.value = checks;
};

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen && isChanged.value)
      saveChanges();
};

watch(() => props.schema, () => {
   if (props.isVisible) {
      getFieldsData();
      lastTable.value = props.table;
   }
});

watch(() => props.table, () => {
   if (props.isVisible) {
      getFieldsData();
      lastTable.value = props.table;
   }
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, table: props.table });
   // Already open and visible (the other tab group): asked again from a plan
   if (val && !isLoading.value && lastTable.value === props.table) openAskedIndexes();
});

watch(() => props.isVisible, (val) => {
   if (val) {
      if (lastTable.value !== props.table)
         getFieldsData();
      else if (!isLoading.value)
         openAskedIndexes();
   }
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

getFieldsData();

onMounted(() => {
   ipcRenderer.on('save-content', saveContentListener);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});
</script>
