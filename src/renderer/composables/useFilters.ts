import { formatDateTime, isValidDateTime } from 'common/libs/dates';

import { i18n } from '@/i18n';
import { escapeHtml } from '@/libs/sanitize';

export function useFilters () {
   const cutText = (string: string, length: number, escape?: boolean) => {
      if (typeof string !== 'string') return string;
      if (escape) string = string.replace(/\s{2,}/g, ' ');
      return string.length > length ? `${string.substring(0, length)}...` : string;
   };

   const lastPart = (string: string, length: number) => {
      if (!string) return '';

      string = string.split(/[/\\]+/).pop();
      if (string.length >= length)
         string = `...${string.slice(-length)}`;
      return string;
   };

   const formatDate = (date: Date) => isValidDateTime(date) ? formatDateTime(date, 'HH:mm:ss - YYYY/MM/DD') : date;

   const localeString = (number: number | null) => {
      if (number !== null)
         return number.toLocaleString(i18n.global.locale.value); // UI language, not the OS one
   };

   const wrapNumber = (num: number | string) => {
      if (!num) return '';
      return `(${num})`;
   };

   const parseKeys = (keys: Record<number, string>[]) => {
      const isMacOS = process.platform === 'darwin';
      // Shortcuts can come from an imported file: their keys are escaped. dir="ltr": key combinations keep their order in right-to-left languages
      return `<span dir="ltr">${(keys as string[]).map(k => (
         k.split('+')
            .map(sk => (
               `<code class="text-bold">${escapeHtml(sk)}</code>`
            )))
         .join('+')
         .replaceAll('CommandOrControl', isMacOS ? 'Command' : 'Control')
      ).join(', ')}</span>`;
   };

   return {
      cutText,
      formatDate,
      wrapNumber,
      lastPart,
      localeString,
      parseKeys
   };
}
