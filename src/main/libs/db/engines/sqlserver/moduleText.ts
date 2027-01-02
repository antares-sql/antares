import { scanSql } from 'common/libs/sqlScanner';

/**
 * Text of the modules of SQL Server (views, triggers, procedures, functions). The catalog doesn't tell the default values of
 * the parameters, nor the options after WITH as they are written: they are read from the definition, and a change replaces
 * only its own part.
 */

interface Range {
   start: number;
   end: number;
}

interface Token extends Range {
   text: string;
}

export interface ModuleParameter extends Range {
   /** With its @ */
   name: string;
   /** Type as it is declared, also with VARYING, NOT NULL and READONLY */
   declared: string;
   default?: string;
}

interface ModuleStart {
   /** From CREATE to the kind of the module, excluded */
   create: Range;
   name: Range;
}

export interface ViewHeader extends ModuleStart {
   /** With the names of the columns after the one of the view */
   hasColumns: boolean;
   /** Start of the query, after AS */
   body: number;
}

export interface TriggerHeader extends ModuleStart {
   table: Range;
   /** AFTER INSERT, UPDATE */
   event: Range;
   /** Start of the code, after AS */
   body: number;
}

export interface ModuleHeader extends ModuleStart {
   /** Where the first parameter goes if there are none */
   parametersStart: number;
   parameters: ModuleParameter[];
   /** Only of the functions: the type, TABLE or the variable of the table with its columns */
   returns?: Range;
   /** Start of the code, after AS */
   body: number;
}

