<template>
   <tr :class="{ 'insert-rows__dimmed': isDimmed }">
      <th scope="row" class="insert-rows__column">
         <div class="insert-rows__name" :title="field.name">
            {{ field.name }}<span
               v-if="required"
               class="insert-rows__required"
               :title="t('database.requiredColumn')"
               :aria-label="t('database.requiredColumn')"
            >*</span>
         </div>
         <div class="insert-rows__type">
            <span :class="columnTypeClass(field.type)">{{ field.type }}{{ fieldLength ? `(${shownLength})` : '' }}</span>
            <span v-if="field.key === 'pri'" class="insert-rows__badge insert-rows__badge--pk">PK</span>
            <span v-if="field.autoIncrement" class="insert-rows__badge">AI</span>
            <span
               v-if="keyUsage"
               class="insert-rows__badge insert-rows__badge--fk"
               :title="`${keyUsage.refTable}.${keyUsage.refField}`"
            >FK</span>
         </div>
      </th>
      <td class="insert-rows__origin">
         <BaseSelect
            :model-value="state.origin"
            :options="originOptions"
            option-track-by="value"
            option-label="label"
            class="form-select"
            :disabled="originOptions.length === 1"
            :aria-label="t('database.columnOriginOf', { column: field.name })"
            @update:model-value="setOrigin"
         />
      </td>
      <td class="insert-rows__value">
         <span v-if="state.origin === 'default'" class="insert-rows__hint">{{ defaultHint(field) || '—' }}</span>
         <span v-else-if="state.origin === 'null'" class="insert-rows__hint">NULL</span>
         <InsertRowsValueInput
            v-else-if="state.origin === 'value'"
            :model-value="state.value"
            :field="field"
            :field-length="fieldLength"
            :key-usage="keyUsage"
            :aria-label="field.name"
            @update:model-value="update({ value: $event })"
         />
         <BaseSelect
            v-else-if="state.origin === 'file'"
            :model-value="state.fileColumn"
            :options="fileColumns || []"
            searchable
            :placeholder="t('database.chooseFileColumn')"
            class="form-select"
            :aria-label="t('database.fileColumnOf', { column: field.name })"
            @update:model-value="update({ fileColumn: $event })"
         />
         <template v-else>
            <BaseSelect
               :model-value="selectedGenerator"
               :options="generators"
               group-label="label"
               group-values="methods"
               option-track-by="value"
               option-label="label"
               searchable
               :max-visible-options="1000"
               :placeholder="t('database.chooseGenerator')"
               class="form-select"
               :aria-label="t('database.generatorOf', { column: field.name })"
               @update:model-value="setGenerator"
            >
               <template #value="{ option }">
                  <span class="insert-rows__group">{{ option.$data.groupLabel }} › </span>{{ option.label }}
               </template>
            </BaseSelect>
            <div v-if="generatorParams.length" class="insert-rows__params">
               <input
                  v-for="param in generatorParams"
                  :key="param"
                  :value="state.params[param] ?? ''"
                  class="form-input"
                  type="number"
                  step="any"
                  :placeholder="param"
                  :aria-label="`${field.name} ${param}`"
                  @input="update({ params: { ...state.params, [param]: ($event.target as HTMLInputElement).value } })"
               >
            </div>
         </template>
      </td>
   </tr>
</template>

<script setup lang="ts">
import { TableField, TableForeign } from 'common/interfaces/antares';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import InsertRowsValueInput from '@/components/InsertRowsValueInput.vue';
import { columnTypeClass } from '@/libs/columnType';
import { availableOrigins, ColumnOrigin, ColumnState, defaultHint, FOREIGN_GENERATOR, foreignGeneratorState, generatorOptions, isRequired } from '@/libs/insertRows';

const { t } = useI18n();

const props = defineProps({
   field: { type: Object as PropType<TableField>, required: true },
   state: { type: Object as PropType<ColumnState>, required: true },
   fieldLength: { type: Number, default: null },
   keyUsage: { type: Object as PropType<TableForeign>, default: null },
   /** Columns of the chosen file, null without a file */
   fileColumns: { type: Array as PropType<string[]>, default: null }
});

const emit = defineEmits(['update:state']);

/** `length` of a DECIMAL can count its bytes or digits as the server likes: written as in its declaration */
const shownLength = computed(() => props.field.numScale
   ? `${props.field.numPrecision || props.fieldLength}, ${props.field.numScale}`
   : props.fieldLength);

const required = computed(() => isRequired(props.field));
const isDimmed = computed(() => ['default', 'null'].includes(props.state.origin));

const originLabels: Record<ColumnOrigin, () => string> = {
   default: () => t('database.originDefault'),
   null: () => 'NULL',
   value: () => t('database.originValue'),
   generate: () => t('database.originGenerate'),
   file: () => t('database.originFile')
};

const originOptions = computed(() => availableOrigins(props.field, !!props.keyUsage, !!props.fileColumns).map(value => ({ value, label: originLabels[value]() })));

const generators = computed(() => generatorOptions(props.field, t, props.keyUsage).map(group => ({
   ...group,
   methods: group.methods.map(method => ({ ...method, groupLabel: group.label }))
})));

const selectedGenerator = computed(() => props.state.method ? `${props.state.group}.${props.state.method}` : null);

const generatorParams = computed(() => {
   for (const group of generators.value) {
      const method = group.methods.find(m => m.value === selectedGenerator.value);
      if (method) return method.params || [];
   }
   return [];
});

const update = (patch: Partial<ColumnState>) => emit('update:state', { ...props.state, ...patch });

const setOrigin = (origin: ColumnOrigin) => update({ origin });

const setGenerator = (value: string) => {
   const [group, method] = value.split('.');
   if (group === FOREIGN_GENERATOR.group && props.keyUsage)
      emit('update:state', foreignGeneratorState(props.state, props.keyUsage));
   else
      update({ group, method, params: {} });
};
</script>
