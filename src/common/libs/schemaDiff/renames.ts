import { ClientCode } from 'common/interfaces/antares';
import { DiffRename, SchemaDiff, SchemaSnapshot, SnapshotColumn, SnapshotTable } from 'common/interfaces/schemaDiff';

import { isMySQL, plainName, Token, tokenize } from './tokens';
import { typeRisk } from './typeRisk';

/** Changes some names of a text. `to` is written as it is where the old name had no quotes and the new one doesn't need them */
export function renameNames (sql: string, client: ClientCode, names: Map<string, string>): string {
   if (!names.size) return sql;
   const isFirebird = client === 'firebird';
   const isAnyCase = ['mssql', 'sqlite', 'duckdb'].includes(client);
   const all = isAnyCase ? new Map([...names].map(([from, to]) => [from.toLowerCase(), to])) : names;
   const find = (token: Token) => {
      const name = plainName(token);
      return all.get(isAnyCase ? name.toLowerCase() : isFirebird && token.type === 'word' ? name.toUpperCase() : name);
   };
   let result = '';
   let last = 0;
   for (const token of tokenize(sql, client)) {
      const name = token.type === 'word' || token.type === 'identifier' ? find(token) : undefined;
      if (name === undefined) continue;
      const [open, close] = client === 'mssql' ? ['[', ']'] : isMySQL(client) ? ['`', '`'] : ['"', '"'];
      const isPlain = token.type === 'word' && (isFirebird ? /^[A-Z][A-Z\d_$]*$/ : /^[a-z_][a-z\d_]*$/).test(name);
      result += sql.slice(last, token.start) + (isPlain ? name : `${open}${name.replaceAll(close, close + close)}${close}`);
      last = token.end;
   }
   return result + sql.slice(last);
}

export interface RenamedSnapshot {
   /** The destination as it will be after the changes of name */
   snapshot: SchemaSnapshot;
   /** Names of before, by the new ones */
   tables: Map<string, string>;
   /** By the new name of the table */
   columns: Map<string, Map<string, string>>;
}

/** Firebird has no statement for it */
const canRenameTables = (client: ClientCode) => client !== 'firebird';

/** Gives the things of the destination the names they have in the source. The changes that can't be done anymore are left out */
export function applyRenames (target: SchemaSnapshot, source: SchemaSnapshot, renames: DiffRename[]): RenamedSnapshot {
   const result: RenamedSnapshot = { snapshot: target, tables: new Map(), columns: new Map() };
   if (!renames.length) return result;

   const find = <T extends { name: string }>(list: T[], name: string) => list.find(item => item.name === name);
   const newTables = new Map<string, string>(); // By the old ones
   for (const { from, to } of renames.filter(({ kind }) => kind === 'table' && canRenameTables(target.client))) {
      if (!find(target.tables, from) || find(source.tables, from) || find(target.tables, to) || !find(source.tables, to) || result.tables.has(to) || newTables.has(from)) continue;
      newTables.set(from, to);
      result.tables.set(to, from);
   }
   const tableName = (name: string) => newTables.get(name) ?? name;

   const isSameTable = (a: string, b: string) => a === b || (!target.caseSensitive.objects && a.toLowerCase() === b.toLowerCase());
   const newColumns = new Map<string, Map<string, string>>(); // By table and column of before
   for (const { table, from, to } of renames.filter(({ kind }) => kind === 'column')) {
      const before = target.tables.find(({ name }) => isSameTable(tableName(name), table));
      const after = find(source.tables, table);
      if (!before || !after || !find(before.columns, from) || find(after.columns, from) || find(before.columns, to) || !find(after.columns, to)) continue;
      const names = newColumns.get(before.name) ?? new Map<string, string>();
      if (names.has(from) || [...names.values()].includes(to)) continue;
      newColumns.set(before.name, names.set(from, to));
      const name = tableName(before.name);
      result.columns.set(name, (result.columns.get(name) ?? new Map<string, string>()).set(to, from));
   }
   if (!newTables.size && !newColumns.size) return result;

   const column = (table: string, name: string) => newColumns.get(table)?.get(name) ?? name;
   const rename = (table: SnapshotTable): SnapshotTable => {
      const names = newColumns.get(table.name) ?? new Map<string, string>();
      const text = (sql: string) => renameNames(sql, target.client, names);
      return {
         ...table,
         name: tableName(table.name),
         columns: table.columns.map((item): SnapshotColumn => ({
            ...item,
            name: column(table.name, item.name),
            ...(item.generated ? { generated: { ...item.generated, expression: text(item.generated.expression) } } : {})
         })),
         indexes: table.indexes.map(index => ({
            ...index,
            parts: index.parts.map(part => part.column === undefined ? { ...part, expression: text(part.expression ?? '') } : { ...part, column: column(table.name, part.column) }),
            ...(index.include ? { include: index.include.map(name => column(table.name, name)) } : {}),
            ...(index.where ? { where: text(index.where) } : {})
         })),
         foreigns: table.foreigns.map(foreign => {
            const isOwn = !foreign.refSchema || foreign.refSchema === target.name;
            return {
               ...foreign,
               columns: foreign.columns.map(name => column(table.name, name)),
               refTable: isOwn ? tableName(foreign.refTable) : foreign.refTable,
               refColumns: isOwn ? foreign.refColumns.map(name => column(foreign.refTable, name)) : foreign.refColumns
            };
         }),
         checks: table.checks.map(check => ({ ...check, clause: text(check.clause) }))
      };
   };
   result.snapshot = {
      ...target,
      tables: target.tables.map(rename),
      objects: target.objects.map(object => {
         if (!object.table || !newTables.has(object.table)) return object;
         // PostgreSQL writes the name of the table in the definition by itself, elsewhere it's the text of the user
         const definition = target.client === 'pg' ? renameNames(object.definition, 'pg', new Map([[object.table, tableName(object.table)]])) : object.definition;
         return { ...object, table: tableName(object.table), definition };
      })
   };
   return result;
}

