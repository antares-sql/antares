<template>
   <ForeignKeySelect
      v-if="keyUsage"
      :model-value="modelValue as string"
      class="form-select"
      :key-usage="keyUsage"
      :aria-label="ariaLabel"
      @update:model-value="emit('update:modelValue', $event)"
   />
   <BaseSelect
      v-else-if="enumValues && field.type === 'SET'"
      :model-value="splitSetValue(modelValue)"
      :options="enumValues"
      multiple
      :searchable="false"
      class="form-select"
      :aria-label="ariaLabel"
      @update:model-value="emit('update:modelValue', joinSetValue($event, enumValues))"
   />
   <BaseSelect
      v-else-if="enumValues"
      :model-value="modelValue"
      :options="enumValues"
      class="form-select"
      :aria-label="ariaLabel"
      @update:model-value="emit('update:modelValue', $event)"
   />
   <BaseUploadInput
      v-else-if="kind.type === 'file'"
      :model-value="modelValue as string"
      :message="t('general.browse')"
      :aria-label="ariaLabel"
      @clear="emit('update:modelValue', '')"
      @change="filesChange($event)"
   />
   <input
      v-else-if="kind.mask"
      v-mask="kind.mask"
      :value="modelValue ?? ''"
      class="form-input"
      type="text"
      :placeholder="maskPlaceholder(kind.mask)"
      :aria-label="ariaLabel"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
   >
   <input
      v-else
      :value="modelValue ?? ''"
      class="form-input"
      :type="kind.type"
      :step="kind.type === 'number' ? 'any' : null"
      :placeholder="isTypedBinary(field) ? '0x…' : null"
      :aria-label="ariaLabel"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
   >
</template>

<script setup lang="ts">
import { BLOB, DATE, DATETIME, FLOAT, IS_BIGINT, NUMBER, TIME } from 'common/fieldTypes';
import { TableField, TableForeign } from 'common/interfaces/antares';
import { joinSetValue, parseEnumValues, splitSetValue } from 'common/libs/enumValues';
import { webUtils } from 'electron';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import BaseUploadInput from '@/components/BaseUploadInput.vue';
import ForeignKeySelect from '@/components/ForeignKeySelect.vue';
import { isTypedBinary } from '@/libs/insertRows';

const { t } = useI18n();

const props = defineProps({
   field: { type: Object as PropType<TableField>, required: true },
   fieldLength: { type: Number, default: null },
   keyUsage: { type: Object as PropType<TableForeign>, default: null },
   modelValue: { type: null as PropType<unknown>, default: null },
   ariaLabel: { type: String, default: null }
});

const emit = defineEmits(['update:modelValue']);

const enumValues = computed(() => props.field.enumValues ? parseEnumValues(props.field.enumValues) : null);

/** Input type and mask for the column type (dates and times are typed with a mask) */
const kind = computed((): { type: string; mask: string | false } => {
   const type = props.field.type;

   if ([...NUMBER, ...FLOAT].includes(type))
      return { type: IS_BIGINT.includes(type) ? 'text' : 'number', mask: false };

   if (TIME.includes(type))
      return { type: 'text', mask: '##:##:##' + fraction(props.fieldLength) };

   if (DATE.includes(type))
      return { type: 'text', mask: '####-##-##' };

   if (DATETIME.includes(type))
      return { type: 'text', mask: '####-##-## ##:##:##' + fraction(props.fieldLength) };

   if (BLOB.includes(type) && !isTypedBinary(props.field))
      return { type: 'file', mask: false };

   return { type: 'text', mask: false };
});

/** Mask of the fractional seconds, `.###` for a precision of 3 */
function fraction (precision: number) {
   return precision ? '.' + '#'.repeat(precision) : '';
}

/** Format of a date/time mask, `YYYY-MM-DD HH:mm:ss.fff` for `####-##-## ##:##:##.###` */
function maskPlaceholder (mask: string) {
   const [date, time] = mask.includes('-') ? mask.split(' ') : [null, mask];
   const [seconds, fractional] = (time ?? '').split('.');
   return [
      date ? 'YYYY-MM-DD' : null,
      time ? 'HH:mm:ss'.slice(0, seconds.length) + (fractional ? '.' + 'f'.repeat(fractional.length) : '') : null
   ].filter(Boolean).join(' ');
}

const filesChange =({ target }: { target: HTMLInputElement }) => {
   const { files } = target;
   if (!files.length) return;

   emit('update:modelValue', webUtils.getPathForFile(files[0]));
};
</script>
