import { ClientCode } from 'common/interfaces/antares';
import { SnapshotColumn } from 'common/interfaces/schemaDiff';

import { withoutRedundantParentheses } from './parentheses';
import { isMySQL, isName, isSymbol, isWord, join, plainName, Token, tokenize } from './tokens';

/**
 * Texts of a snapshot in the form they are compared in: two servers write the same thing in different ways. What is not
 * known to be the same is left as it is: a difference too many is better than one that is not told.
 */

export interface TextContext {
   client: ClientCode;
   /** Schema of the text: its name is left out, or nothing would be the same in two schemas */
   schema: string;
   extensionNames?: Record<string, string[]>;
}

/** Without the name of the schema before the ones of its objects */
function withoutSchema (tokens: Token[], context: TextContext): Token[] {
   const { client, schema, extensionNames = {} } = context;
   if (client === 'firebird') return tokens; // It has none

   const own = client === 'pg' ? schema : schema.toLowerCase();
   const isOwn = (name: string) => (client === 'pg' ? name : name.toLowerCase()) === own;
   const result: Token[] = [];

   for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.tokens) {
         result.push({ ...token, text: join(withoutSchema(token.tokens, context)) });
         continue;
      }
      if (isName(token) && isSymbol(tokens[i + 1], '.') && !isSymbol(tokens[i - 1], '.')) {
         const name = plainName(token);
         let next = tokens[i + 2] ? plainName(tokens[i + 2]) : '';
         for (let j = i + 3; tokens[i + 2]?.type === 'symbol' && tokens[j]?.type === 'symbol' && !isSymbol(tokens[j], ')'); j++) next += tokens[j].text;
         if (isOwn(name) || extensionNames[name]?.includes(next)) {
            i++;
            continue;
         }
      }
      // Names in a text: nextval('app.seq'::regclass), nextval('app.seq')
      if (token.type === 'string' && (isWord(tokens[i + 3], 'regclass') || (isWord(tokens[i - 2], 'nextval') && isSymbol(tokens[i - 1], '(')))) {
         const qualified = /^'(?:"((?:[^"]|"")*)"|([^."]+))\.(.*)$/s.exec(token.text);
         if (qualified && isOwn(qualified[1]?.replaceAll('""', '"') ?? qualified[2])) {
            result.push({ ...token, text: `'${qualified[3]}` });
            continue;
         }
      }
      result.push(token);
   }
   return result;
}

/** Names and keywords in one case, for the short texts where the case never matters */
function foldCase (tokens: Token[], client: ClientCode): Token[] {
   const areNamesFolded = !['pg', 'firebird', 'mssql'].includes(client);
   return tokens.map(token => {
      if (token.type !== 'word' && !(token.type === 'identifier' && areNamesFolded)) return token;
      return { ...token, text: client === 'firebird' ? token.text.toUpperCase() : token.text.toLowerCase() };
   });
}

function withoutParentheses (tokens: Token[]): Token[] {
   if (!isSymbol(tokens[0], '(') || !isSymbol(tokens[tokens.length - 1], ')')) return tokens;
   let depth = 0;
   for (let i = 0; i < tokens.length; i++) {
      if (isSymbol(tokens[i], '(')) depth++;
      else if (isSymbol(tokens[i], ')') && --depth === 0)
         return i === tokens.length - 1 ? withoutParentheses(tokens.slice(1, -1)) : tokens;
   }
   return tokens;
}

/** Without the name in a CREATE written by the user: it can be the one of before a change of name, or have no quotes */
function withoutHeaderName (tokens: Token[], client: ClientCode): Token[] {
   if (client !== 'mssql' && client !== 'sqlite') return tokens;

   const start = tokens.findIndex(({ type }) => type !== 'comment');
   if (!isWord(tokens[start], 'create') && !isWord(tokens[start], 'alter')) return tokens;
   let i = start + 1;
   if (isWord(tokens[i], 'or') && isWord(tokens[i + 1], 'alter')) i += 2;

   const kind: Token[] = [];
   while (tokens[i]?.type === 'word' && !kind.some(({ text }) => /^(?:VIEW|TRIGGER|FUNCTION|PROCEDURE|INDEX|TABLE)$/.test(text))) {
      const text = tokens[i++].text.toUpperCase();
      kind.push({ ...tokens[i - 1], text: text === 'PROC' ? 'PROCEDURE' : text });
   }
   if (isWord(tokens[i], 'if')) i += 3; // IF NOT EXISTS
   while (isSymbol(tokens[i + 1], '.')) i += 2;
   return [...tokens.slice(0, start), { ...tokens[start], text: 'CREATE' }, ...kind, ...tokens.slice(i + 1)];
}

