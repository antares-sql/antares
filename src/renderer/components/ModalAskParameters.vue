<template>
   <ConfirmModal
      :confirm-text="t('general.run')"
      :cancel-text="t('general.cancel')"
      size="400"
      @confirm="runRoutine"
      @hide="closeModal"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="play"
               class="mr-1"
               :size="24"
            />
            <span class="cut-text">{{ t('database.parameters') }}: {{ localRoutine.name }}</span>
         </div>
      </template>
      <template #body>
         <div class="content">
            <form class="form-horizontal">
               <div
                  v-for="[i, parameter] in askedParameters"
                  :key="parameter._antares_id"
                  class="form-group"
               >
                  <div class="col-4">
                     <label class="form-label">{{ parameter.name }}</label>
                  </div>
                  <div class="col-8">
                     <div class="input-group">
                        <input
                           v-model="values[`${i}-${parameter.name}`]"
                           class="form-input"
                           type="text"
                           :placeholder="parameter.default"
                        >
                        <span
                           v-if="parameter.type"
                           :title="`${parameter.type} ${parameter.length}`"
                           class="input-group-addon field-type cut-text"
                           :class="columnTypeClass(parameter.type)"
                        >
                           {{ parameter.type }} {{ wrapNumber(parameter.length) }}
                        </span>
                     </div>
                  </div>
               </div>
            </form>
         </div>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { ClientCode, FunctionInfos, RoutineInfos } from 'common/interfaces/antares';
import { buildRoutineArguments, callParameters, isAskedParameter } from 'common/libs/routineCalls';
import { computed, onBeforeUnmount, PropType, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { useFilters } from '@/composables/useFilters';
import { columnTypeClass } from '@/libs/columnType';

const { t } = useI18n();

const { wrapNumber } = useFilters();

const props = defineProps({
   localRoutine: Object as PropType<RoutineInfos | FunctionInfos>,
   client: String,
   isProcedure: Boolean
});

const emit = defineEmits(['confirm', 'close']);

const values: Ref<Record<string, string>> = ref({});

const parameters = computed(() => callParameters(props.client as ClientCode, props.localRoutine.parameters, props.isProcedure));
/** With their position among the arguments */
const askedParameters = computed(() => [...parameters.value.entries()].filter(([, param]) => isAskedParameter(param)));

const runRoutine = () => {
   const typed = parameters.value.map((param, i) => values.value[`${i}-${param.name}`]);
   emit('confirm', buildRoutineArguments(props.client as ClientCode, parameters.value, typed));
};

const closeModal = () => emit('close');

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      closeModal();
};

window.addEventListener('keydown', onKey);

// Otherwise, after closing, it would keep stopping the propagation of every key press in the window
onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});
</script>

<style scoped>
  .field-type {
    font-size: 0.6rem;
  }

  .input-group-addon {
    max-width: 100px;
  }
</style>
