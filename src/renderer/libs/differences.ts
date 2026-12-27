import { Difference, DifferenceLevel } from 'common/interfaces/conversion';

type Translate = (key: string, named: Record<string, unknown>, plural?: number) => string;

/** Differences of the same kind, told once */
export interface DifferenceGroup {
   key: string;
   level: DifferenceLevel;
   code: Difference['code'];
   from?: string;
   to?: string;
   items: Difference[];
}

/** The ones that lose more come first */
export const DIFFERENCE_LEVELS: Exclude<DifferenceLevel, 'unresolved'>[] = ['lossy', 'excluded', 'adapted'];

/** Where the types before and after are in the text of the group, not in its items */
const BY_TYPES: Difference['code'][] = ['typeAdapted', 'digitsReduced', 'numberAsText', 'typeAsText', 'mixedValues'];
const BY_FROM: Difference['code'][] = ['objectSkipped', 'indexSkipped', 'foreignKeyAction'];

/** Names of the objects, in the plural */
const OBJECTS: Record<string, string> = {
   view: 'database.view', trigger: 'database.trigger', function: 'database.function', procedure: 'database.storedRoutine', scheduler: 'database.scheduler'
};

/** Differences of a level, the ones that say the same thing together */
export function groupDifferences (differences: Difference[], level: DifferenceLevel): DifferenceGroup[] {
   const groups = new Map<string, DifferenceGroup>();
   for (const difference of differences) {
      if (difference.level !== level) continue;
      const { code } = difference;
      const from = BY_TYPES.includes(code) || BY_FROM.includes(code) ? difference.from : undefined;
      const to = BY_TYPES.includes(code) || code === 'invalidReplaced' ? difference.to : undefined;
      const key = [code, from, to].join('\n');
      const group = groups.get(key) ?? { key, level, code, from, to, items: [] };
      group.items.push(difference);
      groups.set(key, group);
   }
   return [...groups.values()];
}

export function groupText ({ code, from, to, items }: DifferenceGroup, t: Translate): string {
   const n = items.length;
   if (code === 'objectSkipped') return `${n} ${t(OBJECTS[from] ?? 'database.view', {}, n)}`.toLowerCase();
   return t(`database.differences.${code}`, { n, from, to }, n);
}

/** Where a difference is, with what is different from the others of its group */
export function itemText ({ code, table, column, name, from, to, count }: Difference, t: Translate): string {
   const place = [table, column].filter(Boolean).join('.');
   const rows = count && code !== 'partitionMerged' ? ` (${t('database.differences.rows', { n: count }, count)})` : '';
   switch (code) {
      case 'renamed': return `${place && place !== from ? `${place}: ` : ''}${from} → ${to}`;
      case 'defaultLost': return `${place}: ${from}`;
      case 'enumAsText':
      case 'fractionLost':
      case 'timeZoneLost': return `${place}: ${from} → ${to}`;
      case 'textShortened': return `${place}: ${from} → ${to}`;
      case 'partialIndex': return `${place}: ${name} (${from})`;
      case 'foreignKeyOutside':
      case 'foreignKeyCycle':
      case 'foreignKeyTypes':
      case 'foreignKeyAction': return `${place}: ${name} → ${to}`;
      default: return name && name !== place ? [place, name].filter(Boolean).join(': ') : `${place}${rows}`;
   }
}
