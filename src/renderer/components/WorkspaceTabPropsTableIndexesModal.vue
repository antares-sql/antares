<template>
   <ConfirmModal
      :confirm-text="t('general.confirm')"
      size="medium"
      class="options-modal"
      :close-on-confirm="false"
      @confirm="confirmIndexesChange"
      @hide="requestHide"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               class="mr-1"
               icon-name="key"
               :size="24"
            />
            <span class="cut-text">{{ t('database.indexes') }} "{{ table }}"</span>
         </div>
      </template>
      <template #sidebar>
         <div class="d-flex mb-2">
            <button class="btn btn-dark btn-sm p-vcentered" @click="addIndex">
               <BaseIcon
                  class="mr-1"
                  icon-name="key+plus"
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
            v-listbox="t('database.indexes')"
            class="modal-sidebar-list pr-1"
         >
            <div
               v-for="index in indexesProxy"
               :key="index._antares_id"
               class="tile tile-centered side-item c-hand mb-1 py-1 px-2"
               :class="{'selected-element': selectedIndexID === index._antares_id}"
               role="option"
               :aria-selected="selectedIndexID === index._antares_id"
               @click="selectIndex($event, index._antares_id)"
            >
               <div class="tile-icon">
                  <div
                     :class="{ 'badge': isItemChanged(index) }"
                     :title="isItemChanged(index) ? t('application.unsavedChanges') : null"
                  >
                     <BaseIcon
                        class="column-key"
                        icon-name="key"
                        :class="`key-${index.type}`"
                        :size="18"
                     />
                  </div>
               </div>
               <div class="tile-content">
                  <div class="tile-title">
                     {{ index.name }}
                  </div>
                  <small v-if="hasProblem(index)" class="tile-subtitle text-error">{{ t('database.incomplete') }}</small>
                  <small v-else class="tile-subtitle text-gray">{{ index.type }}{{ canBePartial(index) && index.where ? ' · WHERE' : '' }} · {{ index.fields.length }} {{ t('database.field', index.fields.length) }}</small>
               </div>
               <div class="tile-action">
                  <button
                     class="btn btn-link btn-action btn-sm remove-field mr-2"
                     tabindex="-1"
                     aria-hidden="true"
                     data-option-delete
                     :title="t('general.delete')"
                     @click.prevent="removeIndex(index._antares_id)"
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
            v-if="selectedIndexObj"
         >
            <div class="form-group">
               <label class="form-label">
                  {{ t('general.name') }}
               </label>
               <input
                  v-model="selectedIndexObj.name"
                  class="form-input"
                  type="text"
               >
            </div>
            <div class="form-group">
               <label class="form-label">
                  {{ t('database.type') }}
               </label>
               <BaseSelect
                  v-model="selectedIndexObj.type"
                  :options="indexTypes"
                  :option-disabled="(opt: any) => opt === 'PRIMARY' && hasPrimary"
                  class="form-select"
               />
            </div>
            <div v-if="canBePartial(selectedIndexObj)" class="form-group">
               <label class="form-label">
                  {{ t('database.indexCondition') }}
               </label>
               <div class="input-group">
                  <span class="input-group-addon">WHERE</span>
                  <input
                     v-model="selectedIndexObj.where"
                     class="form-input"
                     type="text"
                     spellcheck="false"
                     :placeholder="t('database.partialIndexHint')"
                  >
               </div>
            </div>
            <div class="form-group" :class="{'has-error': hasProblem(selectedIndexObj, 'fields')}">
               <label class="form-label">
                  {{ t('database.field', fields.length) }}
               </label>
               <p v-if="hasProblem(selectedIndexObj, 'fields')" class="form-input-hint mt-0 mb-1">
                  {{ t('database.selectAtLeastOneField') }}
               </p>
               <div class="fields-list">
                  <label
                     v-for="(field, i) in fields"
                     :key="`${field.name}-${i}`"
                     class="form-checkbox m-0"
                     @click.prevent="toggleField(field.name)"
                  >
                     <input type="checkbox" :checked="fieldPosition(field.name) > 0">
                     <i class="form-icon field-order"><span v-if="fieldPosition(field.name)">{{ fieldPosition(field.name) }}</span></i> {{ field.name }}
                  </label>
               </div>
            </div>
         </form>
         <div v-if="!indexesProxy.length" class="empty">
            <div class="empty-icon">
               <BaseIcon
                  class="mr-1"
                  icon-name="key"
                  :size="48"
               />
            </div>
            <p class="empty-title h5">
               {{ t('database.thereAreNoIndexes') }}
            </p>
            <div class="empty-action">
               <button class="btn btn-primary" @click="addIndex">
                  {{ t('database.createNewIndex') }}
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
import { TableField, TableIndex } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { computed, onMounted, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalDiscardChanges from '@/components/ModalDiscardChanges.vue';
import { useConfirmValidation } from '@/composables/useConfirmValidation';
import { useUnconfirmedChanges } from '@/composables/useUnconfirmedChanges';

const { t } = useI18n();

const props = defineProps({
   localIndexes: Array,
   /** Of the saved table: Restore goes back to it */
   savedIndexes: { type: Array, default: (): unknown[] => [] },
   table: String,
   fields: Array as Prop<TableField[]>,
   workspace: Object,
   indexTypes: Array as Prop<string[]>
});

const emit = defineEmits(['hide', 'indexes-update']);

const indexesPanel: Ref<HTMLDivElement> = ref(null);
const indexesProxy: Ref<TableIndex[]> = ref([]);
const selectedIndexID = ref('');

const selectedIndexObj = computed(() => indexesProxy.value.find(index => index._antares_id === selectedIndexID.value));
const { isUnsaved, isDiscardModal, isItemChanged, markConfirmed, requestHide } =
   useUnconfirmedChanges(() => props.localIndexes as TableIndex[], indexesProxy, () => emit('hide'), () => props.savedIndexes as TableIndex[]);
const { hasProblem, firstIncomplete, alertText } = useConfirmValidation(
   indexesProxy,
   index => index.fields.length ? [] : ['fields'],
   () => t('database.completeHighlightedFields')
);
const hasPrimary = computed(() => indexesProxy.value.some(index => ['PRIMARY', 'PRIMARY KEY'].includes(index.type)));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const canBePartial = (index: any) => props.workspace.customizations.partialIndexes && !['PRIMARY', 'PRIMARY KEY'].includes(index.type);

const confirmIndexesChange = () => {
   // An incomplete index is not dropped silently: the modal stays open on it
   const incomplete = firstIncomplete();
   if (incomplete) {
      selectedIndexID.value = incomplete._antares_id;
      return;
   }

   markConfirmed();
   indexesProxy.value = indexesProxy.value
      .map(index => {
         const where = canBePartial(index) ? index.where?.trim().replace(/^WHERE\s+/i, '') : '';
         if (where) index.where = where;
         else delete index.where;
         return index;
      });
   emit('indexes-update', indexesProxy.value);
   requestHide();
};

const selectIndex = (event: MouseEvent, id: string) => {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   if (selectedIndexID.value !== id && !(event.target as any).classList.contains('remove-field'))
      selectedIndexID.value = id;
};

const addIndex = () => {
   const uid = uidGen();
   indexesProxy.value = [...indexesProxy.value, {
      _antares_id: uid,
      name: `INDEX_${uid.substring(0, 4)}`,
      fields: [],
      type: props.workspace.customizations.primaryAsIndex ? props.indexTypes[0] : props.indexTypes[1]
   }];

   if (indexesProxy.value.length === 1)
      resetSelectedID();

   setTimeout(() => {
      indexesPanel.value.scrollTop = indexesPanel.value.scrollHeight + 60;
      selectedIndexID.value = uid;
   }, 20);
};

const removeIndex = (id: string) => {
   indexesProxy.value = indexesProxy.value.filter(index => index._antares_id !== id);

   if (selectedIndexID.value === id && indexesProxy.value.length)
      resetSelectedID();
};

const clearChanges = () => {
   indexesProxy.value = JSON.parse(JSON.stringify(props.savedIndexes));
   if (!indexesProxy.value.some(index => index._antares_id === selectedIndexID.value))
      resetSelectedID();
};

/** 1-based position of the field in the selected index, 0 if it is not part of it */
const fieldPosition = (field: string) => selectedIndexObj.value.fields.indexOf(field) + 1;

/** Adds the field at the end of the index or removes it (the following fields move up one position) */
const toggleField = (field: string) => {
   indexesProxy.value = indexesProxy.value.map(index => {
      if (index._antares_id === selectedIndexID.value) {
         if (index.fields.includes(field))
            index.fields = index.fields.filter((f: string) => f !== field);
         else
            index.fields.push(field);
      }
      return index;
   });
};

const resetSelectedID = () => {
   selectedIndexID.value = indexesProxy.value.length ? indexesProxy.value[0]._antares_id : '';
};

onMounted(() => {
   indexesProxy.value = JSON.parse(JSON.stringify(props.localIndexes));

   if (indexesProxy.value.length)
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

/* Spectre checkbox that shows the position of the field in the index instead of the check mark */
.form-checkbox .form-icon.field-order {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--primary-color-text);
  font-size: 0.55rem;
  font-style: normal;
  font-weight: 600;
  line-height: 1;

  /* on the flex item, not on the icon: text-box is not inherited by the anonymous text box */
  span {
    text-box: trim-both cap alphabetic; /* center the digits, not the font line box */
  }

  &::before {
    display: none;
  }
}

.tile-action {
  align-self: center;
}

.remove-field svg {
  pointer-events: none;
}
</style>
