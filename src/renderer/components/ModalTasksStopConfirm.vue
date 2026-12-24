<template>
   <ConfirmModal
      size="400"
      :disable-autofocus="true"
      :confirm-text="isClosing ? t('tasks.stopAndClose') : t('tasks.stopAndDisconnect')"
      :cancel-text="t('tasks.goBack')"
      @confirm="stopTasksAndGo"
      @hide="dismissStopConfirm"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="alert-triangle"
               class="mr-1 text-warning"
               :size="24"
            />
            {{ t('tasks.stopTasksTitle') }}
         </div>
      </template>
      <template #body>
         <p class="mb-2">
            {{ isClosing ? t('tasks.closeStopsTasks') : t('tasks.disconnectStopsTasks') }}
         </p>
         <ul class="tasks-to-stop">
            <li
               v-for="task in tasksToStop"
               :key="task.id"
               class="cut-text"
               :title="taskLabel(task, t)"
            >
               {{ taskLabel(task, t) }}
            </li>
         </ul>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { taskLabel } from '@/libs/tasks';
import { useTasksStore } from '@/stores/tasks';

/** Closing the app or disconnecting would stop running background tasks: lists them and asks first */
const { t } = useI18n();
const tasksStore = useTasksStore();
const { stopConfirm, tasksToStop } = storeToRefs(tasksStore);
const { stopTasksAndGo, dismissStopConfirm } = tasksStore;

const isClosing = computed(() => stopConfirm.value?.uid === null);
</script>

<style lang="scss" scoped>
.tasks-to-stop {
  margin: 0 0 0 1rem;
  max-height: 10rem;
  overflow-y: auto;
}
</style>
