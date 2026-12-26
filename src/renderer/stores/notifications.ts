import { uidGen } from 'common/libs/uidGen';
import { defineStore } from 'pinia';

import { announce } from '@/libs/a11y/announce';

import { useConsoleStore } from './console';

export interface NotificationAction {
   label: string;
   run: () => void;
}

export interface Notification {
   uid: string;
   status: string;
   message: string;
   /** A button after the message */
   action?: NotificationAction;
   /** Tells that something was copied: only the last one is shown, and it's not in the console */
   isCopy?: boolean;
}

export const useNotificationsStore = defineStore('notifications', {
   state: () => ({
      notifications: [] as Notification[]
   }),
   actions: {
      addNotification (payload: { status: string; message: string; action?: NotificationAction; isCopy?: boolean }) {
         const notification: Notification = { uid: uidGen('N'), ...payload };
         if (notification.isCopy)
            this.notifications = (this.notifications as Notification[]).filter(item => !item.isCopy);
         this.notifications.unshift(notification);
         if (notification.status !== 'error') announce(notification.message);
         if (notification.isCopy) return;

         useConsoleStore().putLog('debug', {
            level: notification.status,
            process: 'renderer',
            message: notification.message,
            date: new Date()
         });
      },
      removeNotification (uid: string) {
         this.notifications = (this.notifications as Notification[]).filter(item => item.uid !== uid);
      }
   }
});
