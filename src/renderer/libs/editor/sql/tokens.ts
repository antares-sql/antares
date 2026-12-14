export interface SqlToken {
   value: string;
   /** A name: bare word or quoted identifier ("x", `x`, [x]) */
   isName: boolean;
   /** Quoted names are never keywords */
   isQuoted: boolean;
}

/** Quoted identifiers, string literals (skipped as a single token), words and any other single character */
const tokenRegex = /"([^"]*)"|`([^`]*)`|\[([^\]]*)\]|'(?:[^']|'')*'|([\w$]+)|(\S)/g;

/** Rough SQL tokens, enough to read the shape of a statement while it is being written */
export const tokenizeSql = (sql: string): SqlToken[] => {
   const tokens: SqlToken[] = [];
   for (const match of sql.matchAll(tokenRegex)) {
      const quoted = match[1] ?? match[2] ?? match[3];
      if (quoted !== undefined) tokens.push({ value: quoted, isName: true, isQuoted: true });
      else if (match[4] !== undefined) tokens.push({ value: match[4], isName: true, isQuoted: false });
      else tokens.push({ value: match[0], isName: false, isQuoted: false });
   }
   return tokens;
};

/** A bare word among the given lower case keywords */
export const isSqlKeyword = (token: SqlToken | undefined, words: Set<string>) =>
   !!token && token.isName && !token.isQuoted && words.has(token.value.toLowerCase());
