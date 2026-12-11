import { Customizations } from 'common/interfaces/customizations';
import { format, KeywordCase } from 'sql-formatter';

import { formatterIndentation, Indentation } from '../indentation';

export type { KeywordCase };

/** Cases offered by Settings > Editor for the keywords written by "format query" */
export const KEYWORD_CASES: KeywordCase[] = ['upper', 'lower', 'preserve'];

export const isKeywordCase = (value: unknown): value is KeywordCase =>
   KEYWORD_CASES.includes(value as KeywordCase);

export interface FormatQueryOptions {
   /** Applies to keywords, functions and data types */
   keywordCase: KeywordCase;
   indent: Indentation;
}

/** Formats SQL for the query editor */
export const formatQuery = (sql: string, language: Customizations['formatterLanguage'], { keywordCase, indent }: FormatQueryOptions) =>
   format(sql, { language: language ?? 'sql', keywordCase, ...formatterIndentation(indent) });
