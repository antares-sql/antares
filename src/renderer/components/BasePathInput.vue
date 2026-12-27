<template>
   <button
      type="button"
      class="file-uploader"
      :title="modelValue"
      :aria-label="`${label}: ${modelValue || t('general.browse')}`"
      :disabled="disabled"
      @click="emit('browse')"
   >
      <span class="file-uploader-message">
         <BaseIcon
            icon-name="folder-open"
            class="mt-1 mr-1"
            :size="18"
         />{{ t('general.browse') }}
      </span>
      <!-- The name of the file is always visible: only the folder is cut -->
      <span class="file-uploader-value file-uploader-path"><span class="cut-text">{{ folder }}</span><span class="cut-text">{{ name }}</span></span>
   </button>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';

/** Path chosen in a dialog of the system, that the parent opens. As BaseUploadInput, for the paths to save to too */
const props = defineProps({
   modelValue: { type: String, default: '' },
   /** Accessible name */
   label: { type: String, required: true },
   disabled: { type: Boolean, default: false }
});
const emit = defineEmits(['browse']);
const { t } = useI18n();

const nameStart = computed(() => Math.max(props.modelValue.lastIndexOf('/'), props.modelValue.lastIndexOf('\\')) + 1);
const folder = computed(() => props.modelValue.slice(0, nameStart.value));
const name = computed(() => props.modelValue.slice(nameStart.value));
</script>
