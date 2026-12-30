<template>
   <ConfirmModal
      :confirm-text="t('general.confirm')"
      size="medium"
      class="options-modal"
      :close-on-confirm="false"
      @confirm="confirmChecksChange"
      @hide="requestHide"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               class="mr-1"
               icon-name="table+check"
               :size="24"
            />
            <span class="cut-text">{{ t('database.tableChecks') }} "{{ table }}"</span>
         </div>
      </template>
      <template #sidebar>
         <div class="d-flex mb-2">
            <button class="btn btn-dark btn-sm p-vcentered" @click="addCheck">
               <BaseIcon
                  class="mr-1"
                  icon-name="circle-check+plus"
                  :size="24"
               />
               <span>{{ t('general.add') }}</span>
            </button>
            <button
               class="btn btn-dark btn-sm p-vcentered ml-2 mr-0"
               :title="t('database.discardChanges')"
               :disabled="!isUnsaved"
               @click.prevent="clearChanges"
            >
               <BaseIcon
                  class="mr-1"
                  icon-name="restore"
                  :size="24"
               />
               <span>{{ t('general.restore') }}</span>
            </button>
         </div>
         <div
            ref="checksPanel"
            v-listbox="t('database.tableChecks')"
            class="modal-sidebar-list pr-1"
         >
            <div
               v-for="check in checksProxy"
               :key="check._antares_id"
               class="tile tile-centered side-item c-hand mb-1 py-1 px-2"
               :class="{'selected-element': selectedCheckID === check._antares_id}"
               role="option"
               :aria-selected="selectedCheckID === check._antares_id"
               @click="selectCheck($event, check._antares_id)"
            >
               <div class="tile-icon">
                  <div
                     :class="{ 'badge': isItemChanged(check) }"
                     :title="isItemChanged(check) ? t('application.unsavedChanges') : null"
                  >
                     <BaseIcon
                        class="column-key"
                        icon-name="circle-check"
                        :size="18"
                     />
                  </div>
               </div>
               <div class="tile-content">
                  <div class="tile-title">
                     {{ check.name }}
                  </div>
                  <small v-if="hasProblem(check)" class="tile-subtitle text-error">{{ t('database.incomplete') }}</small>
                  <small
                     v-else
                     class="tile-subtitle text-gray d-inline-block cut-text"
                     style="width: 100%;"
                  >{{ check.clause }}</small>
               </div>
               <div class="tile-action">
                  <button
                     class="btn btn-link btn-action btn-sm remove-field mr-2"
                     tabindex="-1"
                     aria-hidden="true"
                     data-option-delete
                     :title="t('general.delete')"
                     @click.prevent="removeCheck(check._antares_id)"
                  >
                     <BaseIcon
                        icon-name="x"
                        :size="18"
                     />
                  </button>
               </div>
            </div>
         </div>
      </template>
      <template #body>
         <form
            v-if="selectedCheckObj"
         >
            <div class="form-group">
               <label class="form-label">
                  {{ t('general.name') }}
               </label>
               <input
                  v-model="selectedCheckObj.name"
                  class="form-input"
                  type="text"
               >
            </div>
            <div class="form-group" :class="{'has-error': hasProblem(selectedCheckObj, 'clause')}">
               <label class="form-label">
                  {{ t('database.checkClause') }}
               </label>
               <textarea
                  v-model="selectedCheckObj.clause"
                  class="form-input"
                  style="resize: vertical;"
                  rows="5"
               />
               <p v-if="hasProblem(selectedCheckObj, 'clause')" class="form-input-hint">
                  {{ t('database.writeCheckClause') }}
               </p>
            </div>
         </form>
         <div v-if="!checksProxy.length" class="empty">
            <div class="empty-icon">
               <BaseIcon
                  class="mr-1"
                  icon-name="circle-check"
                  :size="48"
               />
            </div>
            <p class="empty-title h5">
               {{ t('database.thereAreNoTableChecks') }}
            </p>
            <div class="empty-action">
               <button class="btn btn-primary" @click="addCheck">
                  {{ t('database.createNewCheck') }}
               </button>
            </div>
         </div>
         <p class="text-assistive" role="alert">
            {{ alertText }}
         </p>
         <ModalDiscardChanges
            v-if="isDiscardModal"
            :message="t('application.discardUnsavedWindowChanges')"
            @confirm="emit('hide')"
            @close="isDiscardModal = false"
         />
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { TableCheck } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { computed, onMounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import ModalDiscardChanges from '@/components/ModalDiscardChanges.vue';
import { useConfirmValidation } from '@/composables/useConfirmValidation';
import { useUnconfirmedChanges } from '@/composables/useUnconfirmedChanges';

const { t } = useI18n();

const props = defineProps({
   localChecks: Array,
   /** Of the saved table: Restore goes back to it */
   savedChecks: { type: Array, default: (): unknown[] => [] },
   table: String,
   workspace: Object
});

const emit = defineEmits(['hide', 'checks-update']);

const checksPanel: Ref<HTMLDivElement> = ref(null);
const checksProxy: Ref<TableCheck[]> = ref([]);
const selectedCheckID = ref('');

const selectedCheckObj = computed(() => checksProxy.value.find(index => index._antares_id === selectedCheckID.value));
const { isUnsaved, isDiscardModal, isItemChanged, markConfirmed, requestHide } =
   useUnconfirmedChanges(() => props.localChecks as TableCheck[], checksProxy, () => emit('hide'), () => props.savedChecks as TableCheck[]);

const { hasProblem, firstIncomplete, alertText } = useConfirmValidation(
   checksProxy,
   check => check.clause.trim().length ? [] : ['clause'],
   () => t('database.completeHighlightedFields')
);

const confirmChecksChange = () => {
   // An incomplete check is not dropped silently: the modal stays open on it
   const incomplete = firstIncomplete();
   if (incomplete) {
      selectedCheckID.value = incomplete._antares_id;
      return;
   }

   markConfirmed();
   emit('checks-update', checksProxy.value);
   requestHide();
};

const selectCheck = (event: MouseEvent, id: string) => {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   if (selectedCheckID.value !== id && !(event.target as any).classList.contains('remove-field'))
      selectedCheckID.value = id;
};

const addCheck = () => {
   const uid = uidGen();
   checksProxy.value = [...checksProxy.value, {
      _antares_id: uid,
      name: `CHK_${uid.substring(0, 4)}`,
      clause: ''
   }];

   if (checksProxy.value.length === 1)
      resetSelectedID();

   setTimeout(() => {
      checksPanel.value.scrollTop = checksPanel.value.scrollHeight + 60;
      selectedCheckID.value = uid;
   }, 20);
};

const removeCheck = (id: string) => {
   checksProxy.value = checksProxy.value.filter(index => index._antares_id !== id);

   if (selectedCheckID.value === id && checksProxy.value.length)
      resetSelectedID();
};

const clearChanges = () => {
   checksProxy.value = JSON.parse(JSON.stringify(props.savedChecks));
   if (!checksProxy.value.some(index => index._antares_id === selectedCheckID.value))
      resetSelectedID();
};

const resetSelectedID = () => {
   selectedCheckID.value = checksProxy.value.length ? checksProxy.value[0]._antares_id : '';
};

onMounted(() => {
   checksProxy.value = JSON.parse(JSON.stringify(props.localChecks));

   if (checksProxy.value.length)
      resetSelectedID();
});
</script>

<style lang="scss" scoped>
.tile {
  .tile-action {
    opacity: 0;
    transition: opacity 0.2s;
  }

  &:hover {
    .tile-action {
      opacity: 1;
    }
  }
}

.tile-action {
  align-self: center;
}

.remove-field svg {
  pointer-events: none;
}
</style>