/** The width of an integer is only how the client shows it, and MySQL 8 doesn't have it anymore: INT(11) */
function withoutWidths (tokens: Token[], client: ClientCode): Token[] {
   if (!isMySQL(client)) return tokens;
   const skipped = new Set<number>();
   tokens.forEach((token, i) => {
      if (token.type !== 'word' || !/^(?:(?:tiny|small|medium|big)?int|integer)$/i.test(token.text)) return;
      if (!isSymbol(tokens[i + 1], '(') || !/^\d+$/.test(tokens[i + 2]?.text) || !isSymbol(tokens[i + 3], ')')) return;
      const isBoolean = /^tinyint$/i.test(token.text) && tokens[i + 2].text === '1';
      if (!isBoolean && !tokens.slice(i + 4, i + 6).some(next => isWord(next, 'zerofill'))) for (const n of [1, 2, 3]) skipped.add(i + n);
   });
   return skipped.size ? tokens.filter((_token, i) => !skipped.has(i)) : tokens;
}

/** Texts written by MySQL with their character set, that is the one of any connection */
const withoutCharsets = (tokens: Token[], client: ClientCode) => isMySQL(client)
   ? tokens.filter((token, i) => !(token.type === 'word' && tokens[i + 1]?.type === 'string' && /^_utf8(?:mb[34])?$/i.test(token.text)))
   : tokens;

const contextTokens = (sql: string, context: TextContext) => withoutWidths(withoutSchema(tokenize(sql, context.client), context), context.client);

/** Definition of a view, of a routine... */
export function canonicalText (sql: string, context: TextContext): string {
   const tokens = contextTokens(sql, context);
   // Views of MySQL and MariaDB are written again by the server, each in its way
   if (isMySQL(context.client) && tokens.slice(0, 2).some(token => isWord(token, 'select') || isWord(token, 'with')))
      return join(withoutRedundantParentheses(withoutCharsets(tokens, context.client)));
   return join(withoutHeaderName(tokens, context.client));
}

function expressionTokens (sql: string, context: TextContext): Token[] {
   const tokens = withoutCharsets(foldCase(contextTokens(sql, context), context.client), context.client);
   return withoutParentheses(isMySQL(context.client) ? withoutRedundantParentheses(tokens) : tokens);
}

/** Condition of a check or of an index, expression of a column */
export function canonicalExpression (sql: string, context: TextContext): string {
   return join(expressionTokens(sql, context));
}

