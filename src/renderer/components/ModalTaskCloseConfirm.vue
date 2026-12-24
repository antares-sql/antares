<template>
   <ConfirmModal
      size="400"
      :hide-footer="true"
      @hide="emit('back')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="alert-triangle"
               class="mr-1"
               :size="24"
            />
            <span class="cut-text">{{ taskName }}</span>
         </div>
      </template>
      <template #body>
         <p class="mb-2">
            {{ t('tasks.stillRunning', { task: taskName }) }}
         </p>
         <div class="task-close-actions">
            <button class="btn btn-error mr-2" @click="emit('stop')">
               {{ t('tasks.stop') }}
            </button>
            <button class="btn btn-primary mr-2" @click="emit('minimize')">
               {{ t('tasks.minimize') }}
            </button>
            <button class="btn btn-link" @click="emit('back')">
               {{ t('tasks.goBack') }}
            </button>
         </div>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';

defineProps({
   taskName: { type: String, required: true }
});
const emit = defineEmits(['stop', 'minimize', 'back']);
const { t } = useI18n();
</script>

<style lang="scss" scoped>
.task-close-actions {
  display: flex;
  justify-content: flex-end;
  padding-bottom: 0.8rem;
}
</style>
