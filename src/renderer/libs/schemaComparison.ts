import { Change, diff } from '@codemirror/merge';
import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import {
   DiffChange, DiffItem, DiffObject, DiffOptions, DiffStatus, SchemaDiff, SnapshotCheck, SnapshotColumn, SnapshotForeign, SnapshotIndex, SnapshotNotice, SnapshotTable
} from 'common/interfaces/schemaDiff';
import { clientNames } from 'common/libs/clientNames';
import { areComparable } from 'common/libs/schemaDiff/compareSchemas';

import { functionTermKey } from '@/libs/functionTerm';

/** A schema of a connection, empty until it's chosen */
export interface ComparedSchema {
   uid: string;
   schema: string;
}

export interface SchemaComparison {
   source: ComparedSchema;
   /** The one to make equal to the source */
   target: ComparedSchema;
}

/** Kept in the tab */
export interface SavedComparison extends SchemaComparison {
   options: DiffOptions;
}

export type ComparisonSide = keyof SchemaComparison;

export interface ComparableConnection {
   value: string;
   label: string;
   client: string;
   icon: string;
   /** Why it can't be chosen */
   obstacle?: 'otherEngine' | 'isSource';
}

type Connection = Pick<ConnectionParams, 'uid' | 'client'>;

/** The saved connections by name. With `source` the ones that can be compared with it: the others are last, with the reason */
export function comparableConnections (connections: Connection[], nameOf: (uid: string) => string, source?: Connection): ComparableConnection[] {
   const obstacleOf = ({ uid, client }: Connection) => {
      if (!source) return undefined;
      if (!areComparable(source.client, client)) return 'otherEngine';
      return uid === source.uid && !customizations[client].schemas ? 'isSource' : undefined; // It has only one
   };
   return connections
      .filter(({ client }) => customizations[client]?.schemaCompare)
      .map(connection => {
         const obstacle = obstacleOf(connection);
         return {
            value: connection.uid,
            label: nameOf(connection.uid) || connection.uid,
            client: clientNames.get(connection.client) ?? connection.client,
            icon: customizations[connection.client].connectionIcon,
            ...(obstacle ? { obstacle } : {})
         } as ComparableConnection;
      })
      .sort((a, b) => Number(!!a.obstacle) - Number(!!b.obstacle) || a.label.localeCompare(b.label));
}

const isSame = (a: ComparedSchema, b: ComparedSchema) => a.uid === b.uid && a.schema === b.schema;

/** Schema proposed in the connection just chosen for a side: the one with the name of the other side, or the only one there is */
export function proposedComparedSchema (schemas: string[], uid: string, other: ComparedSchema): string {
   const free = schemas.filter(schema => !isSame({ uid, schema }, other));
   return free.includes(other.schema) ? other.schema : free.length === 1 ? free[0] : '';
}

/** The choices after a change of one side: what can't be compared with it anymore is to be chosen again */
export function changeSide (comparison: SchemaComparison, side: ComparisonSide, value: ComparedSchema, clientOf: (uid: string) => Connection['client'] | undefined): SchemaComparison {
   const otherSide = side === 'source' ? 'target' : 'source';
   let other = comparison[otherSide];
   const clients = [clientOf(value.uid), clientOf(other.uid)];
   if (clients[0] && clients[1] && !areComparable(clients[0], clients[1])) other = { uid: '', schema: '' };
   else if (value.schema && isSame(value, other)) other = { ...other, schema: '' };
   return { [side]: value, [otherSide]: other } as unknown as SchemaComparison;
}

// List

export const DIFF_STATUSES: DiffStatus[] = ['create', 'change', 'drop', 'equal'];

export const STATUS_ICONS: Record<DiffStatus, string> = { create: 'circle-plus', change: 'pencil', drop: 'circle-minus', equal: 'equal' };

/** Identifies an object also in another comparison of the same schemas */
export const objectKey = ({ type, name, signature = '', table = '' }: DiffObject) => [type, name, signature, table].join('\0');

