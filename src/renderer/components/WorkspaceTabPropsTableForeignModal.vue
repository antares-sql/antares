<template>
   <ConfirmModal
      :confirm-text="t('general.confirm')"
      size="medium"
      class="options-modal"
      :close-on-confirm="false"
      @confirm="confirmForeignsChange"
      @hide="requestHide"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               class="mr-1"
               icon-name="key+arrow"
               :size="24"
            />
            <span class="cut-text">{{ t('database.foreignKeys') }} "{{ table }}"</span>
         </div>
      </template>
      <template #sidebar>
         <div class="d-flex mb-2">
            <button class="btn btn-dark btn-sm p-vcentered" @click="addForeign">
               <BaseIcon
                  class="mr-1"
                  icon-name="link+plus"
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
            ref="indexesPanel"
            v-listbox="t('database.foreignKeys')"
            class="modal-sidebar-list pr-1"
         >
            <div
               v-for="foreign in foreignProxy"
               :key="foreign._antares_id"
               class="tile tile-centered side-item c-hand mb-1 py-1 px-2"
               :class="{'selected-element': selectedForeignID === foreign._antares_id}"
               role="option"
               :aria-selected="selectedForeignID === foreign._antares_id"
               @click="selectForeign($event, foreign._antares_id)"
            >
               <div class="tile-icon">
                  <div
                     :class="{ 'badge': isItemChanged(foreign) }"
                     :title="isItemChanged(foreign) ? t('application.unsavedChanges') : null"
                  >
                     <BaseIcon
                        icon-name="key+arrow"
                        :size="18"
                     />
                  </div>
               </div>
               <div class="tile-content">
                  <div class="tile-title">
                     {{ foreign.constraintName }}
                  </div>
                  <small v-if="hasProblem(foreign)" class="tile-subtitle text-error">{{ t('database.incomplete') }}</small>
                  <small v-else class="tile-subtitle text-gray d-flex">
                     <BaseIcon
                        class="mt-1 mr-1"
                        icon-name="link"
                        :size="18"
                     />
                     <div class="fk-details-wrapper">
                        <span v-if="foreign.table !== ''" class="fk-details">
                           <BaseIcon
                              class="mr-1"
                              icon-name="table"
                              :size="14"
                              :style="'min-width:14px'"
                           />
                           <span>{{ foreign.table }}.{{ foreign.field }}</span>
                        </span>
                        <span v-if="foreign.refTable !== ''" class="fk-details">
                           <BaseIcon
                              class="mr-1"
                              icon-name="table"
                              :size="14"
                              :style="'min-width:14px'"
                           />
                           <span>{{ foreign.refTable }}.{{ foreign.refField }}</span>
                        </span>
                     </div>
                  </small>
               </div>
               <div class="tile-action">
                  <button
                     class="btn btn-link btn-action btn-sm remove-field mr-2"
                     tabindex="-1"
                     aria-hidden="true"
                     data-option-delete
                     :title="t('general.delete')"
                     @click.prevent="removeIndex(foreign._antares_id)"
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
            v-if="selectedForeignObj"
         >
            <div class="form-group">
               <label class="form-label">
                  {{ t('general.name') }}
               </label>
               <input
                  v-model="selectedForeignObj.constraintName"
                  class="form-input"
                  type="text"
               >
            </div>
            <div class="form-group" :class="{'has-error': hasProblem(selectedForeignObj, 'field')}">
               <label class="form-label">
                  {{ t('database.field', 1) }}
               </label>
               <p v-if="hasProblem(selectedForeignObj, 'field')" class="form-input-hint mt-0 mb-1">
                  {{ t('database.selectAField') }}
               </p>
               <div class="fields-list">
                  <label
                     v-for="(field, i) in fields"
                     :key="`${field.name}-${i}`"
                     class="form-checkbox m-0"
                     @click.prevent="toggleField(field.name)"
                  >
                     <input type="checkbox" :checked="selectedForeignObj.field === field.name">
                     <i class="form-icon" /> {{ field.name }}
                  </label>
               </div>
            </div>
            <div class="form-group" :class="{'has-error': hasProblem(selectedForeignObj, 'refTable')}">
               <label class="form-label">
                  {{ t('database.referenceTable') }}
               </label>
               <BaseSelect
                  v-model="selectedForeignObj.refTable"
                  :options="schemaTables"
                  :loading="schemaTablesLoading"
                  option-label="name"
                  option-track-by="name"
                  class="form-select"
                  @change="reloadRefFields"
               />
               <p v-if="hasProblem(selectedForeignObj, 'refTable')" class="form-input-hint">
                  {{ t('database.selectReferenceTable') }}
               </p>
            </div>
            <div class="form-group" :class="{'has-error': hasProblem(selectedForeignObj, 'refField')}">
               <label class="form-label">
                  {{ t('database.referenceField') }}
               </label>
               <p v-if="hasProblem(selectedForeignObj, 'refField')" class="form-input-hint mt-0 mb-1">
                  {{ t('database.selectReferenceField') }}
               </p>
               <div class="fields-list">
                  <label
                     v-for="(field, i) in refFields[selectedForeignID]"
                     :key="`${field.name}-${i}`"
                     class="form-checkbox m-0"
                     @click.prevent="toggleRefField(field.name)"
                  >
                     <input type="checkbox" :checked="selectedForeignObj.refField === field.name && selectedForeignObj.refTable === field.table">
                     <i class="form-icon" /> {{ field.name }}
                  </label>
               </div>
            </div>
            <div class="form-group">
               <label class="form-label">
                  {{ t('database.onUpdate') }}
               </label>
               <BaseSelect
                  v-model="selectedForeignObj.onUpdate"
                  :options="foreignActions"
                  class="form-select"
               />
            </div>
            <div class="form-group">
               <label class="form-label">
                  {{ t('database.onDelete') }}
               </label>
               <BaseSelect
                  v-model="selectedForeignObj.onDelete"
                  :options="foreignActions"
                  class="form-select"
               />
            </div>
         </form>

         <div v-if="!foreignProxy.length" class="empty">
            <div class="empty-icon">
               <BaseIcon
                  class="mr-1"
                  icon-name="key+arrow"
                  :size="48"
               />
            </div>
            <p class="empty-title h5">
               {{ t('database.thereAreNoForeign') }}
            </p>
            <div class="empty-action">
               <button class="btn btn-primary" @click="addForeign">
                  {{ t('database.createNewForeign') }}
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
import { TableField, TableForeign } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { computed, onMounted, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalDiscardChanges from '@/components/ModalDiscardChanges.vue';
import { useConfirmValidation } from '@/composables/useConfirmValidation';
import { useUnconfirmedChanges } from '@/composables/useUnconfirmedChanges';
import Tables from '@/ipc-api/Tables';
import { useNotificationsStore } from '@/stores/notifications';

const { t } = useI18n();

const props = defineProps({
   localKeyUsage: Array,
   /** Of the saved table: Restore goes back to it */
   savedKeyUsage: { type: Array, default: (): unknown[] => [] },
   connection: Object,
   table: String,
   schema: String,
   schemaTables: Array,
   /** The tables of the schema are being loaded */
   schemaTablesLoading: Boolean,
   fields: Array as Prop<TableField[]>,
   workspace: Object
});

const emit = defineEmits(['foreigns-update', 'hide']);

const { addNotification } = useNotificationsStore();

const indexesPanel: Ref<HTMLDivElement> = ref(null);
const foreignProxy: Ref<TableForeign[]> = ref([]);
const selectedForeignID = ref('');
const refFields = ref({} as Record<string, TableField[]>);

const { hasProblem, firstIncomplete, alertText } = useConfirmValidation(
   foreignProxy,
   foreign => [
      !foreign.field && 'field',
      !foreign.refTable && 'refTable',
      !foreign.refField && 'refField'
   ].filter(Boolean) as string[],
   () => t('database.completeHighlightedFields')
);
const foreignActions = computed(() => props.workspace.customizations.foreignActions);
const selectedForeignObj = computed(() => foreignProxy.value.find(foreign => foreign._antares_id === selectedForeignID.value));
const { isUnsaved, isDiscardModal, isItemChanged, markConfirmed, requestHide } =
   useUnconfirmedChanges(() => props.localKeyUsage as TableForeign[], foreignProxy, () => emit('hide'), () => props.savedKeyUsage as TableForeign[]);

const confirmForeignsChange = () => {
   // An incomplete foreign key is not dropped silently: the modal stays open on it
   const incomplete = firstIncomplete();
   if (incomplete) {
      if (selectedForeignID.value !== incomplete._antares_id) {
         selectedForeignID.value = incomplete._antares_id;
         getRefFields();
      }
      return;
   }

   markConfirmed();
   emit('foreigns-update', foreignProxy.value);
   requestHide();
};

const selectForeign = (event: MouseEvent, id: string) => {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   if (selectedForeignID.value !== id && !(event.target as any).classList.contains('remove-field')) {
      selectedForeignID.value = id;
      getRefFields();
   }
};

const addForeign = () => {
   const uid = uidGen();
   foreignProxy.value = [...foreignProxy.value, {
      _antares_id: uid,
      constraintName: `FK_${uid.substring(0, 4)}`,
      refSchema: props.schema,
      table: props.table,
      refTable: '',
      field: '',
      refField: '',
      onUpdate: foreignActions.value[0],
      onDelete: foreignActions.value[0]
   }];

   if (foreignProxy.value.length === 1)
      resetSelectedID();

   setTimeout(() => {
      indexesPanel.value.scrollTop = indexesPanel.value.scrollHeight + 60;
      selectedForeignID.value = uid;
   }, 20);
};

const removeIndex = (id: string) => {
   foreignProxy.value = foreignProxy.value.filter(foreign => foreign._antares_id !== id);

   if (selectedForeignID.value === id && foreignProxy.value.length)
      resetSelectedID();
};

const clearChanges = () => {
   foreignProxy.value = JSON.parse(JSON.stringify(props.savedKeyUsage));
   if (!foreignProxy.value.some(foreign => foreign._antares_id === selectedForeignID.value))
      resetSelectedID();
};

const toggleField = (field: string) => {
   foreignProxy.value = foreignProxy.value.map(foreign => {
      if (foreign._antares_id === selectedForeignID.value)
         foreign.field = field;

      return foreign;
   });
};

const toggleRefField = (field: string) => {
   foreignProxy.value = foreignProxy.value.map(foreign => {
      if (foreign._antares_id === selectedForeignID.value)
         foreign.refField = field;

      return foreign;
   });
};

const resetSelectedID = () => {
   selectedForeignID.value = foreignProxy.value.length ? foreignProxy.value[0]._antares_id : '';
};

const getRefFields = async () => {
   if (!selectedForeignObj.value.refTable) return;

   const params = {
      uid: props.connection.uid,
      schema: selectedForeignObj.value.refSchema,
      table: selectedForeignObj.value.refTable
   };

   try { // Field data
      const { status, response } = await Tables.getTableColumns(params);
      if (status === 'success') {
         refFields.value = {
            ...refFields.value,
            [selectedForeignID.value]: response
         };
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }
};

const reloadRefFields = () => {
   selectedForeignObj.value.refSchema = props.schema; // The tables in the list are the ones of this schema
   selectedForeignObj.value.refField = '';
   getRefFields();
};

onMounted(() => {
   foreignProxy.value = JSON.parse(JSON.stringify(props.localKeyUsage));

   if (foreignProxy.value.length)
      resetSelectedID();

   if (selectedForeignObj.value)
      getRefFields();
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

.fields-list {
  max-height: 120px;
  overflow: auto;
}

.tile-action {
  align-self: center;
}

.remove-field svg {
  pointer-events: none;
}

.fk-details-wrapper {
  max-width: calc(100% - 1rem);

  .fk-details {
    display: flex;
    line-height: 1;
    align-items: baseline;
    align-items: center;

    > span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      display: block;
      padding-bottom: 2px;
    }
  }
}

</style>
