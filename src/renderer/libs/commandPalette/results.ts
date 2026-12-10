/**
 * Filters, ranks and groups the palette items for a query.
 */
import { fuzzyMatch, PreparedText, prepareText } from './fuzzy';
import type { PaletteGroup, PaletteItem } from './items';
import { frecency, UsageMap } from './usage';

export interface PaletteResult {
   item: PaletteItem;
   /** Matched label letters (empty when the match is in detail or searchText) */
   indices: number[];
}

export interface PaletteSection {
   group: PaletteGroup | 'recent';
   results: PaletteResult[];
}

/** Flat rows for the list: headers and options share one fixed height, as BaseVirtualScroll requires */
export type PaletteRow =
   | { kind: 'header'; group: PaletteGroup | 'recent'; key: string }
   | { kind: 'option'; group: PaletteGroup | 'recent'; result: PaletteResult; index: number; key: string };

export const GROUP_ORDER: PaletteGroup[] = ['commands', 'connections', 'tabs', 'tables', 'queries', 'settings', 'scratchpad'];
export const MAX_RECENT = 8;
/** Above this number of rows the list is virtualized */
export const VIRTUAL_SCROLL_THRESHOLD = 100;
export const COMMANDS_PREFIX = '>';

const USAGE_WEIGHT = 2;

/** Items are rebuilt only when the app state changes, not on every key press: their normalized label is cached */
const labelCache = new WeakMap<PaletteItem, PreparedText>();

export const preparedLabel = (item: PaletteItem): PreparedText => {
   let prepared = labelCache.get(item);
   if (!prepared) {
      prepared = prepareText(item.label);
      labelCache.set(item, prepared);
   }
   return prepared;
};

const byLabel = (a: PaletteItem, b: PaletteItem) => a.label.localeCompare(b.label);

/** Detail and searchText (long SQL) match only as plain text: a fuzzy match there would match almost anything */
const textMatch = (query: string, item: PaletteItem): boolean => {
   const q = query.toLowerCase();
   return [item.detail, item.searchText].some(text => text?.toLowerCase().includes(q));
};

export const buildResults = (items: PaletteItem[], query: string, usage: UsageMap, now: number): PaletteSection[] => {
   let text = query.trim();
   let candidates = items;

   if (text.startsWith(COMMANDS_PREFIX)) {
      text = text.slice(COMMANDS_PREFIX.length).trim();
      candidates = items.filter(item => item.group === 'commands');
   }

   const usageOf = (item: PaletteItem) => frecency(usage[item.id], now);

   if (!text) {
      const recent = query.trim().startsWith(COMMANDS_PREFIX)
         ? []
         : candidates
            .filter(item => usageOf(item) > 0)
            .sort((a, b) => usageOf(b) - usageOf(a))
            .slice(0, MAX_RECENT);
      const recentIds = new Set(recent.map(item => item.id));

      const sections: PaletteSection[] = [];
      if (recent.length)
         sections.push({ group: 'recent', results: recent.map((item): PaletteResult => ({ item, indices: [] })) });

      for (const group of GROUP_ORDER) {
         const groupItems = candidates
            .filter(item => item.group === group && !recentIds.has(item.id))
            .sort((a, b) => usageOf(b) - usageOf(a) || byLabel(a, b));
         if (groupItems.length)
            sections.push({ group, results: groupItems.map((item): PaletteResult => ({ item, indices: [] })) });
      }

      return sections;
   }

   const scored: { result: PaletteResult; score: number }[] = [];
   for (const item of candidates) {
      const match = fuzzyMatch(text, preparedLabel(item));
      let score: number;
      let indices: number[] = [];

      if (match) {
         score = match.score;
         indices = match.indices;
      }
      else if (textMatch(text, item))
         score = text.length;
      else
         continue;

      scored.push({ result: { item, indices }, score: score + USAGE_WEIGHT * Math.log1p(usageOf(item)) });
   }

   const sections = GROUP_ORDER
      .map(group => {
         const groupResults = scored
            .filter(({ result }) => result.item.group === group)
            .sort((a, b) => b.score - a.score || byLabel(a.result.item, b.result.item));
         return { group, best: groupResults[0]?.score ?? -Infinity, results: groupResults.map(({ result }) => result) };
      })
      .filter(section => section.results.length)
      .sort((a, b) => b.best - a.best);

   return sections.map(({ group, results }) => ({ group, results }));
};

export const flattenSections = (sections: PaletteSection[]): PaletteRow[] => {
   const rows: PaletteRow[] = [];
   let index = 0;

   for (const section of sections) {
      rows.push({ kind: 'header', group: section.group, key: `header:${section.group}` });
      for (const result of section.results)
         rows.push({ kind: 'option', group: section.group, result, index: index++, key: `${section.group}:${result.item.id}` });
   }

   return rows;
};