export const objectLabel = ({ name, signature, table }: Pick<DiffObject, 'name' | 'signature' | 'table'>) => {
   if (table) return `${name} (${table})`;
   return signature === undefined ? name : `${name}(${signature.replace(/^\(|\)$/g, '')})`;
};

const TYPE_KEYS: Record<DiffObject['type'], string> = {
   table: 'database.table',
   type: 'database.userType',
   domain: 'database.comparison.domain',
   sequence: 'database.sequence',
   exception: 'database.comparison.exception',
   function: 'database.function',
   procedure: 'database.storedRoutine',
   aggregate: 'database.comparison.aggregate',
   view: 'database.view',
   materializedView: 'database.materializedView',
   trigger: 'database.trigger',
   scheduler: 'database.scheduler',
   synonym: 'database.comparison.synonym'
};

/** i18n key of a type of object, singular and plural */
export const objectTypeKey = (type: DiffObject['type'], customizations?: Pick<Customizations, 'functionTerm'>) => functionTermKey(TYPE_KEYS[type], customizations);

export function countStatuses (objects: DiffObject[]): Record<DiffStatus, number> {
   const counts: Record<DiffStatus, number> = { create: 0, change: 0, drop: 0, equal: 0 };
   for (const { status } of objects) counts[status]++;
   return counts;
}

export type ComparisonRow = { key: string } & ({ kind: 'summary' } | { kind: 'group'; type: DiffObject['type']; count: number } | { kind: 'object'; object: DiffObject });

export const SUMMARY_KEY = 'summary';

/** The rows of the list: the summary, then the objects by name under their type */
export function comparisonRows (objects: DiffObject[], { statuses, search }: { statuses: DiffStatus[]; search: string }): ComparisonRow[] {
   const term = search.trim().toLowerCase();
   const groups = new Map<DiffObject['type'], DiffObject[]>();
   for (const object of objects) {
      if (!statuses.includes(object.status) || ![object.name, object.table ?? ''].some(name => name.toLowerCase().includes(term))) continue;
      groups.set(object.type, [...groups.get(object.type) ?? [], object]);
   }
   return [
      { key: SUMMARY_KEY, kind: 'summary' },
      ...[...groups].flatMap(([type, found]): ComparisonRow[] => [
         { key: `group\0${type}`, kind: 'group', type, count: found.length },
         ...found.sort((a, b) => a.name.localeCompare(b.name)).map(object => ({ key: objectKey(object), kind: 'object' as const, object }))
      ])
   ];
}

/** The row an arrow, Home or End goes to: never the title of a group */
export function nextRow (rows: ComparisonRow[], selected: string, key: string): ComparisonRow | undefined {
   const choices = rows.filter(({ kind }) => kind !== 'group');
   const index = choices.findIndex(row => row.key === selected);
   switch (key) {
      case 'ArrowDown': return choices[Math.min(index + 1, choices.length - 1)];
      case 'ArrowUp': return choices[Math.max(index - 1, 0)];
      case 'Home': return choices[0];
      case 'End': return choices[choices.length - 1];
      default: return undefined;
   }
}

// Detail

type ItemKind = Exclude<DiffChange['kind'], 'table'>;

const words = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' ');

