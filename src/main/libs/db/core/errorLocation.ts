import { ClientCode } from 'common/interfaces/antares';
import { scanSql } from 'common/libs/sqlScanner';

/**
 * What an engine tells about where a statement failed, read from its error by the engine parsers
 * (`<engine>ErrorHints`). Lines and columns count from 1, the offset from 0.
 */
export interface ErrorHints {
   /** Character of the statement where the error is */
   offset?: number;
   line?: number;
   column?: number;
   /** Name or token the error is about, looked for on the line if one is given, else in the whole statement */
   token?: string;
   /** Text of the statement from the error on (MySQL "near '...'"): '' when the error is at its end */
   near?: string;
}

export interface ErrorRange {
   from: number;
   to: number;
}

const isWordChar = (char: string) => !!char && /[\w$#@\u0080-￿]/.test(char);

/** End of the token at `from`: a word, a quoted identifier, or a single character */
const tokenEnd = (statement: string, from: number, client: ClientCode) => {
   if (from >= statement.length) return from;

   if (isWordChar(statement[from])) {
      let end = from;
      while (isWordChar(statement[end])) end++;
      return end;
   }

   const quoted = scanSql(statement, client).find(segment => segment.start === from && segment.type === 'identifier');
   return quoted ? quoted.end : from + 1;
};

const lineBounds = (statement: string, line: number): ErrorRange | null => {
   const lines = statement.split('\n');
   if (line < 1 || line > lines.length) return null;
   const from = lines.slice(0, line - 1).reduce((acc, text) => acc + text.length + 1, 0);
   return { from, to: from + lines[line - 1].length };
};

/** First whole-word occurrence of a name in the code or the quoted identifiers of the statement, not in strings or comments */
const findToken = (statement: string, token: string, client: ClientCode, within: ErrorRange): ErrorRange | null => {
   if (!token) return null;
   const searchable = scanSql(statement, client).filter(segment => segment.type === 'code' || segment.type === 'identifier');
   const text = statement.toLowerCase();
   const needle = token.toLowerCase();

   for (let at = text.indexOf(needle, within.from); at !== -1 && at + needle.length <= within.to; at = text.indexOf(needle, at + 1)) {
      const end = at + needle.length;
      const isWhole = !(isWordChar(needle[0]) && isWordChar(statement[at - 1])) &&
         !(isWordChar(needle[needle.length - 1]) && isWordChar(statement[end]));
      if (isWhole && searchable.some(segment => segment.start <= at && end <= segment.end))
         return { from: at, to: end };
   }

   return null;
};

/** Part of the statement where it failed, from the hints of the engine: null when they don't fit it */
export const locateError = (statement: string, hints: ErrorHints | null, client: ClientCode): ErrorRange | null => {
   if (!hints || !statement) return null;
   const whole = { from: 0, to: statement.length };

   if (hints.offset !== undefined) {
      if (hints.offset < 0 || hints.offset > statement.length) return null;
      return { from: hints.offset, to: tokenEnd(statement, hints.offset, client) };
   }

   const line = hints.line !== undefined ? lineBounds(statement, hints.line) : null;
   if (hints.line !== undefined && !line) return null;

   if (hints.near !== undefined) {
      if (!hints.near.trim()) {
         const end = statement.replace(/[\s;]*$/, '').length;
         return { from: end, to: end };
      }
      const at = statement.indexOf(hints.near.split('\n')[0], line ? line.from : 0);
      if (at !== -1) return { from: at, to: tokenEnd(statement, at, client) };
   }

   if (line && hints.column !== undefined) {
      const from = line.from + hints.column - 1;
      if (from < line.from || from > line.to) return null;
      return { from, to: tokenEnd(statement, from, client) };
   }

   const found = findToken(statement, hints.token, client, line ?? whole);
   if (found || !line) return found;

   // Only the line is known: all of it, without the indentation
   const indent = statement.slice(line.from, line.to).search(/\S/);
   return indent === -1 ? null : { from: line.from + indent, to: line.to };
};

/** Message of a driver error, or the text of whatever was thrown */
export const errorMessage = (err: unknown): string =>
   typeof (err as { message?: unknown })?.message === 'string' ? (err as { message: string }).message : String(err ?? '');

/** Last part of a qualified name (schema.table.column → column), as written in the statement more often than not */
export const lastNamePart = (name: string) => name.split('.').pop();
