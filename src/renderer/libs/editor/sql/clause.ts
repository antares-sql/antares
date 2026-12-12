import { SqlEntityType } from './completion';
import { tokenizeSql } from './tokens';

export interface CompletionScope {
   /** Kinds of schema elements that fit where the cursor is */
   entities: SqlEntityType[] | 'all';
   /** Whether column names fit */
   columns: boolean;
}

const TABLE_ELEMENTS: SqlEntityType[] = ['table', 'view', 'materializedView', 'function'];

const tableScope: CompletionScope = { entities: TABLE_ELEMENTS, columns: false };
/** In expressions triggers, events and procedures can't be referenced */
const expressionScope: CompletionScope = { entities: TABLE_ELEMENTS, columns: true };
const allScope: CompletionScope = { entities: 'all', columns: true };

/** Keyword that starts the clause → what fits after it */
const CLAUSES = new Map<string, CompletionScope>([
   ...['from', 'join', 'update', 'into', 'table', 'truncate', 'describe']
      .map(word => [word, tableScope] as [string, CompletionScope]),
   ['trigger', { entities: ['trigger'], columns: false }],
   ['event', { entities: ['scheduler'], columns: false }],
   ...['call', 'procedure', 'exec', 'execute']
      .map(word => [word, { entities: ['routine'], columns: false }] as [string, CompletionScope]),
   ['function', { entities: ['function'], columns: false }],
   ...['select', 'where', 'on', 'set', 'having', 'by', 'values', 'returning', 'when', 'then', 'else', 'limit', 'using']
      .map(word => [word, expressionScope] as [string, CompletionScope])
]);

/**
 * What the completion can offer at the end of `textBefore` (the document up to the word being typed), from the
 * innermost clause of the current statement: `FROM |` → tables, `DROP TRIGGER |` → triggers, `WHERE |` → columns...
 */
export const completionScope = (textBefore: string): CompletionScope => {
   const tokens = tokenizeSql(textBefore.slice(textBefore.lastIndexOf(';') + 1));
   let depth = 0;
   let insideParenthesis = false;

   for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (token.value === ')' && !token.isName) depth++;
      else if (token.value === '(' && !token.isName) {
         if (depth) depth--;
         else insideParenthesis = true;
      }
      else if (!depth && token.isName && !token.isQuoted) {
         const scope = CLAUSES.get(token.value.toLowerCase());
         // `INSERT INTO film (|` lists columns of the table, `FROM fn(|` takes values
         if (scope) return scope === tableScope && insideParenthesis ? expressionScope : scope;
      }
   }

   return allScope;
};
