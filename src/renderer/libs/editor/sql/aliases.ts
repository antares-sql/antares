import { isSqlKeyword, SqlToken, tokenizeSql } from './tokens';

/** A table named in a query: its schema only when written (`schema.table`) */
export interface AliasedTable {
   schema?: string;
   table: string;
}

/**
 * A subquery or a CTE: the names of its select list, plus the tables whose columns its `*` (or `t.*`) brings in
 */
export interface DerivedTable {
   columns: string[];
   expand: (AliasedTable | DerivedTable)[];
}

export type AliasTarget = AliasedTable | DerivedTable;

/** Words that can follow a table instead of an alias */
const NOT_ALIASES = new Set([
   'where', 'join', 'left', 'right', 'inner', 'outer', 'full', 'cross', 'natural', 'straight_join', 'on', 'using',
   'group', 'order', 'having', 'limit', 'offset', 'fetch', 'window', 'union', 'except', 'intersect', 'minus',
   'set', 'values', 'returning', 'for', 'lateral', 'with', 'as', 'tablesample', 'partition', 'select', 'from',
   'into', 'when', 'then', 'else', 'end', 'default', 'output', 'option', 'pivot', 'unpivot', 'apply', 'and', 'or'
]);

/** Keywords followed by a table reference */
const TABLE_INTRODUCERS = new Set(['from', 'join', 'update']);
const AS = new Set(['as']);
const SELECT = new Set(['select']);
const FROM = new Set(['from']);

const isPunct = (token: SqlToken | undefined, value: string) => !!token && !token.isName && token.value === value;

/** Index of the `)` closing the `(` at `open` (the last token if it is not closed yet) */
const closingParen = (tokens: SqlToken[], open: number) => {
   let depth = 0;
   for (let i = open; i < tokens.length; i++) {
      if (isPunct(tokens[i], '(')) depth++;
      else if (isPunct(tokens[i], ')') && --depth === 0) return i;
   }
   return tokens.length - 1;
};

/** Splits at the commas outside parentheses */
const splitAtCommas = (tokens: SqlToken[]): SqlToken[][] => {
   const parts: SqlToken[][] = [[]];
   let depth = 0;
   for (const token of tokens) {
      if (isPunct(token, '(')) depth++;
      else if (isPunct(token, ')')) depth--;
      if (!depth && isPunct(token, ',')) parts.push([]);
      else parts[parts.length - 1].push(token);
   }
   return parts;
};

/** The statement around the cursor: between the semicolons before and after it */
const statementAt = (sql: string, pos: number) => {
   const start = sql.lastIndexOf(';', pos - 1) + 1;
   const end = sql.indexOf(';', pos);
   return sql.slice(start, end === -1 ? sql.length : end);
};

interface TableRef {
   /** How the query refers to it: its alias, or its name */
   name: string;
   isAlias: boolean;
   target: AliasTarget;
}

/** CTEs of a statement: `WITH [RECURSIVE] name [(columns)] AS (query), ...` */
const commonTables = (tokens: SqlToken[]): Map<string, DerivedTable> => {
   const ctes = new Map<string, DerivedTable>();

   for (let i = 0; i < tokens.length; i++) {
      if (!isSqlKeyword(tokens[i], new Set(['with']))) continue;
      let j = i + 1;
      if (isSqlKeyword(tokens[j], new Set(['recursive']))) j++;

      while (tokens[j]?.isName) {
         const name = tokens[j].value.toLowerCase();
         j++;
         let columns: string[] | null = null;
         if (isPunct(tokens[j], '(')) {
            const close = closingParen(tokens, j);
            columns = splitAtCommas(tokens.slice(j + 1, close)).map(part => part[0]?.value).filter(Boolean);
            j = close + 1;
         }
         if (!isSqlKeyword(tokens[j], AS)) break;
         j++;
         // PostgreSQL: AS [NOT] MATERIALIZED (...)
         while (isSqlKeyword(tokens[j], new Set(['not', 'materialized']))) j++;
         if (!isPunct(tokens[j], '(')) break;

         const close = closingParen(tokens, j);
         ctes.set(name, columns
            ? { columns, expand: [] }
            : derivedTable(tokens.slice(j + 1, close), ctes));
         j = close + 1;
         if (!isPunct(tokens[j], ',')) break;
         j++;
      }
   }

   return ctes;
};

/**
 * Tables named after FROM, JOIN and UPDATE (`FROM film f`, `JOIN (SELECT ...) s`, `FROM city c, country co`):
 * of the whole statement, or only outside parentheses
 */