/** Words, symbols and quoted parts of a definition, without the comments */
export function moduleTokens (definition: string): Token[] {
   return scanSql(definition, 'mssql').flatMap(({ type, start, end }) => {
      if (type === 'comment') return [];
      if (type !== 'code') return [{ text: definition.slice(start, end), start, end }];
      return [...definition.slice(start, end).matchAll(/[\p{L}_#@][\p{L}\p{N}_@#$]*|[^\s]/gu)]
         .map(match => ({ text: match[0], start: start + match.index, end: start + match.index + match[0].length }));
   });
}

/** The same text with LF line ends, like in the editor */
export const withLineFeeds = (definition: string) => definition.replace(/\r\n?/g, '\n');

/** A part of a text without its comments */
function textOf (sql: string, { start, end }: Range): string {
   return scanSql(sql.slice(start, end), 'mssql')
      .map(segment => segment.type === 'comment' ? ' ' : sql.slice(start + segment.start, start + segment.end))
      .join('')
      .trim();
}

/** Reads the beginning of CREATE <kind> <name>. null if the text is another one */
function readStart (definition: string, kinds: RegExp) {
   const tokens = moduleTokens(definition);
   const word = (i: number) => tokens[i]?.text.toUpperCase();
   const rangeOf = (first: number, end: number): Range => ({ start: tokens[first].start, end: tokens[end - 1].end });

   /** First token from `from` that satisfies the condition, outside the parentheses opened after it */
   const find = (from: number, isFound: (i: number) => boolean) => {
      let depth = 0;
      for (let i = from; i < tokens.length; i++) {
         if (depth === 0 && isFound(i)) return i;
         if (word(i) === '(') depth++;
         else if (word(i) === ')') depth--;
      }
      return -1;
   };

   /** Index after a name with one or more parts */
   const nameEnd = (i: number) => {
      while (word(i + 1) === '.') i += 2;
      return i + 1;
   };

   /** Start of the code: after that AS, without spaces */
   const bodyAt = (i: number) => {
      const start = word(i) === 'AS' ? tokens[i].end : tokens[i].start;
      return start + /^\s*/.exec(definition.slice(start))[0].length;
   };

   // WITH EXECUTE AS OWNER is an option
   const isBodyAs = (i: number) => word(i) === 'AS' && !/^(EXEC|EXECUTE)$/.test(word(i - 1));

   const kind = tokens.findIndex((_, i) => kinds.test(word(i)));
   if (kind < 1 || !tokens[kind + 1] || !/^(CREATE|ALTER)$/.test(word(0))) return null;

   const next = nameEnd(kind + 1);
   if (next > tokens.length) return null;
   return {
      tokens,
      word,
      rangeOf,
      find,
      nameEnd,
      bodyAt,
      isBodyAs,
      kind: word(kind),
      next,
      start: { create: { start: tokens[0].start, end: tokens[kind].start }, name: rangeOf(kind + 1, next) }
   };
}

/** Parts of CREATE VIEW. null if the text is another one */
export function viewHeader (definition: string): ViewHeader | null {
   const read = readStart(definition, /^VIEW$/);
   if (!read) return null;
   const { word, find, next } = read;

   const hasColumns = word(next) === '(';
   const options = hasColumns ? find(next + 1, i => word(i) === ')') + 1 : next;
   // Without them, that parenthesis would be the one of a query
   if (!options || !/^(WITH|AS)$/.test(word(options) ?? '')) return null;
   const body = find(options, read.isBodyAs);
   return body === -1 ? null : { ...read.start, hasColumns, body: read.bodyAt(body) };
}

/** Parts of CREATE TRIGGER on a table or a view. null if the text is another one */
export function triggerHeader (definition: string): TriggerHeader | null {
   const read = readStart(definition, /^TRIGGER$/);
   if (!read || read.word(read.next) !== 'ON' || !read.tokens[read.next + 1]) return null;
   const { word, find, rangeOf, next } = read;

   const tableEnd = read.nameEnd(next + 1);
   const event = find(tableEnd, i => /^(FOR|AFTER|INSTEAD)$/.test(word(i)));
   const body = find(tableEnd, read.isBodyAs);
   if (event === -1 || body < event) return null;
   // NOT FOR REPLICATION isn't one of the events
   const eventEnd = find(event, i => i === body || /^(WITH|NOT)$/.test(word(i)));
   return { ...read.start, table: rangeOf(next + 1, tableEnd), event: rangeOf(event, eventEnd), body: read.bodyAt(body) };
}

/** Parts of CREATE PROCEDURE or CREATE FUNCTION. null if the text is another one */
export function moduleHeader (definition: string): ModuleHeader | null {
   const read = readStart(definition, /^(PROC|PROCEDURE|FUNCTION)$/);
   if (!read) return null;
   const { tokens, word, rangeOf, find } = read;
   const isFunction = read.kind === 'FUNCTION';
   let i = read.next;

   // Number of a procedure: p;1
   if (word(i) === ';') {
      i++;
      while (/^\d$/.test(word(i) ?? '')) i++;
   }

   let parametersStart = tokens[i - 1].end;
   let parametersEnd = i;
   const isParenthesized = word(i) === '(';
   if (isParenthesized) {
      parametersStart = tokens[i].end;
      i++;
      parametersEnd = find(i, j => word(j) === ')');
   }
   else if (word(i)?.startsWith('@')) {
      // `@a AS INT`: that AS isn't the one of the body
      const first = i;
      parametersEnd = find(i, j => /^(WITH|FOR|AS)$/.test(word(j)) && !(word(j) === 'AS' && word(j - 1).startsWith('@') && (j - 1 === first || word(j - 2) === ',')));
   }
   if (parametersEnd === -1) return null;

   const parameters: ModuleParameter[] = [];
   while (i < parametersEnd) {
      const comma = find(i, j => word(j) === ',' || j === parametersEnd);
      let last = comma;
      if (last - i < 2) return null;
      const parameter = rangeOf(i, last);
      const type = word(i + 1) === 'AS' ? i + 2 : i + 1;
      const equal = find(type, j => word(j) === '=' || j === last);
      // A default can be a bare word, even this one
      if (/^(OUT|OUTPUT)$/.test(word(last - 1)) && last - 1 !== equal + 1) last--;
      const typeEnd = Math.min(equal, last);
      if (typeEnd <= type) return null;
      parameters.push({
         ...parameter,
         name: tokens[i].text,
         declared: textOf(definition, rangeOf(type, typeEnd)),
         ...(equal < last - 1 ? { default: textOf(definition, rangeOf(equal + 1, last)) } : {})
      });
      i = comma + 1;
   }

   i = isParenthesized ? parametersEnd + 1 : parametersEnd;
   let returns: Range;
   if (isFunction) {
      if (word(i) !== 'RETURNS') return null;
      const end = find(i + 1, j => /^(WITH|AS|BEGIN|RETURN)$/.test(word(j)) && !(word(j) === 'AS' && word(j - 1).startsWith('@')));
      if (end <= i + 1) return null;
      returns = rangeOf(i + 1, end);
      i = end;
   }

   // The AS of a function can be left out
   const body = find(i, j => read.isBodyAs(j) || (isFunction && /^(BEGIN|RETURN)$/.test(word(j))));
   if (body === -1) return null;

   return {
      ...read.start,
      parametersStart,
      parameters,
      returns,
      body: read.bodyAt(body)
   };
}

interface StartChanges {
   orAlter: boolean;
   /** Quoted, with the schema */
   name: string;
}

interface TextEdit extends Range {
   text: string;
}

function editText (definition: string, edits: TextEdit[]): string {
   return [...edits]
      .sort((a, b) => b.start - a.start || b.end - a.end)
      .reduce((sql, { start, end, text }) => sql.slice(0, start) + text + sql.slice(end), definition);
}

function startEdits (definition: string, { create, name }: ModuleStart, changes: StartChanges): TextEdit[] {
   const between = definition.slice(create.start, create.end);
   const comments = scanSql(between, 'mssql').filter(({ type }) => type === 'comment').map(({ start, end }) => `${between.slice(start, end)}\n`);
   return [{ ...create, text: `CREATE ${changes.orAlter ? 'OR ALTER ' : ''}${comments.join('')}` }, { ...name, text: changes.name }];
}

/** The code in place of the one that starts at `start`, never next to the word before it */
const bodyEdit = (definition: string, start: number, sql: string): TextEdit =>
   ({ start, end: definition.length, text: /\s/.test(definition[start - 1]) ? sql : `\n${sql}` });

/** The query of a view as it's edited: with all that follows the name if the columns have names there, as they go together */
export const viewBody = (definition: string, header: ViewHeader) => definition.slice(header.hasColumns ? header.name.end : header.body).trim();

/** The definition of a view with another name or query (the one of `viewBody()`), and everything else as it is */
export function changeView (definition: string, header: ViewHeader, changes: StartChanges & { sql: string }): string {
   const isWithHeader = /^(\(|AS\b|WITH\s+(SCHEMABINDING|VIEW_METADATA|ENCRYPTION)\b)/i;
   const typed = header.hasColumns && isWithHeader.test(changes.sql) && viewHeader(`CREATE VIEW v ${changes.sql}`);
   return editText(definition, [
      ...startEdits(definition, header, changes),
      bodyEdit(definition, header.hasColumns ? header.name.end : header.body, header.hasColumns && !typed ? `AS\n${changes.sql}` : changes.sql)
   ]);
}

/** The definition of a trigger with the changes, and everything else as it is. `event` is missing if it didn't change */
export function changeTrigger (definition: string, header: TriggerHeader, changes: StartChanges & { table: string; event?: string; sql: string }): string {
   return editText(definition, [
      ...startEdits(definition, header, changes),
      { ...header.table, text: changes.table },
      ...(changes.event ? [{ ...header.event, text: changes.event }] : []),
      bodyEdit(definition, header.body, changes.sql)
   ]);
}

export interface ModuleChanges extends StartChanges {
   /** All the parameters after the change: `index` is the one in the text, `sql` is missing if it stays as it is */
   parameters: { index: number; sql?: string }[];
   /** What takes the place of the type a function returns, if it changed */
   returns?: string;
   sql: string;
}

/** The definition with the changes, and everything else as it is: options, comments, parameters that didn't change */
export function changeModule (definition: string, header: ModuleHeader, changes: ModuleChanges): string {
   const old = header.parameters;
   const edits = startEdits(definition, header, changes);
   const replace = ({ start, end }: Range, text: string) => edits.push({ start, end, text });

   const kept = changes.parameters.filter(({ index }) => index > -1);
   const isProcedure = !header.returns;
   if (!kept.length) {
      const sql = changes.parameters.map(param => param.sql).join(isProcedure ? ',\n   ' : ', ');
      const range = { start: old[0]?.start ?? header.parametersStart, end: old[old.length - 1]?.end ?? header.parametersStart };
      if (old.length || sql) replace(range, old.length || !isProcedure ? sql : `\n   ${sql}\n`);
   }
   else {
      const separator = isProcedure ? ',\n   ' : ', ';
      const commaAfter = (i: number) => moduleTokens(definition.slice(old[i].end, old[i + 1].start))[0].start + old[i].end;
      const firstKept = kept[0].index;

      old.forEach((param, i) => {
         if (kept.some(({ index }) => index === i)) return;
         // With the comma that isn't needed anymore, not with the comments next to it
         const comma = commaAfter(i < firstKept ? i : i - 1);
         replace({ start: comma, end: comma + 1 }, '');
         replace(param, '');
      });

      let previous = -1;
      let added: string[] = [];
      const addAfter = () => {
         if (added.length && previous > -1) replace({ start: old[previous].end, end: old[previous].end }, added.map(sql => separator + sql).join(''));
         added = [];
      };
      for (const { index, sql } of changes.parameters) {
         if (index === -1) {
            added.push(sql);
            continue;
         }
         const before = previous === -1 ? added.map(sql => sql + separator).join('') : '';
         addAfter();
         if (before || sql) replace({ start: old[index].start, end: old[index].end }, before + (sql ?? definition.slice(old[index].start, old[index].end)));
         previous = index;
      }
      addAfter();
   }

   if (changes.returns) replace(header.returns, changes.returns);
   edits.push(bodyEdit(definition, header.body, changes.sql));
   return editText(definition, edits);
}
