<template>
   <div
      id="notifications-board"
      @mouseenter="clearTimeouts"
      @focusin="clearTimeouts"
      @focusout="rearmTimeouts"
      @mouseleave="rearmTimeouts"
   >
      <TransitionGroup tag="div" name="slide-fade">
         <BaseNotification
            v-for="notification in latestNotifications"
            :key="notification.uid"
            :message="notification.message"
            :status="notification.status"
            :action-label="notification.action?.label"
            @action="notification.action?.run()"
            @close="removeNotification(notification.uid)"
         />
      </TransitionGroup>
   </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed, Ref, ref, watch } from 'vue';

import BaseNotification from '@/components/BaseNotification.vue';
import { Notification, useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';

const notificationsStore = useNotificationsStore();
const settingsStore = useSettingsStore();

const { removeNotification } = notificationsStore;

const { notifications } = storeToRefs(notificationsStore);
const { notificationsTimeout, keepErrorNotifications } = storeToRefs(settingsStore);

const timeouts: Ref<Record<string, NodeJS.Timeout>> = ref({});

const latestNotifications = computed(() => notifications.value.slice(0, 10));

/** Closes the notification after the timeout (plus extra ms), unless it is an error kept until closed */
const armTimeout = (notification: Notification, extra = 0) => {
   if (timeouts.value[notification.uid]) return;
   if (keepErrorNotifications.value && notification.status === 'error') return;
   timeouts.value[notification.uid] = setTimeout(() => {
      removeNotification(notification.uid);
      delete timeouts.value[notification.uid];
   }, (notificationsTimeout.value * 1000) + extra);
};

// Not their number: a notification can take the place of another one
watch(() => notifications.value[0]?.uid, (uid) => {
   if (uid) armTimeout(notifications.value[0]);
});

const clearTimeouts = () => {
   for (const uid in timeouts.value) {
      clearTimeout(timeouts.value[uid]);
      delete timeouts.value[uid];
   }
};

const rearmTimeouts = () => {
   const delay = 50;
   let i = notifications.value.length * delay;
   for (const notification of notifications.value) {
      armTimeout(notification, i);
      i = i > delay ? i - delay : 0;
   }
};
</script>

<style lang="scss">
  #notifications-board {
    position: absolute;
    z-index: 999;
    right: 1rem;
    bottom: 1rem;
  }
</style>
