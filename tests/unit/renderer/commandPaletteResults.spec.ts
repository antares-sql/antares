import { describe, expect, it } from 'vitest';

import type { PaletteGroup, PaletteItem } from '@/libs/commandPalette/items';
import { buildResults, flattenSections, GROUP_ORDER, preparedLabel } from '@/libs/commandPalette/results';
import type { UsageMap } from '@/libs/commandPalette/usage';

const NOW = 1_000_000;

const item = (id: string, group: PaletteGroup, label: string, extra: Partial<PaletteItem> = {}): PaletteItem => ({
   id,
   group,
   icon: 'bolt',
   label,
   action: { type: 'settings', tab: 'general' },
   ...extra
});

const items: PaletteItem[] = [
   item('command:run', 'commands', 'Run or reload'),
   item('command:settings', 'commands', 'Open settings'),
   item('connection:c1', 'connections', 'Docker PostgreSQL'),
   item('table:c1:public.rental', 'tables', 'rental', { detail: 'public' }),
   item('query:N:1', 'queries', 'Top actors', { searchText: 'SELECT * FROM actor ORDER BY films' }),
   item('settings:general', 'settings', 'General')
];

const used = (...ids: string[]): UsageMap => Object.fromEntries(ids.map((id, i) => [id, { count: ids.length - i, lastUsed: NOW }]));

describe('command palette results', () => {
   it('empty query puts the most used first in recent', () => {
      const sections = buildResults(items, '', used('settings:general', 'connection:c1'), NOW);
      expect(sections[0].group).toBe('recent');
      expect(sections[0].results.map(r => r.item.id)).toEqual(['settings:general', 'connection:c1']);
      // moved out of their groups
      expect(sections.find(s => s.group === 'settings')).toBeUndefined();
      expect(sections.slice(1).map(s => s.group)).toEqual(GROUP_ORDER.filter(g => ['commands', 'tables', 'queries'].includes(g)));
   });

   it('recent holds at most 8 items', () => {
      const many = Array.from({ length: 12 }, (_, i) => item(`table:c1:s.t${i}`, 'tables', `t${i}`));
      const sections = buildResults(many, '', used(...many.map(i => i.id)), NOW);
      expect(sections[0].results).toHaveLength(8);
      expect(sections[1].results).toHaveLength(4);
   });

   it('recent ignores ids not in the current items', () => {
      const sections = buildResults(items, '', used('tab:closed', 'connection:deleted'), NOW);
      expect(sections.some(s => s.group === 'recent')).toBe(false);
   });

   it('">" keeps only commands', () => {
      const sections = buildResults(items, '>', {}, NOW);
      expect(sections.map(s => s.group)).toEqual(['commands']);
      expect(sections[0].results).toHaveLength(2);
   });

   it('"> run" filters commands by "run"', () => {
      const sections = buildResults(items, '> run', {}, NOW);
      expect(sections).toHaveLength(1);
      expect(sections[0].results.map(r => r.item.id)).toEqual(['command:run']);
   });

   it('matched label letters are returned for highlighting', () => {
      const sections = buildResults(items, 'rent', {}, NOW);
      expect(sections[0].results[0]).toMatchObject({ item: { id: 'table:c1:public.rental' }, indices: [0, 1, 2, 3] });
   });

   it('usage breaks ties in favour of the used item', () => {
      const twins = [item('table:c1:a.users', 'tables', 'users'), item('table:c1:b.users', 'tables', 'users')];
      const sections = buildResults(twins, 'users', used('table:c1:b.users'), NOW);
      expect(sections[0].results.map(r => r.item.id)).toEqual(['table:c1:b.users', 'table:c1:a.users']);
   });

   it('query matches saved query SQL through searchText, without highlight', () => {
      const sections = buildResults(items, 'films', {}, NOW);
      expect(sections).toHaveLength(1);
      expect(sections[0].results[0]).toEqual({ item: items[4], indices: [] });
   });

   it('keeps every match (no cap)', () => {
      const many = Array.from({ length: 200 }, (_, i) => item(`table:c1:s.t${i}`, 'tables', `table_${i}`));
      const sections = buildResults(many, 'table', {}, NOW);
      expect(sections[0].results).toHaveLength(200);
   });

   it('sections are sorted by their best score', () => {
      const sections = buildResults(items, 'general', {}, NOW);
      expect(sections[0].group).toBe('settings');
   });

   it('flattenSections puts a header before each section and numbers options 0..n-1', () => {
      const rows = flattenSections(buildResults(items, '', {}, NOW));
      expect(rows[0]).toMatchObject({ kind: 'header', group: 'commands' });
      const options = rows.filter(row => row.kind === 'option');
      expect(options.map(row => row.kind === 'option' && row.index)).toEqual(options.map((_, i) => i));
      expect(new Set(rows.map(row => row.key)).size).toBe(rows.length);
   });
});

describe('label normalization cache', () => {
   it('an item label is prepared once and reused across queries', () => {
      const target = items[0];
      expect(preparedLabel(target)).toBe(preparedLabel(target));
   });
});
