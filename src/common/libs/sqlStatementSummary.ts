import { ClientCode } from 'common/interfaces/antares';

import { querySplitter, scanSql } from './sqlScanner';

/*
 * What a script does, statement by statement, for the confirmation shown before running SQL written by an AI agent.
 * Built on the editor's scanner (comments, strings and quoted identifiers are never mistaken for keywords).
 * It only drives the UI: the database stays the last line of defence.
 */

export type StatementKind = 'select' | 'insert' | 'update' | 'delete' | 'merge' | 'create' | 'alter' | 'drop' | 'truncate' | 'grant' | 'other';

export interface StatementInfo {
   sql: string;
   kind: StatementKind;
   /** Can't be undone by a simple fix: drop of database/schema/table/view, truncate, update/delete without WHERE, ALTER TABLE ... DROP */
   destructive: boolean;
   /** UPDATE/DELETE without a top-level WHERE */
   noWhere: boolean;
   /** Object the statement works on (unquoted, schema-qualified as written) */
   object: string | null;
   objectType: string | null;
}

const VERBS: Record<string, StatementKind> = {
   SELECT: 'select',
   VALUES: 'select',
   SHOW: 'select',
   EXPLAIN: 'select',
   DESCRIBE: 'select',
   INSERT: 'insert',
   REPLACE: 'insert',
   UPDATE: 'update',
   DELETE: 'delete',
   MERGE: 'merge',
   CREATE: 'create',
   ALTER: 'alter',
   DROP: 'drop',
   TRUNCATE: 'truncate',
   GRANT: 'grant',
   REVOKE: 'grant'
};

const DESTRUCTIVE_DROPS = ['TABLE', 'VIEW', 'DATABASE', 'SCHEMA', 'MATERIALIZED VIEW'];

const IDENT = '(?:"[^"]*"|`[^`]*`|\\[[^\\]]*\\]|[\\w$]+)';
const NAME = new RegExp(`^\\s*(${IDENT}(?:\\s*\\.\\s*${IDENT})*)`);

