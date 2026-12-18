<template>
   <BaseContextMenu
      :context-event="props.contextEvent"
      @close-context="closeContext"
   >
      <div
         v-if="props.selectedMisc === 'view'"
         class="context-element"
         @click="emit('open-create-view-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="view+plus"
               :size="18"
            /> {{ t('database.createNewView') }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'materializedView'"
         class="context-element"
         @click="emit('open-create-materializedView-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="view+plus"
               :size="18"
            /> {{ t('database.createNewMaterializedView') }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'trigger'"
         class="context-element"
         @click="emit('open-create-trigger-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="trigger-function+plus"
               :size="18"
            /> {{ t('database.createNewTrigger') }}</span>
      </div>
      <div
         v-if="['procedure', 'routine'].includes(props.selectedMisc)"
         class="context-element"
         @click="emit('open-create-routine-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="routine+plus"
               :size="18"
            /> {{ t('database.createNewRoutine') }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'function'"
         class="context-element"
         @click="emit('open-create-function-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="function+plus"
               :size="18"
            /> {{ t(functionTermKey('database.createNewFunction', customizations)) }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'triggerFunction'"
         class="context-element"
         @click="emit('open-create-trigger-function-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="function+plus"
               :size="18"
            /> {{ t('database.createNewFunction') }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'scheduler'"
         class="context-element"
         @click="emit('open-create-scheduler-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="scheduler+plus"
               :size="18"
            /> {{ t('database.createNewScheduler') }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'userType'"
         class="context-element"
         @click="emit('open-create-user-type-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="shapes+plus"
               :size="18"
            /> {{ t('database.createNewUserType') }}</span>
      </div>
      <div
         v-if="props.selectedMisc === 'sequence'"
         class="context-element"
         @click="emit('open-create-sequence-tab')"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="number+plus"
               :size="18"
            /> {{ t('database.createNewSequence') }}</span>
      </div>
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { functionTermKey } from '@/libs/functionTerm';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   contextEvent: MouseEvent,
   selectedMisc: String,
   selectedSchema: String
});

const emit = defineEmits([
   'open-create-view-tab',
   'open-create-materializedView-tab',
   'open-create-trigger-tab',
   'open-create-routine-tab',
   'open-create-function-tab',
   'open-create-trigger-function-tab',
   'open-create-scheduler-tab',
   'open-create-user-type-tab',
   'open-create-sequence-tab',
   'close-context'
]);

const workspacesStore = useWorkspacesStore();
const customizations = computed(() => workspacesStore.getWorkspace(workspacesStore.getSelected).customizations);

const closeContext = () => {
   emit('close-context');
};
</script>
