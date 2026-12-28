<template>
   <BaseContextMenu
      :context-event="contextEvent"
      @close-context="closeContext"
   >
      <div v-if="!isReadonly" class="context-element">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="plus"
               :size="18"
            /> {{ t('general.add') }}</span>
         <BaseIcon
            class="ml-1"
            icon-name="chevron-right"
            :size="18"
         />
         <div class="context-submenu">
            <div
               v-if="workspace.customizations.tableAdd"
               class="context-element"
               @click="openCreateTableTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="table+plus"
                     :size="18"
                  /> {{ t('database.table') }}</span>
            </div>
            <div
               v-if="workspace.customizations.dataFiles || workspace.customizations.dataImport?.length"
               class="context-element"
               @click="emit('create-table-from-file')"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="table+down"
                     :size="18"
                  /> {{ t('database.tableFromFile') }}</span>
            </div>
            <div
               v-if="workspace.customizations.viewAdd"
               class="context-element"
               @click="openCreateViewTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="view+plus"
                     :size="18"
                  /> {{ t('database.view') }}</span>
            </div>
            <div
               v-if="workspace.customizations.materializedViewAdd"
               class="context-element"
               @click="openCreateMaterializedViewTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="view+plus"
                     :size="18"
                  /> {{ t('database.materializedView') }}</span>
            </div>
            <div
               v-if="workspace.customizations.triggerAdd"
               class="context-element"
               @click="openCreateTriggerTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="trigger-function+plus"
                     :size="18"
                  /> {{ t('database.trigger', 1) }}</span>
            </div>
            <div
               v-if="workspace.customizations.routineAdd"
               class="context-element"
               @click="openCreateRoutineTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="routine+plus"
                     :size="18"
                  /> {{ t('database.storedRoutine', 1) }}</span>
            </div>
            <div
               v-if="workspace.customizations.functionAdd"
               class="context-element"
               @click="openCreateFunctionTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="function+plus"
                     :size="18"
                  /> {{ t(functionTermKey('database.function', workspace.customizations), 1) }}</span>
            </div>
            <div
               v-if="workspace.customizations.triggerFunctionAdd"
               class="context-element"
               @click="openCreateTriggerFunctionTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="function+plus"
                     :size="18"
                  /> {{ t('database.triggerFunction', 1) }}</span>
            </div>
            <div
               v-if="workspace.customizations.schedulerAdd"
               class="context-element"
               @click="openCreateSchedulerTab"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="scheduler+plus"
                     :size="18"
                  /> {{ t('database.scheduler', 1) }}</span>
            </div>
            <div
               v-if="workspace.customizations.userTypeAdd"
               class="context-element"
               @click="emit('open-create-user-type-tab')"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="shapes+plus"
                     :size="18"
                  /> {{ t('database.userType', 1) }}</span>
            </div>
            <div
               v-if="workspace.customizations.sequenceAdd"
               class="context-element"
               @click="emit('open-create-sequence-tab')"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="number+plus"
                     :size="18"
                  /> {{ t('database.sequence', 1) }}</span>
            </div>
         </div>
      </div>
      <div
         v-if="!isReadOnlySchema"
         class="context-element"
         @click="openSchemaDiagramTab"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="diagram"
               :size="18"
            /> {{ t('database.schemaDiagram') }}</span>
      </div>
      <div
         v-if="workspace.customizations.schemaCompare && !attached"
         class="context-element"
         @click="emit('open-schema-comparison-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="compare"
               :size="18"
            /> {{ t('database.comparison.compareWith') }}</span>
      </div>
      <div
         v-if="!isReadOnlySchema"
         class="context-separator"
         role="separator"
      />
      <div class="context-element" @click="copyName(selectedSchema)">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="copy"
               :size="18"
            /> {{ t('general.copyName') }}</span>
      </div>
      <div
         v-if="attached"
         class="context-element"
         @click="detach"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="link+minus"
               :size="18"
            /> {{ t('database.detachDatabase') }}</span>
      </div>
      <div
         v-if="workspace.customizations.schemaExport && !attached"
         class="context-element"
         @click="showExportSchemaModal"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="database+up"
               :size="18"
            /> {{ t('database.exportToSql') }}</span>
      </div>
      <div
         v-if="workspace.customizations.schemaImport && !isReadonly && !attached"
         v-tooltip="{ content: importBusy, disabled: !importBusy, placement: 'right' }"
         class="context-element"
         :class="{ 'is-busy': importBusy }"
         :aria-disabled="importBusy ? 'true' : undefined"
         @click="importBusy || importSchema()"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="database+down"
               :size="18"
            /> {{ t('database.importSqlFile') }}</span>
      </div>
      <div
         v-if="workspace.customizations.schemaEdit && !isReadonly"
         class="context-separator"
         role="separator"
      />
      <div
         v-if="workspace.customizations.schemaEdit && !isReadonly"
         v-tooltip="{ content: editBusy, disabled: !editBusy, placement: 'right' }"
         class="context-element"
         :class="{ 'is-busy': editBusy }"
         :aria-disabled="editBusy ? 'true' : undefined"
         @click="editBusy || showEditModal()"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="database+pencil"
               :size="18"
            /> {{ t('database.editSchema') }}</span>
      </div>
      <div
         v-if="workspace.customizations.schemaDrop && !isReadonly"
         class="context-separator"
         role="separator"
      />
      <div
         v-if="workspace.customizations.schemaDrop && !isReadonly"
         v-tooltip="{ content: deleteBusy, disabled: !deleteBusy, placement: 'right' }"
         class="context-element is-danger"
         :class="{ 'is-busy': deleteBusy }"
         :aria-disabled="deleteBusy ? 'true' : undefined"
         @click="deleteBusy || showDeleteModal()"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="database+minus"
               :size="18"
            /> {{ t('database.deleteSchema') }}</span>
      </div>

      <ConfirmModal
         v-if="isDeleteModal"
         :confirm-text="t('general.delete')"
         destructive
         irreversible
         @confirm="deleteSchema"
         @hide="hideDeleteModal"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  class="mr-1"
                  icon-name="database+minus"
                  :size="24"
               />
               <span class="cut-text">{{ t('database.deleteSchema') }}</span>
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('general.deleteConfirm') }} "<b>{{ selectedSchema }}</b>"?
            </div>
         </template>
      </ConfirmModal>
      <ModalEditSchema
         v-if="isEditModal"
         :selected-schema="selectedSchema"
         @close="hideEditModal"
      />
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import ModalEditSchema from '@/components/ModalEditSchema.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import Schema from '@/ipc-api/Schema';
import { copyText } from '@/libs/copyText';
import { functionTermKey } from '@/libs/functionTerm';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useSchemaExportStore } from '@/stores/schemaExport';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   contextEvent: MouseEvent,
   selectedSchema: String
});