/** What an index, a column... is, in one line */
export function itemText (kind: ItemKind, item: DiffItem): string {
   switch (kind) {
      case 'column': {
         const { type, nullable, default: value, autoIncrement, generated, onUpdate, extra } = item as SnapshotColumn;
         return words(
            type,
            generated && `AS (${generated.expression}) ${generated.stored ? 'STORED' : 'VIRTUAL'}`,
            !nullable && 'NOT NULL',
            !autoIncrement && value !== undefined && `DEFAULT ${value}`,
            autoIncrement,
            onUpdate && `ON UPDATE ${onUpdate}`,
            extra
         );
      }
      case 'index': {
         const { type, method, parts, include, where, extra } = item as SnapshotIndex;
         const columns = parts.map(({ column, expression, prefix, modifiers }) => words(`${column ?? `(${expression})`}${prefix ? `(${prefix})` : ''}`, modifiers));
         return words(
            type === 'PRIMARY' ? 'PRIMARY KEY' : type,
            method,
            `(${columns.join(', ')})`,
            include?.length > 0 && `INCLUDE (${include.join(', ')})`,
            where && `WHERE ${where}`,
            extra
         );
      }
      case 'foreign': {
         const { columns, refSchema, refTable, refColumns, onUpdate, onDelete, extra } = item as SnapshotForeign;
         return words(`(${columns.join(', ')}) → ${refSchema ? `${refSchema}.` : ''}${refTable} (${refColumns.join(', ')})`, `ON UPDATE ${onUpdate} ON DELETE ${onDelete}`, extra);
      }
      case 'check': {
         const { clause, extra } = item as SnapshotCheck;
         return words(clause, extra);
      }
   }
}

export interface DetailSection {
   kind: DiffChange['kind'];
   changes: DiffChange[];
}

const KINDS: DiffChange['kind'][] = ['table', 'column', 'index', 'foreign', 'check'];

/** The changes of a table by kind. Of a table that is only on one side, everything it has */
export function tableSections ({ status, source, target, changes }: DiffObject): DetailSection[] {
   const table = (source ?? target) as SnapshotTable;
   const all = (kind: ItemKind, items: DiffItem[]) => items.map((item): DiffChange => ({
      kind, name: item.name, status: status as DiffChange['status'], ...(source ? { source: item } : { target: item }), properties: [], risk: 'safe', reasons: []
   }));
   const shown = status === 'create' || status === 'drop'
      ? [...all('column', table.columns), ...all('index', table.indexes), ...all('foreign', table.foreigns), ...all('check', table.checks)]
      : changes;
   return KINDS.map(kind => ({ kind, changes: shown.filter(change => change.kind === kind) })).filter(section => section.changes.length);
}

export interface ComparedNotice extends SnapshotNotice {
   /** Nothing if it's the same on both sides */
   side?: ComparisonSide;
}

/** What is in the schemas but is not compared */
export function comparedNotices ({ source, target }: Pick<SchemaDiff, 'source' | 'target'>): ComparedNotice[] {
   const isIn = (notices: SnapshotNotice[], { code, names }: SnapshotNotice) => notices.some(other => other.code === code && other.names.join('\0') === names.join('\0'));
   return [
      ...source.notices.map(notice => isIn(target.notices, notice) ? notice : { ...notice, side: 'source' as const }),
      ...target.notices.filter(notice => !isIn(source.notices, notice)).map(notice => ({ ...notice, side: 'target' as const }))
   ];
}

/** A character that no definition has */
const MASK = '\uE000';

/** The text with a single character for each `name.`, and where each of its characters was */
function maskName (text: string, name: string): { masked: string; positions: number[] } {
   const positions: number[] = [];
   let masked = '';
   let last = 0;
   const copy = (end: number) => {
      for (; last < end; last++) {
         positions.push(last);
         masked += text[last];
      }
   };
   if (name) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      for (const match of text.matchAll(new RegExp(`(?:"${escaped}"|\`${escaped}\`|\\[${escaped}\\]|(?<![\\w$"\`[.])${escaped})(?=\\s*\\.)`, 'g'))) {
         copy(match.index);
         positions.push(match.index);
         masked += MASK;
         last = match.index + match[0].length;
      }
   }
   copy(text.length);
   positions.push(text.length);
   return { masked, positions };
}

/** What changes between two definitions, but the names of their own schemas: the comparison doesn't look at them either */
export function diffWithoutNames (a: string, b: string, names: [string, string]): Change[] {
   const [source, target] = [maskName(a, names[0]), maskName(b, names[1])];
   return diff(source.masked, target.masked, { timeout: 500 }).map(({ fromA, toA, fromB, toB }) =>
      new Change(source.positions[fromA], source.positions[toA], target.positions[fromB], target.positions[toB]));
}
