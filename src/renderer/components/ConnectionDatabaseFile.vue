<template>
   <div v-if="!isMemory" class="form-group columns">
      <div class="column col-5 col-sm-12">
         <label class="form-label cut-text">{{ t('database.database') }}</label>
      </div>
      <div class="column col-7 col-sm-12 database-file">
         <BaseUploadInput
            :model-value="databasePath"
            message=""
            :title="databasePath || t('general.browse')"
            @clear="databasePath = ''"
            @change="selectFile"
         />
         <button
            v-if="customizations.newDatabaseFile"
            type="button"
            class="btn btn-gray"
            :title="t('connection.newDatabaseFileHint')"
            :aria-label="t('connection.newDatabaseFileHint')"
            @click="createFile"
         >
            <BaseIcon icon-name="file+plus" :size="18" />
         </button>
      </div>
   </div>
   <div v-if="customizations.memoryDatabase" class="form-group columns mb-0">
      <div class="column col-5 col-sm-12" />
      <div class="column col-7 col-sm-12">
         <label class="form-checkbox form-inline my-0">
            <input
               type="checkbox"
               :checked="isMemory"
               :aria-describedby="isMemory ? 'memory-database-hint' : null"
               @change="toggleMemory"
            ><i class="form-icon" /> {{ t('connection.memoryDatabase') }}
         </label>
         <p
            v-if="isMemory"
            id="memory-database-hint"
            class="memory-hint"
         >
            {{ t('connection.memoryDatabaseHint') }}
         </p>
      </div>
   </div>
</template>

<script setup lang="ts">
import { ClientCode } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { isMemoryDatabase, MEMORY_DATABASE } from 'common/libs/fileDatabases';
import { webUtils } from 'electron';
import { computed, Prop } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseUploadInput from '@/components/BaseUploadInput.vue';
import Application from '@/ipc-api/Application';
import Connection from '@/ipc-api/Connection';
import { useNotificationsStore } from '@/stores/notifications';

/** Database of a file connection: a file that exists, a new one or a database in memory */
const props = defineProps({
   client: String as Prop<ClientCode>,
   clientName: String,
   customizations: Object as Prop<Customizations>
});

const databasePath = defineModel<string>('databasePath');
const readonly = defineModel<boolean>('readonly');

const { t } = useI18n();
const { addNotification } = useNotificationsStore();

const isMemory = computed(() => isMemoryDatabase(databasePath.value));

/** Put back if the user changes their mind about the database in memory */
let lastFile = '';

const selectFile = (event: Event & { target: HTMLInputElement }) => {
   const { files } = event.target;
   if (files.length) databasePath.value = webUtils.getPathForFile(files[0]);
};

const toggleMemory = () => {
   if (isMemory.value)
      databasePath.value = lastFile;
   else {
      lastFile = databasePath.value;
      databasePath.value = MEMORY_DATABASE;
      readonly.value = false; // It would stay empty
   }
};

const createFile = async () => {
   const { canceled, filePath } = await Application.showSaveDialog({
      title: t('connection.newDatabaseFileHint'),
      filters: [{ name: props.clientName, extensions: [...props.customizations.newDatabaseFile] }]
   });
   if (canceled || !filePath) return;

   const { status, response } = await Connection.createDatabaseFile({ client: props.client, databasePath: filePath });
   if (status === 'error')
      addNotification({ status: 'error', message: String(response) });
   else if (response === 'exists')
      addNotification({ status: 'error', message: t('connection.databaseFileExists', { file: filePath.split(/[\\/]/).pop() }) });
   else
      databasePath.value = filePath;
};
</script>

<style lang="scss" scoped>
.database-file {
  display: flex;
  gap: 0.4rem;

  .file-uploader {
    min-width: 0;
  }

  .btn {
    display: flex;
    align-items: center;
    flex: none;
  }
}

// Readable: it is about losing data
.memory-hint {
  margin: 0;
  font-size: 0.9em;
}
</style>