const emit = defineEmits([
   'open-create-table-tab',
   'create-table-from-file',
   'open-create-view-tab',
   'open-create-materialized-view-tab',
   'open-create-trigger-tab',
   'open-create-routine-tab',
   'open-create-function-tab',
   'open-create-trigger-function-tab',
   'open-create-scheduler-tab',
   'open-create-user-type-tab',
   'open-create-sequence-tab',
   'open-schema-diagram-tab',
   'open-schema-comparison-tab',
   'import-schema',
   'close-context'
]);

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const schemaExportStore = useSchemaExportStore();
const { showExportModal } = schemaExportStore;

const connectionsStore = useConnectionsStore();
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);
const { getConnectionByUid } = connectionsStore;

const {
   getWorkspace,
   changeBreadcrumbs,
   refreshStructure
} = workspacesStore;

const isDeleteModal = ref(false);
const isEditModal = ref(false);

const workspace = computed(() => getWorkspace(selectedWorkspace.value));

const { busyReason, importReason } = useBusyElements();
const schemaTarget = computed(() => ({ uid: selectedWorkspace.value, schema: props.selectedSchema }));
/** A background task uses the schema: why it can't be changed or deleted now */
const editBusy = computed(() => busyReason(schemaTarget.value, 'alter-schema'));
const deleteBusy = computed(() => busyReason(schemaTarget.value, 'drop-schema'));
/** One import at a time per connection */
const importBusy = computed(() => importReason(selectedWorkspace.value));
const connection = computed(() => getConnectionByUid(selectedWorkspace.value));
const attached = computed(() => workspacesStore.getAttachedDatabase(selectedWorkspace.value, props.selectedSchema));
const isReadOnlySchema = computed(() => workspacesStore.isReadOnlySchema(selectedWorkspace.value, props.selectedSchema));
const isReadonly = computed(() => connection.value.readonly || isReadOnlySchema.value);

const openCreateTableTab = () => {
   emit('open-create-table-tab');
};

const openCreateViewTab = () => {
   emit('open-create-view-tab');
};

const openCreateMaterializedViewTab = () => {
   emit('open-create-materialized-view-tab');
};

const openCreateTriggerTab = () => {
   emit('open-create-trigger-tab');
};

const openCreateRoutineTab = () => {
   emit('open-create-routine-tab');
};

const openCreateFunctionTab = () => {
   emit('open-create-function-tab');
};

const openCreateTriggerFunctionTab = () => {
   emit('open-create-trigger-function-tab');
};

const openCreateSchedulerTab = () => {
   emit('open-create-scheduler-tab');
};

const openSchemaDiagramTab = () => {
   emit('open-schema-diagram-tab');
};

const copyName = (name: string) => {
   copyText(name);
   closeContext();
};

const detach = async () => {
   const { name } = attached.value;
   closeContext();
   const error = await workspacesStore.detachDatabase({ uid: selectedWorkspace.value, name });
   if (error) addNotification({ status: 'error', message: error });
};

const showDeleteModal = () => {
   isDeleteModal.value = true;
};

const hideDeleteModal = () => {
   isDeleteModal.value = false;
   closeContext();
};

const showEditModal = () => {
   isEditModal.value = true;
};

const hideEditModal = () => {
   isEditModal.value = false;
   closeContext();
};

const showExportSchemaModal = () => {
   showExportModal(props.selectedSchema);
   closeContext();
};

/** The import modal is in the explorer bar, which also opens it from the command palette */
const importSchema = () => {
   emit('import-schema');
   closeContext();
};

const closeContext = () => {
   emit('close-context');
};

const deleteSchema = async () => {
   // Closed with the dialog: from here on the menu can't emit events, and another connection may get selected
   const uid = selectedWorkspace.value;

   try {
      const { status, response } = await Schema.deleteSchema({
         uid,
         database: props.selectedSchema
      });

      if (status === 'success') {
         if (uid === selectedWorkspace.value && props.selectedSchema === workspace.value.breadcrumbs.schema)
            changeBreadcrumbs({ schema: null });

         refreshStructure(uid);
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }
};
</script>

<style lang="scss" scoped>
.context-submenu {
  min-width: 150px !important;
}
</style>
