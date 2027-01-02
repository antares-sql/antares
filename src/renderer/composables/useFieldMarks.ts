import { Ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { isFieldChanged } from '@/libs/unsavedMarks';

/**
 * Marks what is changed and not saved yet in the editor of an element (view, function, trigger...), as in the one of a table.
 *
 * @param original element as it is in the database
 * @param local copy edited by the tab
 * @param isReady false while the element is being read, or when it isn't in the database yet
 */
export function useFieldMarks<T extends object> (original: Ref<T>, local: Ref<T>, isReady: () => boolean) {
   const { t } = useI18n();

   /** Whether one of the fields is changed */
   const isMarked = (...fields: (keyof T)[]) => isReady() && fields.some(field => isFieldChanged(original.value, local.value, field));

   /** Tooltip of the button of a window: the dot on it is not enough to tell what it means */
   const windowTitle = (title: string, isWindowChanged: boolean) => isWindowChanged ? `${title} (${t('application.unsavedChanges')})` : title;

   return { isMarked, windowTitle };
}
