<template>
   <ConfirmModal
      :confirm-text="t('general.confirm')"
      size="medium"
      class="options-modal"
      :close-on-confirm="false"
      @confirm="confirmParametersChange"
      @hide="requestHide"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               class="mr-1"
               icon-name="dots"
               :size="24"
            />
            <span class="cut-text">{{ t('database.parameters') }} "{{ func }}"</span>
         </div>
      </template>
      <template #body>
         <div class="columns col-gapless">
            <div class="column col-5">
               <div class="panel" :style="{ height: modalInnerHeight + 'px'}">
                  <div class="panel-header pt-0 pl-0">
                     <div class="d-flex">
                        <button class="btn btn-dark btn-sm d-flex" @click="addParameter">
                           <BaseIcon
                              class="mr-1"
                              icon-name="plus"
                              :size="24"
                           />
                           <span>{{ t('general.add') }}</span>
                        </button>
                        <button
                           class="btn btn-dark btn-sm d-flex ml-2 mr-0"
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
                  </div>
                  <div
                     ref="parametersPanel"
                     v-listbox="t('database.parameters')"
                     class="panel-body p-0 pr-1"
                  >
                     <div
                        v-for="param in parametersProxy"
                        :key="param._antares_id"
                        class="tile tile-centered c-hand mb-1 p-1"
                        :class="{'selected-element': selectedParam === param._antares_id}"
                        role="option"
                        :aria-selected="selectedParam === param._antares_id"
                        @click="selectParameter($event, param._antares_id)"
                     >
                        <div class="tile-icon">
                           <div
                              :class="{ 'badge': isItemChanged(param) }"
                              :title="isItemChanged(param) ? t('application.unsavedChanges') : null"
                           >
                              <BaseIcon
                                 class="mt-2"
                                 icon-name="parameter"
                                 :class="columnTypeClass(param.type)"
                                 :size="24"
                              />
                           </div>
                        </div>
                        <div class="tile-content">
                           <div class="tile-title">
                              {{ param.name }}
                           </div>
                           <small class="tile-subtitle text-gray">{{ param.type }}{{ param.length ? `(${param.length})` : '' }} · {{ param.context }}{{ param.default && param.context !== 'OUT' ? ` = ${param.default}` : '' }}</small>
                        </div>
                        <div class="tile-action">
                           <button
                              class="btn btn-link btn-action btn-sm remove-field mr-2"
                              tabindex="-1"
                              aria-hidden="true"
                              data-option-delete
                              :title="t('general.delete')"
                              @click.prevent="removeParameter(param._antares_id)"
                           >
                              <BaseIcon
                                 icon-name="x"
                                 :size="18"
                              />
                           </button>
                        </div>
                     </div>
                  </div>
               </div>
            </div>

            <div class="column col-7 pl-2 editor-col">
               <form
                  v-if="selectedParamObj"
                  :style="{ height: modalInnerHeight + 'px'}"
                  class="form-horizontal"
               >
                  <div class="form-group">
                     <label class="form-label col-3">
                        {{ t('general.name') }}
                     </label>
                     <div class="column">
                        <input
                           v-model="selectedParamObj.name"
                           class="form-input"
                           type="text"
                        >
                     </div>
                  </div>
                  <div class="form-group">
                     <label class="form-label col-3">
                        {{ t('database.type') }}
                     </label>
                     <div class="column">
                        <BaseSelect
                           v-model="selectedParamObj.type"
                           class="form-select text-uppercase"
                           :options="typeOptions"
                           group-label="group"
                           group-values="types"
                           option-label="name"
                           option-track-by="name"
                        />
                     </div>
                  </div>
                  <div v-if="customizations.parametersLength" class="form-group">
                     <label class="form-label col-3">
                        {{ t('database.length') }}
                     </label>
                     <div class="column">
                        <input
                           v-model="selectedParamObj.length"
                           class="form-input"
                           type="text"
                        >
                     </div>
                  </div>
                  <div v-if="customizations.parametersDefault" class="form-group">
                     <label class="form-label col-3">
                        {{ t('database.default') }}
                     </label>
                     <div class="column">
                        <input
                           v-model="selectedParamObj.default"
                           class="form-input"
                           type="text"
                           spellcheck="false"
                           :placeholder="t('database.noDefault')"
                           :disabled="selectedParamObj.context === 'OUT'"
                        >
                     </div>
                  </div>
                  <div v-if="customizations.functionContext" class="form-group">
                     <label class="form-label col-3">
                        {{ t('database.context') }}
                     </label>
                     <div class="column">
                        <label class="form-radio">
                           <input
                              v-model="selectedParamObj.context"
                              type="radio"
                              name="context"
                              value="IN"
                           > <i class="form-icon" /> IN
                        </label>
                        <label class="form-radio">
                           <input
                              v-model="selectedParamObj.context"
                              type="radio"
                              value="OUT"
                              name="context"
                           > <i class="form-icon" /> OUT
                        </label>
                        <label class="form-radio">
                           <input
                              v-model="selectedParamObj.context"
                              type="radio"
                              value="INOUT"
                              name="context"
                           > <i class="form-icon" /> INOUT
                        </label>
                        <!-- It can't be given to a parameter here, only taken away -->
                        <label v-if="savedParameters.some((param: any) => param._antares_id === selectedParam && param.context === 'VARIADIC')" class="form-radio">
                           <input
                              v-model="selectedParamObj.context"
                              type="radio"
                              value="VARIADIC"
                              name="context"
                           > <i class="form-icon" /> VARIADIC
                        </label>
                     </div>
                  </div>
               </form>
               <div v-if="!parametersProxy.length" class="empty">
                  <div class="empty-icon">
                     <BaseIcon
                        class="mr-1"
                        icon-name="dots"
                        :size="48"
                     />
                  </div>
                  <p class="empty-title h5">
                     {{ t('database.thereAreNoParameters') }}
                  </p>
                  <div class="empty-action">
                     <button class="btn btn-primary" @click="addParameter">
                        {{ t('database.createNewParameter') }}
                     </button>
                  </div>
               </div>
            </div>
         </div>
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
import { FunctionParam } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { computed, onMounted, onUnmounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalDiscardChanges from '@/components/ModalDiscardChanges.vue';
import { useUnconfirmedChanges } from '@/composables/useUnconfirmedChanges';
import { columnTypeClass } from '@/libs/columnType';
import { withUsedTypes } from '@/libs/selectValues';

const { t } = useI18n();

const props = defineProps({
   localParameters: {
      type: Array,
      default: (): unknown[] => []
   },
   /** Of the saved routine: Restore goes back to it */
   savedParameters: {
      type: Array,
      default: (): unknown[] => []
   },
   func: String,
   workspace: Object
});

const emit = defineEmits(['hide', 'parameters-update']);

const parametersPanel: Ref<HTMLDivElement> = ref(null);
const parametersProxy = ref([]);
const selectedParam = ref('');
const modalInnerHeight = ref(400);
const i = ref(1);

const selectedParamObj = computed(() => {
   return parametersProxy.value.find(param => param._antares_id === selectedParam.value);
});

const { isUnsaved, isDiscardModal, isItemChanged, markConfirmed, requestHide } =
   useUnconfirmedChanges(() => props.localParameters as FunctionParam[], parametersProxy, () => emit('hide'), () => props.savedParameters as FunctionParam[]);

const typeOptions = computed(() => withUsedTypes(props.workspace.dataTypes, [...props.savedParameters, ...parametersProxy.value].map((param: FunctionParam) => param.type)));

const customizations = computed(() => {
   return props.workspace.customizations;
});

const confirmParametersChange = () => {
   markConfirmed();
   // Without a value there is no default: an empty one would make the argument look optional when the routine is run
   emit('parameters-update', parametersProxy.value.map(param => ({ ...param, default: param.default?.trim() || undefined })));
   requestHide();
};

const selectParameter = (event: MouseEvent, uid: string) => {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   if (selectedParam.value !== uid && !(event.target as any).classList.contains('remove-field'))
      selectedParam.value = uid;
};

const getModalInnerHeight = () => {
   const modalBody = document.querySelector('.modal-body');
   if (modalBody)
      modalInnerHeight.value = modalBody.clientHeight - (parseFloat(getComputedStyle(modalBody).paddingTop) + parseFloat(getComputedStyle(modalBody).paddingBottom));
};

const addParameter = () => {
   const newUid = uidGen();
   parametersProxy.value = [...parametersProxy.value, {
      _antares_id: newUid,
      name: `param${i.value++}`,
      type: props.workspace.dataTypes[0].types[0].name,
      context: 'IN',
      length: ''
   }];

   if (parametersProxy.value.length === 1)
      resetSelectedID();

   setTimeout(() => {
      parametersPanel.value.scrollTop = parametersPanel.value.scrollHeight + 60;
      selectedParam.value = newUid;
   }, 20);
};

const removeParameter = (uid: string) => {
   parametersProxy.value = parametersProxy.value.filter(param => param._antares_id !== uid);

   if (parametersProxy.value.length && selectedParam.value === uid)
      resetSelectedID();
};

const clearChanges = () => {
   parametersProxy.value = JSON.parse(JSON.stringify(props.savedParameters));
   i.value = parametersProxy.value.length + 1;

   if (!parametersProxy.value.some(param => param._antares_id === selectedParam.value))
      resetSelectedID();
};

const resetSelectedID = () => {
   selectedParam.value = parametersProxy.value.length ? parametersProxy.value[0]._antares_id : '';
};

onMounted(() => {
   parametersProxy.value = JSON.parse(JSON.stringify(props.localParameters));
   i.value = parametersProxy.value.length + 1;

   if (parametersProxy.value.length)
      resetSelectedID();

   getModalInnerHeight();
   window.addEventListener('resize', getModalInnerHeight);
});

onUnmounted(() => {
   window.removeEventListener('resize', getModalInnerHeight);
});
</script>

<style lang="scss" scoped>
.tile {
  border-radius: $border-radius;
  opacity: 0.5;
  transition: background 0.2s;
  transition: opacity 0.2s;

  // Unsaved changes dot on the corner of the icon, without moving the name
  .tile-icon .badge::after {
    position: absolute;
    top: 4px;
    right: -2px;
    transform: none;
  }

  .tile-action {
    opacity: 0;
    transition: opacity 0.2s;
  }

  &:hover {
    .tile-action {
      opacity: 1;
    }
  }

  &.selected-element {
    opacity: 1;
  }
}

.fields-list {
  max-height: 300px;
  overflow: auto;
}

.tile-action {
  align-self: center;
}

.remove-field svg {
  pointer-events: none;
}
</style>
