import { i18n } from '@/i18n';
import { useNotificationsStore } from '@/stores/notifications';

/** Every copy of the app goes through here: a notification says it's done, in place of the one of the previous copy */
const copy = async (write: () => Promise<void>, message = i18n.global.t('general.copiedToClipboard')) => {
   const { addNotification } = useNotificationsStore();
   try {
      await write();
      addNotification({ status: 'success', message, isCopy: true });
   }
   catch (err) {
      addNotification({ status: 'error', message: String(err) });
   }
};

/** Copies a text. `message`: what the notification says, when there is more to say than "copied" */
export const copyText = (text: string, message?: string) => copy(() => navigator.clipboard.writeText(text), message);

/** Copies something else than a plain text: its representations by MIME type */
export const copyItem = (item: Record<string, Blob>, message?: string) => copy(() => navigator.clipboard.write([new ClipboardItem(item)]), message);
