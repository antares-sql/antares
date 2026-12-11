import { Customizations } from 'common/interfaces/customizations';
import { format, KeywordCase } from 'sql-formatter';

export type { KeywordCase };

/** Cases offered by Settings > Editor for the keywords written by "format query" */
export const KEYWORD_CASES: KeywordCase[] = ['upper', 'lower', 'preserve'];

export const isKeywordCase = (value: unknown): value is KeywordCase =>
   KEYWORD_CASES.includes(value as KeywordCase);

/** Formats SQL for the query editor: keywordCase applies to keywords, functions and data types */
export const formatQuery = (sql: string, language: Customizations['formatterLanguage'], keywordCase: KeywordCase) =>
   format(sql, { language: language ?? 'sql', keywordCase });
