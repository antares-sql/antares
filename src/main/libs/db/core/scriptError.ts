import { ClientCode, QueryResult, ScriptErrorContext } from 'common/interfaces/antares';

import { ErrorHints, locateError } from './errorLocation';

const CONTEXT = Symbol('scriptErrorContext');

type ErrorWithContext = { [CONTEXT]?: ScriptErrorContext };

/**
 * Attaches to the error of a failed statement where the script stopped, and the results of the statements run
 * before it. The error stays the same object (message, code, toString unchanged for every other caller of raw);
 * errors thrown as strings become an object that prints the same text. The first statement that failed wins.
 */
export const withScriptContext = (err: unknown, context: ScriptErrorContext): object => {
   const target = (typeof err === 'object' && err !== null)
      ? err as ErrorWithContext
      : { toString: () => String(err) } as ErrorWithContext;
   if (!target[CONTEXT]) target[CONTEXT] = context;
   return target;
};

/** Where the script stopped, if the error comes from a statement of raw */
export const scriptContextOf = (err: unknown): ScriptErrorContext | null =>
   (typeof err === 'object' && err !== null && (err as ErrorWithContext)[CONTEXT]) || null;

/** How an engine reads where a statement failed from its errors */
export interface ErrorLocator {
   client: ClientCode;
   hints: (err: unknown) => ErrorHints | null;
}

/**
 * For the `.catch` of the statement `index` (from 1) of `count` run by raw: rethrows its error with the script
 * context, a copy of the results so far and, with a locator, the part of the statement where it failed
 */
export const failedStatement = (statement: string, index: number, count: number, results: QueryResult[], locator?: ErrorLocator) =>
   (err: unknown): never => {
      const errorRange = locator ? locateError(statement, locator.hints(err), locator.client) : null;
      throw withScriptContext(err, {
         statementIndex: index,
         statementCount: count,
         statement,
         results: [...results],
         ...(errorRange ? { errorRange } : {})
      });
   };
