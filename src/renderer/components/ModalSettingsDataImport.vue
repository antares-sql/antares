<template>
   <Teleport to="#window-content">
      <div class="modal modal-sm active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="download"
                        class="mr-1"
                        :size="24"
                     /> {{ t('application.importData') }}
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div v-if="!backup" class="modal-body pb-0">
               <div class="mb-2">
                  <div class="h6 mb-2">
                     {{ t('application.choseFile') }}
                  </div>
                  <BaseUploadInput
                     :model-value="filePath"
                     :message="t('general.browse')"
                     accept=".antares"
                     @clear="clearPath"
                     @change="filesChange($event)"
                  />
               </div>
               <div class="mb-2">
                  <div class="h6 mb-2">
                     {{ t('application.password') }}
                  </div>
                  <fieldset class="form-group" :class="{'has-error': isPasswordError}">
                     <div class="input-group">
                        <input
                           ref="passkey"
                           v-model="options.passkey"
                           :type="isPasswordVisible ? 'text' : 'password'"
                           class="form-input"
                           :placeholder="t('application.required')"
                           @keydown.enter.prevent="filePath && nextStep()"
                        >
                        <button
                           type="button"
                           class="btn btn-link input-group-addon"
                           @click="isPasswordVisible = !isPasswordVisible"
                        >
                           <BaseIcon
                              v-if="isPasswordVisible"
                              icon-name="eye"
                              class="mt-1 mx-1"
                              :size="16"
                           />
                           <BaseIcon
                              v-else
                              icon-name="eye+off"
                              class="mt-1 mx-1"
                              :size="16"
                           />
                        </button>
                     </div>
                     <span v-if="isPasswordError" class="form-input-hint">
                        {{ t('application.encryptionPasswordError') }}
                     </span>
                  </fieldset>
               </div>
            </div>
            <div
               v-else
               ref="sectionsElement"
               class="modal-body pb-0"
            >
               <div class="mb-2">
                  <div class="h6 mb-2">
                     {{ t('application.dataToImport') }}
                  </div>
                  <label
                     v-for="item in sections"
                     :key="item.section"
                     class="form-checkbox"
                  >
                     <input v-model="selectedSections[item.section]" type="checkbox">
                     <i class="form-icon" />
                     <span class="cut-text" :title="sectionLabel(item)">{{ sectionLabel(item) }}</span>
                  </label>
               </div>
               <div v-if="sections.some(({ section }) => section === 'connections')" class="mb-2">
                  <label class="form-checkbox">
                     <input
                        v-model="options.ignoreDuplicates"
                        type="checkbox"
                        :disabled="!selectedSections.connections"
                     >
                     <i class="form-icon" />
                     {{ t(`application.ignoreDuplicates`) }}
                  </label>
               </div>
            </div>
            <div v-if="!backup" class="modal-footer">
               <button
                  class="btn btn-link mr-2"
                  @click.stop="closeModal"
               >
                  {{ t('general.close') }}
               </button>
               <button
                  class="btn btn-primary mr-2"
                  :disabled="!filePath"
                  @click.prevent="nextStep()"
               >
                  {{ t('general.next') }}
               </button>
            </div>
            <div v-else class="modal-footer">
               <button
                  class="btn btn-link mr-2"
                  @click.stop="previousStep"
               >
                  {{ t('general.back') }}
               </button>
               <button
                  class="btn btn-primary mr-2"
                  :disabled="!hasSelection"
                  @click.prevent="importData()"
               >
                  {{ t('database.import') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { webUtils } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseUploadInput from '@/components/BaseUploadInput.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { BackupData, BackupSection, backupSections, importNotes, importTabs, matchConnections, readBackup } from '@/libs/dataBackup';
import { unproxify } from '@/libs/unproxify';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useScratchpadStore } from '@/stores/scratchpad';
import { useSettingsStore } from '@/stores/settings';
import { useThemesStore } from '@/stores/themes';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();
// No autofocus: these dialogs had none before getting the focus trap
const { trapRef } = useFocusTrap({ disableAutofocus: true });
const emit = defineEmits(['close']);

const { addNotification } = useNotificationsStore();

const connectionsStore = useConnectionsStore();
const { importConnections } = connectionsStore;
const { connections } = storeToRefs(connectionsStore);
const scratchpadStore = useScratchpadStore();
const settingsStore = useSettingsStore();
const themesStore = useThemesStore();
const workspacesStore = useWorkspacesStore();

const filePath = ref('');
const fileContent = ref(null);
const isPasswordVisible = ref(false);
const isPasswordError = ref(false);
const options = ref({
   passkey: '',
   ignoreDuplicates: true
});

const closeModal = () => {
   emit('close');
};

const filesChange = ({ target } : {target: HTMLInputElement }) => {
   const { files } = target;
   if (!files.length) return;

   const reader = new FileReader();
   reader.readAsText(files[0]);
   reader.onload = () => {
      fileContent.value = reader.result;
      filePath.value = webUtils.getPathForFile(files[0]);
   };
};

const clearPath = () => {
   filePath.value = '';
   fileContent.value = null;
};

/** Second step: the content of the file, whose sections the user picks */
const backup = ref<BackupData | null>(null);
const sectionsElement = ref<HTMLElement | null>(null);
const sections = computed(() => backup.value ? backupSections(backup.value) : []);
const selectedSections = ref<Partial<Record<BackupSection, boolean>>>({});
const hasSelection = computed(() => sections.value.some(({ section }) => selectedSections.value[section]));

const sectionLabel = ({ section, count, name }: { section: BackupSection; count?: number; name?: string }) => {
   const label = t(`application.importSection.${section}`);
   if (name) return `${label}: ${name}`;
   return count ? `${label} (${count})` : label;
};

const nextStep = async () => {
   if (options.value.passkey.length < 8) {
      isPasswordError.value = true;
      return;
   }
   isPasswordError.value = false;

   const result = readBackup(fileContent.value, options.value.passkey);
   if (result.status !== 'success') {
      addNotification({
         status: 'error',
         message: t(result.status === 'wrongFormat' ? 'application.wrongFileFormat' : 'application.wrongImportPassword')
      });
      return;
   }
   backup.value = result.data;
   selectedSections.value = Object.fromEntries(sections.value.map(({ section }) => [section, true]));

   // The button that had the focus is gone: keyboard users go on from the first choice
   if (isKeyboardModality()) {
      await nextTick();
      sectionsElement.value?.querySelector<HTMLInputElement>('input')?.focus();
   }
};

const previousStep = () => {
   backup.value = null;
};

const importData = () => {
   if (!backup.value) return;
   const importObj: BackupData = unproxify(backup.value);
   const selected = (section: BackupSection) => !!selectedSections.value[section];

   try {
      const withConnections = selected('connections');
      // Without the connections, notes and tabs still go to the connections already here that are equal
      const { uids, newConnections } = matchConnections(
         unproxify<ConnectionParams[]>(connections.value),
         importObj.connections ?? [],
         options.value.ignoreDuplicates || !withConnections
      );
      const newConnectionsUid = newConnections.map(c => c.uid);

      if (withConnections) {
         if (options.value.ignoreDuplicates) {
            importObj.connections = newConnections;
            importObj.connectionsOrder = (importObj.connectionsOrder ?? [])
               .filter(c => newConnectionsUid
                  .includes(c.uid) ||
                     (c.isFolder && c.connections.every(c => newConnectionsUid.includes(c))));
         }
         importConnections(importObj);
      }
      else
         for (const uid of newConnectionsUid) uids.delete(uid);

      if (importObj.notes && (selected('notes') || selected('queries'))) {
         const incoming = importObj.notes.filter(note => selected(note?.type === 'query' ? 'queries' : 'notes'));
         const notes = importNotes(scratchpadStore.connectionNotes, incoming, uids);
         if (notes.length) scratchpadStore.changeNotes([...notes, ...scratchpadStore.connectionNotes]);
      }

      if (importObj.tabs && selected('tabs')) {
         const tabs = importTabs(importObj.tabs, uids, uid => workspacesStore.getStoredTabs(uid).length > 0);
         for (const [uid, connectionTabs] of Object.entries(tabs))
            workspacesStore.importStoredTabs(uid, connectionTabs);
      }

      if (selected('settings')) {
         if (importObj.settings)
            settingsStore.applyImportedSettings(importObj.settings);

         // Shortcuts of another operating system (keys of a Mac on Windows...) are not applied
         const shortcuts = Array.isArray(importObj.shortcuts)
            ? importObj.shortcuts.filter(s => Array.isArray(s?.os) && s.os.includes(process.platform))
            : [];
         if (shortcuts.length)
            Application.updateShortcuts(shortcuts);
      }

      // Not awaited: a theme missing here may be downloaded from the gallery
      if (importObj.theme && selected('theme'))
         themesStore.importTheme(importObj.theme).catch(console.error);

      addNotification({
         status: 'success',
         message: t('application.dataImportSuccess')
      });
      closeModal();
   }
   catch (error) {
      console.error(error);
      addNotification({
         status: 'error',
         message: error.message
      });
   }
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      closeModal();
};

window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});

</script>

<style lang="scss" scoped>
.export-options {
  flex: 1;
  overflow: hidden;

  .left {
    display: flex;
    flex-direction: column;
    flex: 1;
  }
}

.workspace-query-results {
  flex: 1 0 1px;

  .table {
    width: 100% !important;
  }

  .form-checkbox {
    min-height: 0.8rem;
    padding: 0;

    .form-icon {
      top: 0.1rem;
    }
  }
}

.modal {
  .modal-body {
    max-height: 60vh;
    display: flex;
    flex-direction: column;
  }
}

</style>
