<template>
   <Teleport to="#window-content">
      <div class="modal active">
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
                        icon-name="table+down"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.newTableFromFile') }}</span>
                  </div>
               </div>
               <a
                  v-if="!isCreating"
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body pb-0">
               <form @submit.prevent>
                  <fieldset class="modal-fields m-0" :disabled="isCreating">
                     <div class="form-group">
                        <label class="form-label">{{ t('database.dataFile') }}</label>
                        <BaseUploadInput
                           :model-value="filePath"
                           message=""
                           :title="filePath"
                           :accept="accept"
                           :max-length="32"
                           :clearable="false"
                           @change="selectFile"
                        />
                     </div>
                     <div class="form-group">
                        <label class="form-label">{{ t('general.name') }}</label>
                        <input
                           ref="nameInput"
                           v-model="tableName"
                           class="form-input"
                           type="text"
                           required
                           @keydown.enter.prevent="createTable"
                        >
                     </div>
                     <template v-if="isCsvFile(filePath)">
                        <div class="form-group">
                           <label class="form-label">{{ t('database.fileEncoding') }}</label>
                           <BaseSelect
                              :model-value="options.encoding"
                              class="form-select"
                              :options="encodings"
                              @update:model-value="setOptions({ encoding: $event })"
                           />
                        </div>
                        <div class="form-group">
                           <label class="form-label">{{ t('database.numbersFormat') }}</label>
                           <BaseSelect
                              :model-value="options.decimal"
                              class="form-select"
                              :options="decimals"
                              @update:model-value="setOptions({ decimal: $event })"
                           />
                        </div>
                     </template>
                  </fieldset>
               </form>
               <div class="file-preview" :aria-busy="isLoading">
                  <p class="file-preview-title">
                     {{ t('database.filePreview') }}
                  </p>
                  <p
                     v-if="error"
                     class="file-preview-error"
                     role="alert"
                  >
                     {{ error }}
                  </p>
                  <BaseDataTable
                     v-else-if="preview"
                     class="file-preview-table"
                     :class="{'is-loading': isLoading}"
                     :label="t('database.filePreview')"
                     :columns="preview.columns"
                     :rows="preview.rows"
                     show-types
                  />
               </div>
            </div>
            <div class="modal-footer">
               <button
                  class="btn btn-primary mr-2"
                  :class="{'loading': isCreating}"
                  :disabled="!canCreate"
                  @click.stop="createTable"
               >
                  {{ t('database.createTable') }}
               </button>
               <button class="btn btn-link" @click.stop="isCreating ? cancelCreation() : closeModal()">
                  {{ t('general.cancel') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { CsvOptions, DataFilePreview } from 'common/interfaces/dataFiles';
import { isCsvFile, tableNameOf } from 'common/libs/fileDatabases';
import { uidGen } from 'common/libs/uidGen';
import { webUtils } from 'electron';
import { computed, onBeforeUnmount, onMounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseDataTable from '@/components/BaseDataTable.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseUploadInput from '@/components/BaseUploadInput.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Schema from '@/ipc-api/Schema';
import Tables from '@/ipc-api/Tables';
import { progressiveName } from '@/libs/progressiveName';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const props = defineProps({
   uid: String,
   schema: String,
   file: String
});

const emit = defineEmits(['close', 'created']);

const { t } = useI18n();
const { trapRef } = useFocusTrap({ disableAutofocus: true });
const { addNotification } = useNotificationsStore();
const { getWorkspace } = useWorkspacesStore();

const workspace = computed(() => getWorkspace(props.uid));
const accept = computed(() => workspace.value.customizations.dataFiles.map(extension => `.${extension.split('.').pop()}`).join(','));

const encodings = [
   { value: 'utf-8', label: 'UTF-8' },
   { value: 'utf-16', label: 'UTF-16' },
   { value: 'latin-1', label: 'Latin-1 (ISO 8859-1)' },
   { value: 'windows-1252', label: 'Windows-1252' }
];
const decimals = [
   { value: '.', label: '1,234.56' },
   { value: ',', label: '1.234,56' }
];

const nameInput: Ref<HTMLInputElement> = ref(null);
const filePath = ref('');
const tableName = ref('');
const options = ref<CsvOptions>({ encoding: 'utf-8', decimal: '.' });
const preview = ref<DataFilePreview>(null);
const error = ref('');
const isLoading = ref(false);
const isCreating = ref(false);

const canCreate = computed(() => !!preview.value && !error.value && !isLoading.value && !isCreating.value && !!tableName.value.trim());

/** Only the last request counts: the file or the options can change while the previous one is read */
let lastRequest = 0;

const loadPreview = async (csvOptions?: CsvOptions) => {
   const request = ++lastRequest;
   isLoading.value = true;
   const { status, response } = await Tables.previewDataFile({ uid: props.uid, file: filePath.value, options: csvOptions });
   if (request !== lastRequest) return;

   isLoading.value = false;
   error.value = status === 'error' ? String(response) : '';
   if (status === 'success') {
      preview.value = response;
      if (response.options) options.value = response.options;
   }
};

const setOptions = (changes: Partial<CsvOptions>) => {
   options.value = { ...options.value, ...changes };
   loadPreview({ ...options.value });
};

const setFile = (path: string) => {
   filePath.value = path;
   preview.value = null;

   const names = (workspace.value.structure.find(({ name }) => name === props.schema)?.tables ?? []).map(({ name }) => name);
   const name = tableNameOf(workspace.value.customizations, path);
   tableName.value = names.some(used => used.toLowerCase() === name.toLowerCase()) ? progressiveName(name, names) : name;
   loadPreview();
};

const selectFile = (event: Event & { target: HTMLInputElement }) => {
   const { files } = event.target;
   if (files.length) setFile(webUtils.getPathForFile(files[0]));
};

let creationTab = '';
let isCancelled = false;

const createTable = async () => {
   if (!canCreate.value) return;
   const table = tableName.value.trim();
   isCreating.value = true;
   isCancelled = false;
   creationTab = uidGen('T');

   const { status, response } = await Tables.createTableFromFile({
      uid: props.uid,
      schema: props.schema,
      table,
      file: filePath.value,
      options: preview.value.options ? { ...options.value } : undefined,
      tabUid: creationTab
   });

   isCreating.value = false;
   if (status === 'success')
      emit('created', table);
   else if (!isCancelled)
      addNotification({ status: 'error', message: String(response) });
};

/** Big files take a while: the table is not created */
const cancelCreation = () => {
   isCancelled = true;
   Schema.killTabQuery({ uid: props.uid, tabUid: creationTab });
};

const closeModal = () => {
   if (!isCreating.value) emit('close');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape') closeModal();
};

window.addEventListener('keydown', onKey);
setFile(props.file);
onMounted(() => nameInput.value.select());
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped lang="scss">
.modal-container {
  max-width: 720px;
}

.file-preview {
  margin-top: 0.8rem;
  min-height: 210px; // Doesn't jump while the options change

  .file-preview-title {
    margin: 0 0 0.2rem;
  }

  .file-preview-table {
    max-height: 280px;
    transition: opacity 0.15s;

    &.is-loading {
      opacity: 0.5;
    }
  }
}

.file-preview-error {
  margin: 0;
  color: var(--error);
  max-height: 190px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
