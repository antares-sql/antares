import { storeToRefs } from 'pinia';

import { formatQuery } from '@/libs/editor/sql/formatSql';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

/** A query Antares wrote in a new query tab, formatted: not run, it is usually changed first */
export function useOpenQuery () {
   const { formatKeywordCase, editorIndentation } = storeToRefs(useSettingsStore());
   const { getWorkspace, newTab } = useWorkspacesStore();

   const openQuery = ({ uid, sql, schema }: { uid: string; sql: string; schema?: string }) => {
      let content = sql;
      try {
         content = formatQuery(sql, getWorkspace(uid)?.customizations?.formatterLanguage, {
            keywordCase: formatKeywordCase.value,
            indent: editorIndentation.value
         });
      }
      catch { // The formatter can't parse some statements: as it is
      }
      newTab({ uid, content, type: 'query', schema });
   };

   return { openQuery };
}