const tableRefs = (tokens: SqlToken[], ctes: Map<string, DerivedTable>, topLevelOnly: boolean): TableRef[] => {
   const refs: TableRef[] = [];
   let depth = 0;

   for (let i = 0; i < tokens.length; i++) {
      if (isPunct(tokens[i], '(')) depth++;
      else if (isPunct(tokens[i], ')')) depth--;
      if ((topLevelOnly && depth) || !isSqlKeyword(tokens[i], TABLE_INTRODUCERS)) continue;
      const isFrom = tokens[i].value.toLowerCase() === 'from';

      let j = i + 1;
      do {
         let target: AliasTarget;
         let name: string;
         let isAlias = false;

         if (isPunct(tokens[j], '(')) {
            // A subquery (its own tables are found by the outer loop, unless only the top level is read)
            const close = closingParen(tokens, j);
            const inner = tokens.slice(j + 1, close);
            if (!isSqlKeyword(inner[0], new Set(['select', 'with']))) break;
            target = derivedTable(inner, ctes);
            j = close + 1;
         }
         else {
            const first = tokens[j];
            if (!first?.isName || isSqlKeyword(first, NOT_ALIASES)) break;
            let reference: AliasedTable = { table: first.value };
            j++;
            if (isPunct(tokens[j], '.') && tokens[j + 1]?.isName) {
               reference = { schema: first.value, table: tokens[j + 1].value };
               j += 2;
            }
            // A CTE hides a table with the same name
            target = (!reference.schema && ctes.get(reference.table.toLowerCase())) || reference;
            name = reference.table;
         }

         if (isSqlKeyword(tokens[j], AS)) j++;
         const alias = tokens[j];
         if (alias?.isName && !isSqlKeyword(alias, NOT_ALIASES)) {
            name = alias.value;
            isAlias = true;
            j++;
         }
         if (name) refs.push({ name, isAlias, target });

         // Only FROM lists tables with commas (in UPDATE a comma belongs to SET)
         if (!(isFrom && isPunct(tokens[j], ','))) break;
         j++;
      } while (j < tokens.length);
   }

   return refs;
};

/** The name a select list item gets: `col`, `t.col`, `expr AS name`, `expr name`; null for unnamed expressions */
const itemName = (item: SqlToken[]): string | null => {
   const last = item[item.length - 1];
   if (!last?.isName) return null;
   if (item.length === 1) return last.value;
   const before = item[item.length - 2];
   if (isPunct(before, '.') || isSqlKeyword(before, AS)) return last.value;
   // `count(*) total`, `CASE ... END total`: a name right after a name or a closing parenthesis
   if (before.isName || isPunct(before, ')')) return last.value;
   return null;
};

/** Columns of a subquery or of the body of a CTE */
const derivedTable = (tokens: SqlToken[], outerCtes: Map<string, DerivedTable>): DerivedTable => {
   const ctes = new Map([...outerCtes, ...commonTables(tokens)]);

   // The select list: from the first SELECT outside parentheses to the FROM at the same level
   let depth = 0;
   let start = -1;
   let end = tokens.length;
   for (let i = 0; i < tokens.length; i++) {
      if (isPunct(tokens[i], '(')) depth++;
      else if (isPunct(tokens[i], ')')) depth--;
      else if (!depth && start === -1 && isSqlKeyword(tokens[i], SELECT)) start = i + 1;
      else if (!depth && start !== -1 && isSqlKeyword(tokens[i], FROM)) {
         end = i;
         break;
      }
   }
   if (start === -1) return { columns: [], expand: [] };

   let list = tokens.slice(start, end);
   while (isSqlKeyword(list[0], new Set(['distinct', 'all']))) list = list.slice(1);
   if (isSqlKeyword(list[0], new Set(['top']))) // SQL Server: TOP n, TOP (n)
      list = list.slice(isPunct(list[1], '(') ? closingParen(list, 1) + 1 : 2);

   const refs = tableRefs(tokens.slice(end), ctes, true);
   const columns: string[] = [];
   const expand: AliasTarget[] = [];

   for (const item of splitAtCommas(list)) {
      if (isPunct(item[item.length - 1], '*')) {
         const qualifier = item.length >= 3 && isPunct(item[item.length - 2], '.') ? item[item.length - 3].value.toLowerCase() : null;
         for (const ref of refs)
            if (!qualifier || ref.name.toLowerCase() === qualifier) expand.push(ref.target);
      }
      else {
         const name = itemName(item);
         if (name) columns.push(name);
      }
   }

   return { columns, expand };
};

/**
 * What an alias stands for in the statement at the cursor: a table, or the columns of a subquery or a CTE;
 * null if it is not an alias there
 */
export const resolveTableAlias = (sql: string, pos: number, alias: string): AliasTarget | null => {
   const tokens = tokenizeSql(statementAt(sql, pos));
   const ctes = commonTables(tokens);
   const key = alias.toLowerCase();

   const aliased = tableRefs(tokens, ctes, false).find(ref => ref.isAlias && ref.name.toLowerCase() === key);
   if (aliased) return aliased.target;
   return ctes.get(key) ?? null;
};
