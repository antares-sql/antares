<template>
   <BaseContextMenu
      :context-event="props.contextEvent"
      @close-context="closeContext"
   >
      <div
         v-if="props.isTemp"
         class="context-element"
         @click.stop="keepOpen"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="check"
               :size="18"
            /> {{ t('application.keepTabOpen') }}</span>
      </div>

      <div
         v-if="props.isTemp && (props.isSplit || props.canSplit)"
         class="context-separator"
         role="separator"
      />
      <div
         v-if="props.isSplit || props.canSplit"
         class="context-element"
         @click.stop="moveToGroup"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               :icon-name="props.isSplit && props.tabGroup === 1 ? 'arrow-left' : 'arrow-right'"
               :size="18"
            /> {{ moveLabel }}</span>
      </div>

      <div
         v-if="props.isSplit"
         class="context-element"
         @click.stop="joinGroups"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="arrows-horizontal"
               :size="18"
            /> {{ t('application.joinTabGroups') }}</span>
      </div>

      <div
         v-if="props.aiAccess !== null && (props.isSplit || props.canSplit)"
         class="context-separator"
         role="separator"
      />
      <div
         v-if="props.aiAccess !== null"
         class="context-element"
         @click.stop="toggleAiAccess"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               :icon-name="props.aiAccess ? 'chat+ban' : 'chat+spark'"
               :size="18"
            /> {{ props.aiAccess ? t('ai.revokeAccess') : t('ai.allowAccess') }}</span>
      </div>

      <div
         v-if="props.isTemp || props.isSplit || props.canSplit || props.aiAccess !== null"
         class="context-separator"
         role="separator"
      />
      <div class="context-element" @click.stop="closeTab">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="x"
               :size="18"
            /> {{ t('application.closeTab') }}</span>
      </div>

      <div class="context-element" @click.stop="closeAllTabs">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="asterisk"
               :size="18"
            /> {{ t('application.closeAllTabs') }}</span>
      </div>

      <div class="context-element" @click.stop="closeOtherTabs">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="not-equal"
               :size="18"
            /> {{ t('application.closeOtherTabs') }}</span>
      </div>

      <div class="context-element" @click.stop="closeLeftTabs">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="less-than"
               :size="18"
            /> {{ t('application.closeTabsToLeft') }}</span>
      </div>

      <div class="context-element" @click.stop="closeRightTabs">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="greater-than"
               :size="18"
            /> {{ t('application.closeTabsToRight') }}</span>
      </div>
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';

const { t } = useI18n();

const props = defineProps({
   contextEvent: MouseEvent,
   selectedTab: Object,
   /** There are other tabs to keep in the left group */
   canSplit: Boolean,
   isSplit: Boolean,
   /** Group of the tab the menu was opened on */
   tabGroup: { type: Number, default: 0 },
   /** Temporary tab: the next element opened replaces it */
   isTemp: Boolean,
   /** AI agent access of a query tab (null: not a query tab or AI disabled) */
   aiAccess: { type: Boolean, default: null }
});

const emit = defineEmits([
   'close-context',
   'keep-open',
   'move-to-group',
   'join-groups',
   'close-tab',
   'close-all-tabs',
   'close-other-tabs',
   'close-to-left',
   'close-to-right',
   'toggle-ai-access'
]);

const toggleAiAccess = () => {
   emit('toggle-ai-access');
   emit('close-context');
};

const closeContext = () => {
   emit('close-context');
};

const moveLabel = computed(() => {
   if (!props.isSplit) return t('application.splitRight');
   return t(props.tabGroup === 1 ? 'application.moveToLeftGroup' : 'application.moveToRightGroup');
});

const keepOpen = () => {
   emit('keep-open');
   closeContext();
};

const moveToGroup = () => {
   emit('move-to-group');
   closeContext();
};

const joinGroups = () => {
   emit('join-groups');
   closeContext();
};

const closeTab = () => {
   emit('close-tab');
   closeContext();
};

const closeAllTabs = () => {
   emit('close-all-tabs');
   closeContext();
};

const closeLeftTabs = () => {
   emit('close-to-left');
   closeContext();
};

const closeRightTabs = () => {
   emit('close-to-right');
   closeContext();
};

const closeOtherTabs = () => {
   emit('close-other-tabs');
   closeContext();
};
</script>
