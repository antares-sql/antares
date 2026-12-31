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
                        icon-name="database+plus"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.createNewDatabase') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body pb-0">
               <div class="content">
                  <form class="form-horizontal" @submit.prevent="createDatabase">
                     <div class="form-group">
                        <div class="col-3">
                           <label class="form-label" for="new-database-name">{{ t('general.name') }}</label>
                        </div>
                        <div class="col-9">
                           <input
                              id="new-database-name"
                              ref="firstInput"
                              v-model.trim="name"
                              class="form-input"
                              type="text"
                              required
                              :placeholder="t('database.databaseName')"
                           >
                        </div>
                     </div>
                  </form>
               </div>
            </div>
            <div class="modal-footer">
               <button
                  class="btn btn-primary mr-2"
                  :class="{'loading': isLoading}"
                  :disabled="!name"
                  @click.stop="createDatabase"
               >
                  {{ t('general.add') }}
               </button>
               <button class="btn btn-link" @click.stop="closeModal">
                  {{ t('general.close') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Databases from '@/ipc-api/Databases';
import { useNotificationsStore } from '@/stores/notifications';

const { t } = useI18n();

const props = defineProps<{ uid: string }>();
const emit = defineEmits(['created', 'close']);

const { addNotification } = useNotificationsStore();
const { trapRef } = useFocusTrap();

const firstInput: Ref<HTMLInputElement> = ref(null);
const isLoading = ref(false);
const name = ref('');

/** After an error the window stays open, to correct the name */
const createDatabase = async () => {
   if (!name.value || isLoading.value) return;

   isLoading.value = true;
   const created = name.value;
   try {
      const { status, response } = await Databases.createDatabase({ uid: props.uid, name: created });

      if (status === 'success') {
         closeModal();
         emit('created', created);
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }
   isLoading.value = false;
};

const closeModal = () => {
   emit('close');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      closeModal();
};

window.addEventListener('keydown', onKey);
setTimeout(() => {
   firstInput.value?.focus();
}, 20);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});
</script>

<style scoped lang="scss">
  .modal-container {
    max-width: 360px;
  }
</style>
