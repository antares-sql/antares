import { useI18n } from 'vue-i18n';

import { RiskPart } from '@/libs/rowChecks';

/** Why a difference is a risk, with the number of rows where they were counted */
export function useRiskText () {
   const { t, locale } = useI18n();
   const partText = ({ reason, rows }: RiskPart) => {
      if (rows) return t(`database.comparison.counted.${reason}`, { n: rows.toLocaleString(locale.value) }, rows);
      return `${t(`database.comparison.reasons.${reason}`)}${rows === null ? ` (${t('database.comparison.rowsUnknown')})` : ''}`;
   };
   return { partText };
}