export function canonicalType (type: string, context: TextContext): string {
   const text = isMySQL(context.client)
      ? type.trim().replace(/^integer\b/i, 'int').replace(/^geometrycollection$/i, 'geomcollection').replace(/^year\s*\(4\)/i, 'year')
      : type;
   return join(foldCase(contextTokens(text, context), context.client));
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const NUMERIC_TYPE = /\b(?:u?(?:tiny|small|medium|big|huge)?int(?:eger|\d+)?|dec(?:imal|float)?|numeric|number|float\d*|double|real|(?:small)?money|fixed)\b/i;

/** Ways to write the time the statement (or the transaction) started, where they are the same function */
const NOW: Partial<Record<ClientCode, RegExp>> = {
   mysql: /^(?:current_timestamp|now|localtimestamp|localtime)(?:\((\d*)\))?$/,
   maria: /^(?:current_timestamp|now|localtimestamp|localtime)(?:\((\d*)\))?$/,
   pg: /^(?:now\(\)|transaction_timestamp\(\)|current_timestamp)$/,
   duckdb: /^(?:(?:now|transaction_timestamp|get_current_timestamp|current_timestamp)\(\)|current_timestamp)$/
};

function canonicalNumber (text: string): string {
   if (/e/i.test(text)) return text.toLowerCase();
   const [integer, fraction = ''] = text.replace(/^[+-]/, '').split('.');
   const digits = `${integer.replace(/^0+/, '') || '0'}.${fraction.replace(/0+$/, '')}`.replace(/\.$/, '');
   return text.startsWith('-') && digits !== '0' ? `-${digits}` : digits;
}

/** The constant a default is made of, without the cast to the type of the column */
function literalOf (tokens: Token[]): Token | null {
   let value = tokens;
   if (isWord(value[0], 'cast') && isSymbol(value[1], '(') && isSymbol(value[value.length - 1], ')')) {
      const as = value.findIndex(token => isWord(token, 'as'));
      if (as > 0) value = value.slice(2, as);
   }
   const cast = value.findIndex((token, i) => isSymbol(token, ':') && isSymbol(value[i + 1], ':'));
   if (cast > 0 && value.slice(cast).every(token => isName(token) ? !isWord(token, 'collate') : token.type === 'symbol' && ':().,[]'.includes(token.text)))
      value = value.slice(0, cast);
   value = withoutParentheses(value);

   // Unicode text of SQL Server: without the N only the letters of the character set of the database are the same
   // eslint-disable-next-line no-control-regex
   if (value.length === 2 && isWord(value[0], 'n') && /^'[\x00-\x7f]*'$/.test(value[1].text)) return value[1];
   if (value.length === 1 && value[0].type === 'string') return value[0];
   const text = value.map(token => token.text).join('');
   return NUMBER.test(text) ? { type: 'word', text, start: value[0].start, end: value[value.length - 1].end } : null;
}

/** Default of a column, null without one */
export function canonicalDefault ({ type, default: value }: Pick<SnapshotColumn, 'type' | 'default'>, context: TextContext): string | null {
   if (value === undefined || value === null) return null;

   let tokens = expressionTokens(value, context);
   if (context.client === 'firebird' && isWord(tokens[0], 'default')) tokens = withoutParentheses(tokens.slice(1));

   const literal = literalOf(tokens);
   if (literal) {
      const content = literal.type === 'string' ? literal.text.slice(1, -1) : literal.text;
      return NUMERIC_TYPE.test(type) && NUMBER.test(content.trim()) ? canonicalNumber(content.trim()) : literal.text;
   }

   const text = tokens.map(token => token.text).join('');
   if (/^null(?:::[\w\s."()]+)?$/i.test(text)) return null;
   const now = NOW[context.client]?.exec(text);
   if (now) return Number(now[1]) ? `now(${now[1]})` : 'now()';
   return join(tokens);
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether the server chose the name of an index or of a constraint. `columns`: null for the expressions */
export function isGeneratedName (client: ClientCode, kind: 'index' | 'primary' | 'foreign' | 'check', table: string, columns: (string | null)[], name: string): boolean {
   if (!name) return true;
   switch (client) {
      case 'mysql':
      case 'maria':
         if (kind === 'primary') return true;
         if (kind === 'index') return !!columns[0] && new RegExp(`^${escaped(columns[0])}(?:_\\d+)?$`, 'i').test(name);
         return kind === 'foreign'
            ? new RegExp(`^(?:${escaped(table)}_ibfk_)?\\d+$`, 'i').test(name)
            : new RegExp(`^(?:${escaped(table)}_chk|CONSTRAINT)_\\d+$`, 'i').test(name);
      case 'pg': {
         const suffix = { primary: 'pkey', index: '(?:idx|key|excl)', foreign: 'fkey', check: 'check' }[kind];
         const parts = columns.map(column => column === null ? '\\w+' : escaped(column)).join('_');
         const middle = kind === 'primary' ? '' : kind === 'check' ? '(?:.*_)?' : `${parts}_`;
         if (new RegExp(`^${escaped(table)}_${middle}${suffix}\\d*$`).test(name)) return true;
         // Names of 63 bytes at most: the ones of table and columns are cut
         return new TextEncoder().encode(name).length >= 62 && name.startsWith(table.slice(0, 20)) && new RegExp(`_${suffix}\\d*$`).test(name);
      }
      case 'firebird': return kind === 'index' ? name.startsWith('RDB$') : /^INTEG_\d+$/.test(name);
      case 'sqlite': return name.startsWith('sqlite_autoindex_');
      case 'duckdb': return kind !== 'index'; // The ones of the user are ignored
      default: return false; // SQL Server tells it
   }
}
