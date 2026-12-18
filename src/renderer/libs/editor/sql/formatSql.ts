import { Customizations } from 'common/interfaces/customizations';
import { DialectOptions, duckdb, formatDialect, KeywordCase, mariadb, mysql, postgresql, sql, transactsql } from 'sql-formatter';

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

type Token = Parameters<DialectOptions['tokenizerOptions']['postProcess']>[0][number];

const isComment = (token: Token) => token.type === 'BLOCK_COMMENT' || token.type === 'LINE_COMMENT';

/*
 * sql-formatter (14+) turns a function name not followed by "(" into an identifier, written as typed whatever
 * the case options: CURRENT_TIMESTAMP, VARCHAR(MAX), MySQL IS NULL / IS NOT NULL (listed among its functions).
 * Read as keywords they follow the case, as with sql-formatter 13.
 */
const functionNamesWithoutParenAsKeywords = (tokens: Token[]): Token[] => tokens.map((token, i) => {
   if (token.type !== 'RESERVED_FUNCTION_NAME') return token;
   let next = i + 1;
   while (tokens[next] && isComment(tokens[next])) next++;
   const isCall = tokens[next]?.type === 'OPEN_PAREN' && tokens[next].text === '(';
   return isCall ? token : { ...token, type: 'RESERVED_KEYWORD' } as Token;
});

const withFunctionNamesCase = (dialect: DialectOptions): DialectOptions => {
   const { postProcess } = dialect.tokenizerOptions;
   return {
      ...dialect,
      tokenizerOptions: {
         ...dialect.tokenizerOptions,
         postProcess: tokens => functionNamesWithoutParenAsKeywords(postProcess ? postProcess(tokens) : tokens)
      }
   };
};

/** Built once: sql-formatter caches the compiled dialect by options object */
const dialects: Record<NonNullable<Customizations['formatterLanguage']>, DialectOptions> = {
   sql: withFunctionNamesCase(sql),
   mysql: withFunctionNamesCase(mysql),
   mariadb: withFunctionNamesCase(mariadb),
   postgresql: withFunctionNamesCase(postgresql),
   transactsql: withFunctionNamesCase(transactsql),
   duckdb: withFunctionNamesCase(duckdb)
};

/** Formats SQL for the query editor */
export const formatQuery = (sql: string, language: Customizations['formatterLanguage'], { keywordCase, indent }: FormatQueryOptions) =>
   formatDialect(sql, {
      dialect: dialects[language ?? 'sql'],
      keywordCase,
      functionCase: keywordCase,
      dataTypeCase: keywordCase,
      ...formatterIndentation(indent)
   });
