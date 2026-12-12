/** A table named in a query: its schema only when written (`schema.table`) */
export interface AliasedTable {
   schema?: string;
   table: string;
}

interface Token {
   value: string;
   /** A name: bare word or quoted identifier ("x", `x`, [x]) */
   isName: boolean;
   /** Quoted names are never keywords */
   isQuoted: boolean;
}

/** Words that can follow a table instead of an alias */
const NOT_ALIASES = new Set([
   'where', 'join', 'left', 'right', 'inner', 'outer', 'full', 'cross', 'natural', 'straight_join', 'on', 'using',
   'group', 'order', 'having', 'limit', 'offset', 'fetch', 'window', 'union', 'except', 'intersect', 'minus',
   'set', 'values', 'returning', 'for', 'lateral', 'with', 'as', 'tablesample', 'partition', 'select', 'from',
   'into', 'when', 'then', 'else', 'end', 'default', 'output', 'option', 'pivot', 'unpivot', 'apply', 'and', 'or'
]);

/** Keywords followed by a table reference */
const TABLE_INTRODUCERS = new Set(['from', 'join', 'update']);

const tokenRegex = /"([^"]*)"|`([^`]*)`|\[([^\]]*)\]|'(?:[^']|'')*'|([\w$]+)|(\S)/g;

const tokenize = (sql: string): Token[] => {
   const tokens: Token[] = [];
   for (const match of sql.matchAll(tokenRegex)) {
      const quoted = match[1] ?? match[2] ?? match[3];
      if (quoted !== undefined) tokens.push({ value: quoted, isName: true, isQuoted: true });
      else if (match[4] !== undefined) tokens.push({ value: match[4], isName: true, isQuoted: false });
      else tokens.push({ value: match[0], isName: false, isQuoted: false });
   }
   return tokens;
};

const isKeyword = (token: Token, words: Set<string>) => token && token.isName && !token.isQuoted && words.has(token.value.toLowerCase());

/** The statement around the cursor: between the semicolons before and after it */
const statementAt = (sql: string, pos: number) => {
   const start = sql.lastIndexOf(';', pos - 1) + 1;
   const end = sql.indexOf(';', pos);
   return sql.slice(start, end === -1 ? sql.length : end);
};

/** Aliases of the tables in a statement: `FROM film f`, `JOIN actor AS a`, `FROM city c, country co`, `UPDATE film f` */
const tableAliases = (statement: string): Map<string, AliasedTable> => {
   const tokens = tokenize(statement);
   const aliases = new Map<string, AliasedTable>();

   for (let i = 0; i < tokens.length; i++) {
      if (!isKeyword(tokens[i], TABLE_INTRODUCERS)) continue;
      const isFrom = tokens[i].value.toLowerCase() === 'from';

      let j = i + 1;
      do {
         const first = tokens[j];
         if (!first?.isName || isKeyword(first, NOT_ALIASES)) break;
         let reference: AliasedTable = { table: first.value };
         j++;
         if (tokens[j]?.value === '.' && tokens[j + 1]?.isName) {
            reference = { schema: first.value, table: tokens[j + 1].value };
            j += 2;
         }

         const hasAs = isKeyword(tokens[j], new Set(['as']));
         if (hasAs) j++;
         const alias = tokens[j];
         if (alias?.isName && !isKeyword(alias, NOT_ALIASES)) {
            aliases.set(alias.value.toLowerCase(), reference);
            j++;
         }

         // Only FROM lists tables with commas (in UPDATE a comma belongs to SET)
         if (!(isFrom && tokens[j]?.value === ',')) break;
         j++;
      } while (j < tokens.length);
   }

   return aliases;
};

/** The table an alias stands for in the statement at the cursor, or null if it is not an alias there */
export const resolveTableAlias = (sql: string, pos: number, alias: string): AliasedTable | null =>
   tableAliases(statementAt(sql, pos)).get(alias.toLowerCase()) ?? null;