const unquote = (part: string) => part.trim().replace(/^["`[](.*)["`\]]$/s, '$1');

/** Object name starting at `index` of `text` (identifiers still quoted there) */
function nameAt (text: string, index: number): string | null {
   const match = NAME.exec(text.slice(index));
   if (!match) return null;
   const parts = match[1].match(new RegExp(IDENT, 'g')) ?? [];
   return parts.map(unquote).join('.') || null;
}

/**
 * Two views of a statement with the same offsets: `withNames` blanks strings and comments,
 * `code` also turns quoted identifiers into `x`s (no keyword or parenthesis can hide in them)
 */
function mask (sql: string, client: ClientCode) {
   let withNames = '';
   let code = '';
   for (const segment of scanSql(sql, client)) {
      const text = sql.slice(segment.start, segment.end);
      if (segment.type === 'code' || segment.type === 'hint') {
         withNames += text;
         code += text;
      }
      else if (segment.type === 'identifier') {
         withNames += text;
         code += 'x'.repeat(text.length);
      }
      else {
         const blank = text.replace(/[^\n]/g, ' ');
         withNames += blank;
         code += blank;
      }
   }
   return { withNames, code };
}

interface Word { word: string; index: number; depth: number }

/** Words of the masked code with their parenthesis depth */
function words (code: string): Word[] {
   const out: Word[] = [];
   let depth = 0;
   const re = /[A-Za-z_][\w$]*|\(|\)/g;
   let m: RegExpExecArray;
   while ((m = re.exec(code))) {
      if (m[0] === '(') depth++;
      else if (m[0] === ')') depth = Math.max(0, depth - 1);
      else out.push({ word: m[0].toUpperCase(), index: m.index, depth });
   }
   return out;
}

/** Index in `list` after skipping the given optional words in order */
function skip (list: Word[], from: number, ...optional: string[][]): number {
   let i = from;
   for (const seq of optional)
      if (seq.every((w, k) => list[i + k]?.word === w)) i += seq.length;

   return i;
}

const EXPLAIN_OPTIONS = ['ANALYZE', 'VERBOSE', 'FORMAT', 'JSON', 'TREE', 'TRADITIONAL', 'TEXT', 'QUERY', 'PLAN', 'EXTENDED', 'PARTITIONS'];
const EXPLAINED_VERBS = ['SELECT', 'INSERT', 'REPLACE', 'UPDATE', 'DELETE', 'MERGE', 'WITH', 'CREATE', 'VALUES', 'TABLE', 'EXECUTE'];

/**
 * Where the statement run by `EXPLAIN ANALYZE ...`, `EXPLAIN (ANALYZE) ...` or MariaDB's `ANALYZE ...` starts:
 * those run it for real (`EXPLAIN ANALYZE DELETE` deletes the rows). -1 for a plain EXPLAIN, which runs nothing
 */
function analyzedStatementAt (list: Word[]): number {
   const first = list[0]?.word;
   if (!['EXPLAIN', 'DESCRIBE', 'DESC', 'ANALYZE'].includes(first)) return -1;

   let analyze = first === 'ANALYZE';
   for (let i = 1; i < list.length; i++) {
      const w = list[i];
      if (w.depth > 0) {
         // PostgreSQL and DuckDB options in parentheses: ANALYZE, ANALYZE true, but not ANALYZE false
         if (w.word === 'ANALYZE' && !['FALSE', 'OFF'].includes(list[i + 1]?.depth > 0 ? list[i + 1].word : ''))
            analyze = true;
      }
      else if (w.word === 'ANALYZE') analyze = true;
      else if (EXPLAINED_VERBS.includes(w.word)) return analyze ? w.index : -1;
      else if (!EXPLAIN_OPTIONS.includes(w.word)) return -1;
   }
   return -1;
}

function classify (sql: string, client: ClientCode): StatementInfo[] {
   const { withNames, code } = mask(sql, client);
   const list = words(code);
   if (!list.length) return [];

   const analyzed = analyzedStatementAt(list);
   if (analyzed > 0)
      return classify(sql.slice(analyzed), client).map(info => ({ ...info, sql }));

   const top = list.filter(w => w.depth === 0);
   let verbAt = 0;
   if (top[0]?.word === 'WITH') {
      const main = top.findIndex(w => ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE'].includes(w.word) && w !== top[0]);
      verbAt = main >= 0 ? main : 0;
   }

   const verb = top[verbAt]?.word ?? '';
   const kind: StatementKind = VERBS[verb] ?? 'other';
   const after = top.slice(verbAt + 1);
   const info: StatementInfo = { sql, kind, destructive: false, noWhere: false, object: null, objectType: null };
   const objectAfter = (i: number) => after[i] ? nameAt(withNames, after[i].index) : null;

   switch (kind) {
      case 'update':
      case 'delete': {
         info.noWhere = !after.some(w => w.word === 'WHERE');
         info.destructive = info.noWhere;
         const i = kind === 'update' ? skip(after, 0, ['ONLY']) : skip(after, 0, ['FROM'], ['ONLY']);
         info.object = objectAfter(i);
         info.objectType = 'table';
         break;
      }
      case 'truncate': {
         info.destructive = true;
         info.object = objectAfter(skip(after, 0, ['TABLE'], ['ONLY']));
         info.objectType = 'table';
         break;
      }
      case 'drop': {
         const type = after[0]?.word === 'MATERIALIZED' ? 'MATERIALIZED VIEW' : after[0]?.word ?? '';
         const typeLength = type.split(' ').length;
         info.objectType = type.toLowerCase() || null;
         info.object = objectAfter(skip(after, typeLength, ['IF', 'EXISTS']));
         info.destructive = DESTRUCTIVE_DROPS.includes(type);
         break;
      }
      case 'alter': {
         if (after[0]?.word === 'TABLE') {
            info.objectType = 'table';
            info.object = objectAfter(skip(after, 1, ['IF', 'EXISTS'], ['ONLY']));
            info.destructive = after.slice(1).some(w => w.word === 'DROP');
         }
         break;
      }
   }

   const infos = [info];

   // Engines without terminators in a batch (SQL Server): drops and truncates further on in the same text
   for (let i = verbAt + 1; i < top.length; i++) {
      const w = top[i];
      if (w.word === 'DROP' && ['TABLE', 'VIEW', 'DATABASE', 'SCHEMA'].includes(top[i + 1]?.word) && kind !== 'alter') {
         const nameIndex = skip(top, i + 2, ['IF', 'EXISTS']);
         infos.push({ sql, kind: 'drop', destructive: true, noWhere: false, object: top[nameIndex] ? nameAt(withNames, top[nameIndex].index) : null, objectType: top[i + 1].word.toLowerCase() });
      }
      else if (w.word === 'TRUNCATE' && kind !== 'truncate') {
         const nameIndex = skip(top, i + 1, ['TABLE']);
         infos.push({ sql, kind: 'truncate', destructive: true, noWhere: false, object: top[nameIndex] ? nameAt(withNames, top[nameIndex].index) : null, objectType: 'table' });
      }
   }

   return infos;
}

export function summarizeStatements (sql: string, client: ClientCode): StatementInfo[] {
   return querySplitter(sql, client).flatMap(statement => classify(statement, client));
}

/**
 * The text writes rows, also in a WITH clause (`WITH d AS (DELETE ... RETURNING *) SELECT * FROM d`):
 * the query of a result that does it can't run again
 */
export function changesData (sql: string, client: ClientCode): boolean {
   const { code } = mask(sql, client);
   // Also after `EXPLAIN ANALYZE [VERBOSE] [FORMAT=...]` or MariaDB's `ANALYZE [FORMAT=...]`, which run the statement
   return /(?:^|[();]|\bANALYZE(?:\s+VERBOSE)?(?:\s+FORMAT\s*=\s*\w+)?)\s*(?:(?:INSERT|REPLACE|MERGE)\s+(?:OR\s+\w+\s+)?INTO\b|DELETE\s+FROM\b|UPDATE\s+\w)/i.test(code);
}

const READING_VERBS = ['SELECT', 'WITH', 'VALUES', 'TABLE', 'FROM', 'SHOW', 'DESCRIBE', 'DESC', 'USE'];
const CHANGING_WORDS = /\b(?:INSERT|UPDATE|DELETE|MERGE|TRUNCATE|CREATE|ALTER|DROP|INTO|EXEC|EXECUTE|CALL|SET|GRANT|REVOKE)\b/i;

/**
 * Every statement of the text only reads: the app can run it again by itself, to show the rows as they are now.
 * When in doubt it is false. The words are looked for everywhere: a batch of SQL Server has no terminators
 */
export function onlyReads (sql: string, client: ClientCode): boolean {
   const statements = querySplitter(sql, client).map(statement => mask(statement, client).code).filter(code => words(code).length);
   return !!statements.length && statements.every(code => READING_VERBS.includes(words(code)[0].word) && !CHANGING_WORDS.test(code));
}

/** Counts for the summary line, e.g. { DROP: 1, 'UPDATE without WHERE': 2 } */
export function summaryCounts (infos: StatementInfo[]): Record<string, number> {
   const counts: Record<string, number> = {};
   for (const info of infos) {
      const label = info.noWhere ? `${info.kind.toUpperCase()} without WHERE` : info.kind.toUpperCase();
      counts[label] = (counts[label] ?? 0) + 1;
   }
   return counts;
}
