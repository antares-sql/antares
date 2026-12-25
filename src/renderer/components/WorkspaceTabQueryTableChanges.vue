<template>
   <div class="row-changes-bar">
      <div class="row-changes-count" role="status">
         <BaseIcon icon-name="pencil" :size="16" />
         <span class="cut-text">{{ t('database.unsavedChangesCount', { n: count }, count) }}</span>
      </div>
      <button
         class="btn btn-link btn-sm"
         :disabled="disabled"
         aria-haspopup="dialog"
         @click="emit('preview')"
      >
         <BaseIcon icon-name="code" :size="20" />
         <span>{{ t('database.sqlPreview') }}</span>
      </button>
      <button
         class="btn btn-dark btn-sm"
         :disabled="disabled"
         :title="t('database.discardChanges')"
         @click="emit('discard')"
      >
         <BaseIcon icon-name="restore" :size="20" />
         <span>{{ t('general.discard') }}</span>
      </button>
      <button
         class="btn btn-primary btn-sm"
         :disabled="disabled"
         @click="emit('save')"
      >
         <BaseIcon icon-name="save" :size="20" />
         <span>{{ t('general.save') }}</span>
      </button>
   </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';

/** Bar under a results grid while some cells are changed and not saved */
defineProps<{
   /** Changed cells */
   count: number;
   disabled?: boolean;
}>();

const emit = defineEmits<{ save: []; discard: []; preview: [] }>();

const { t } = useI18n();
</script>

<style lang="scss" scoped>
.row-changes-bar {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.25rem 0.6rem;
  border-top: 1px solid var(--border);
  background: var(--bg-panel);

  .btn {
    display: flex;
    align-items: center;
    gap: 0.2rem;
  }
}

.row-changes-count {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  margin-right: auto;
}
</style>
