<template>
   <label
      :for="`id_${id}`"
      class="file-uploader"
      data-a11y-group-label
   >
      <span class="file-uploader-message">
         <BaseIcon
            icon-name="folder-open"
            class="mt-1"
            :class="{'mr-1': message}"
            :size="18"
         />{{ message }}
      </span>
      <span :id="`value_${id}`" class="text-ellipsis file-uploader-value">
         {{ lastPart(modelValue, maxLength) }}
      </span>
      <BaseIcon
         v-if="modelValue && clearable"
         v-button="t('general.clear')"
         class="file-upload-icon-clear"
         icon-name="x"
         :size="18"
         @click.prevent="clear"
      />
      <form :ref="`form_${id}`">
         <!-- Visually hidden but focusable: Enter/Space open the file dialog -->
         <input
            :id="`id_${id}`"
            class="file-uploader-input text-assistive"
            type="file"
            :accept="accept"
            :aria-describedby="modelValue ? `value_${id}` : null"
            @change="$emit('change', $event)"
         >
      </form>
   </label>
</template>

<script setup lang="ts">
import { uidGen } from 'common/libs/uidGen';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFilters } from '@/composables/useFilters';

const { t } = useI18n();
const { lastPart } = useFilters();

defineProps({
   message: {
      default: 'Browse',
      type: String
   },
   accept: {
      default: '',
      type: String
   },
   modelValue: {
      default: '',
      type: String
   },
   /** Characters of the file name shown, the last ones */
   maxLength: {
      default: 19,
      type: Number
   },
   clearable: {
      default: true,
      type: Boolean
   }
});

const emit = defineEmits(['change', 'clear']);

const id = uidGen();

const clear = () => {
   emit('clear');
};
</script>