export interface RenameProposal extends Pick<DiffRename, 'kind' | 'table' | 'to'> {
   /** What it could have been in the destination, the most likely first */
   from: string[];
}

/** Things to create that could be others of the destination with a new name. It's the user who says it: a wrong guess moves or loses data */
export function proposeRenames ({ target: { client }, objects }: Pick<SchemaDiff, 'target' | 'objects'>): RenameProposal[] {
   const proposals: RenameProposal[] = [];
   const isAlike = (from: SnapshotColumn, to: SnapshotColumn) => !from.generated && !to.generated && typeRisk(client, from.type, to.type)?.risk !== 'losesData';
   const isSameType = (a: SnapshotColumn, b: SnapshotColumn) => a.type.toLowerCase() === b.type.toLowerCase();

   const tables = objects.filter(({ type }) => type === 'table');
   for (const { name, status, changes } of tables) {
      if (status !== 'change') continue;
      const columns = (kind: 'source' | 'target', change: 'create' | 'drop') => changes.filter(item => item.kind === 'column' && item.status === change).map(item => item[kind] as SnapshotColumn);
      const dropped = columns('target', 'drop');
      for (const column of columns('source', 'create')) {
         const from = dropped.filter(other => isAlike(other, column)).sort((a, b) => Number(isSameType(b, column)) - Number(isSameType(a, column)));
         if (from.length) proposals.push({ kind: 'column', table: name, to: column.name, from: from.map(other => other.name) });
      }
   }

   if (!canRenameTables(client)) return proposals;
   const dropped = tables.filter(({ status }) => status === 'drop').map(({ target }) => target as SnapshotTable);
   for (const { name, source } of tables.filter(({ status }) => status === 'create')) {
      const { columns } = source as SnapshotTable;
      /** How much of the two tables is the same, at least half to propose it */
      const likeness = (other: SnapshotTable) => {
         const same = columns.filter(column => other.columns.some(found => found.name.toLowerCase() === column.name.toLowerCase() && isAlike(found, column))).length;
         return same / Math.max(columns.length, other.columns.length);
      };
      const from = dropped.map(other => ({ name: other.name, likeness: likeness(other) })).filter(other => other.likeness >= 0.5).sort((a, b) => b.likeness - a.likeness);
      if (from.length) proposals.push({ kind: 'table', to: name, from: from.map(other => other.name) });
   }
   return proposals;
}
