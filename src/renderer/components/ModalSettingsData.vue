<template>
   <div class="container">
      <div class="columns">
         <div class="column col-12 h6 text-uppercase mb-2">
            {{ t('application.exportData') }}
         </div>
         <div class="column col-12">
            {{ t('application.exportDataExplanation') }}
         </div>
         <div class="column col-12 text-right">
            <button
               class="btn btn-primary d-inline-flex"
               @click="isExportModal=true"
            >
               <BaseIcon
                  icon-name="upload"
                  class="mr-2"
                  :size="24"
               />
               <span>{{ t('application.exportData') }}</span>
            </button>
         </div>
      </div>

      <div class="columns mt-4 mb-2">
         <div class="column col-12 h6 text-uppercase mb-2 mt-4">
            {{ t('application.importData') }}
         </div>
         <div class="column col-12">
            {{ t('application.importDataExplanation') }}
         </div>
         <div class="column col-12 text-right">
            <button
               class="btn btn-dark d-inline-flex ml-auto"
               @click="isImportModal=true"
            >
               <BaseIcon
                  icon-name="download"
                  class="mr-2"
                  :size="24"
               />
               <span>{{ t('application.importData') }}</span>
            </button>
         </div>
      </div>

      <div class="data-divider" role="separator" />

      <div class="columns mt-4 mb-2">
         <div class="column col-12 h6 text-uppercase mb-2 mt-4">
            {{ t('database.queryHistory') }}
         </div>
         <div class="column col-12">
            {{ t('application.queryHistoryExplanation') }}
         </div>
         <div class="column col-12 text-right">
            <button
               class="btn btn-dark d-inline-flex ml-auto"
               :disabled="!historyStore.hasHistory"
               @click="isClearHistoryModal = true"
            >
               <BaseIcon
                  icon-name="trash"
                  class="mr-2"
                  :size="24"
               />
               <span>{{ t('application.clearQueryHistory') }}</span>
            </button>
         </div>
      </div>

      <div class="columns mt-4 mb-2">
         <div class="column col-12 h6 text-uppercase mb-2 mt-4">
            {{ t('application.clearAppData') }}
         </div>
         <div class="column col-12">
            {{ t('application.clearAppDataExplanation') }}
         </div>
         <div class="column col-12 text-right">
            <button
               class="btn btn-error d-inline-flex ml-auto"
               @click="isClearDataModal = true"
            >
               <BaseIcon
                  icon-name="trash"
                  class="mr-2"
                  :size="24"
               />
               <span>{{ t('application.clearAppData') }}</span>
            </button>
         </div>
      </div>

      <div v-if="isDevelopment" class="columns mt-4 mb-2">
         <div class="column col-12 h6 text-uppercase mb-2 mt-4">
            {{ t('application.debugConnections') }}
         </div>
         <div class="column col-12">
            {{ t('application.debugConnectionsExplanation') }}
         </div>
         <div class="column col-12 text-right">
            <button
               class="btn btn-dark d-inline-flex ml-auto"
               @click="applyDebug"
            >
               <BaseIcon
                  icon-name="brand:docker"
                  class="mr-2"
                  :size="24"
               />
               <span>{{ t('application.applyDebugConnections') }}</span>
            </button>
         </div>
      </div>
      <ModalSettingsDataExport
         v-if="isExportModal"
         @close="isExportModal = false"
      />
      <ModalSettingsDataImport
         v-if="isImportModal"
         @close="isImportModal = false"
      />
      <ConfirmModal
         v-if="isClearHistoryModal"
         :confirm-text="t('application.clearQueryHistory')"
         destructive
         @confirm="clearHistory"
         @hide="isClearHistoryModal = false"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1"
                  :size="24"
               /> {{ t('application.clearQueryHistory') }}
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('application.clearQueryHistoryConfirm') }}
            </div>
         </template>
      </ConfirmModal>
      <ConfirmModal
         v-if="isClearDataModal"
         :confirm-text="t('application.clearAndRestart')"
         destructive
         @confirm="clearAppData"
         @hide="isClearDataModal = false"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1"
                  :size="24"
               /> {{ t('application.clearAppData') }}
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('application.clearAppDataConfirm') }}
            </div>
         </template>
      </ConfirmModal>
   </div>
</template>
<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import ModalSettingsDataExport from '@/components/ModalSettingsDataExport.vue';
import ModalSettingsDataImport from '@/components/ModalSettingsDataImport.vue';
import Application from '@/ipc-api/Application';
import { useConnectionsStore } from '@/stores/connections';
import { useHistoryStore } from '@/stores/history';
import { useNotificationsStore } from '@/stores/notifications';
import { useScratchpadStore } from '@/stores/scratchpad';

const { t } = useI18n();

const isExportModal = ref(false);
const isImportModal = ref(false);
const isClearHistoryModal = ref(false);
const isClearDataModal = ref(false);
const isDevelopment = process.env.NODE_ENV === 'development';
const historyStore = useHistoryStore();

const clearHistory = () => {
   isClearHistoryModal.value = false;
   historyStore.clearHistory();
   useNotificationsStore().addNotification({ status: 'success', message: t('application.queryHistoryCleared') });
};

/** Antares restarts on success: only an error comes back */
const clearAppData = async () => {
   isClearDataModal.value = false;
   const result = await Application.clearAppData();
   if (result?.status === 'error')
      useNotificationsStore().addNotification({ status: 'error', message: result.response });
};

const applyDebug = () => {
   useConnectionsStore().applyDebugConnections();
   useScratchpadStore().applyDebugNotes();
   useNotificationsStore().addNotification({
      status: 'success',
      message: t('application.debugConnectionsApplied')
   });
};

</script>

<style lang="scss" scoped>
// Between moving the data (export, import) and deleting it
.data-divider {
  width: 4rem;
  height: 1px;
  margin: 1.6rem auto 0;
  background: var(--separator);
}
</style>
