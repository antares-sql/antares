<template>
   <div
      class="toast mt-2"
      :class="notificationStatus.className"
      :role="status === 'error' ? 'alert' : null"
   >
      <span class="p-vcentered text-left" :class="{'expanded': isExpanded}">
         <BaseIcon
            :icon-name="notificationStatus.iconName"
            class="mr-2"
            :size="24"
         />
         <span class="notification-message">{{ message }}</span>
      </span>
      <button
         v-if="actionLabel"
         class="btn btn-link btn-sm notification-action"
         @click="runAction"
      >
         {{ actionLabel }}
      </button>
      <BaseIcon
         v-if="isExpandable"
         v-button="isExpanded ? t('general.showLess') : t('general.showMore')"
         :icon-name="isExpanded ? 'chevron-up' : 'chevron-down'"
         class=" c-hand expand-btn"
         :size="24"
         :aria-expanded="isExpanded"
         @click="toggleExpand"
      />
      <button
         class="btn btn-clear ml-2"
         :aria-label="t('general.close')"
         @click="hideToast"
      />
   </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';

const { t } = useI18n();

const props = defineProps({
   message: {
      type: String,
      default: ''
   },
   status: {
      type: String,
      default: ''
   },
   /** A button after the message (e.g. "Details"): emits `action` and closes the notification */
   actionLabel: {
      type: String,
      default: ''
   }
});
const isExpanded = ref(false);
const emit = defineEmits(['close', 'action']);

const notificationStatus = computed(() => {
   let className = '';
   let iconName = '';
   switch (props.status) {
      case 'success':
         className = 'toast-success';
         iconName = 'check';
         break;
      case 'error':
         className = 'toast-error';
         iconName = 'alert-rhombus';
         break;
      case 'warning':
         className = 'toast-warning';
         iconName = 'alert-triangle';
         break;
      case 'primary':
         className = 'toast-primary';
         iconName = 'info';
         break;
   }

   return { className, iconName };
});

const isExpandable = computed(() => props.message.length > 80);

const hideToast = () => {
   emit('close');
};

const runAction = () => {
   emit('action');
   emit('close');
};

const toggleExpand = () => {
   isExpanded.value = !isExpanded.value;
};
</script>

<style scoped>
  .toast {
    display: flex;
    justify-content: space-between;
    user-select: text;
    word-break: break-all;
    width: fit-content;
    margin-left: auto;
  }

  .notification-message {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    display: inline-block;
    max-width: 30rem;
  }

  .notification-action {
    color: inherit;
    text-decoration: underline;
    white-space: nowrap;
    align-self: center;
  }

  .expand-btn {
    align-items: initial;
  }

  .expanded .notification-message {
    white-space: initial;
  }
</style>
