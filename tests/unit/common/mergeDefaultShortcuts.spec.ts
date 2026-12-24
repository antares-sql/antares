import { LEGACY_SHORTCUT_EVENTS, mergeDefaultShortcuts } from 'common/libs/mergeDefaultShortcuts';
import { ShortcutRecord, shortcuts } from 'common/shortcuts';
import { describe, expect, it } from 'vitest';

const os: NodeJS.Platform[] = ['darwin', 'linux', 'win32'];
const record = (event: string, ...keys: string[]): ShortcutRecord => ({ event, keys, os });

const defaults = [
   record('run-or-reload', 'F5'),
   record('toggle-console', 'CommandOrControl+F12'),
   record('toggle-console', 'CommandOrControl+`'),
   record('toggle-ai-panel', 'CommandOrControl+Shift+A')
];

describe('mergeDefaultShortcuts', () => {
   it('uses the defaults on the first start', () => {
      const result = mergeDefaultShortcuts(undefined, defaults, undefined);

      expect(result.shortcuts).toEqual(defaults);
      expect(result.knownEvents).toEqual(['run-or-reload', 'toggle-console', 'toggle-ai-panel']);
   });

   it('adds the defaults of events added after the stored list was saved', () => {
      const stored = [record('run-or-reload', 'F6')];
      const result = mergeDefaultShortcuts(stored, defaults, ['run-or-reload', 'toggle-console']);

      expect(result.shortcuts).toEqual([...stored, record('toggle-ai-panel', 'CommandOrControl+Shift+A')]);
      expect(result.knownEvents).toEqual(['run-or-reload', 'toggle-console', 'toggle-ai-panel']);
   });

   it('does not bring back shortcuts the user deleted', () => {
      const result = mergeDefaultShortcuts([], defaults, ['run-or-reload', 'toggle-console', 'toggle-ai-panel']);

      expect(result.shortcuts).toEqual([]);
   });

   it('adds every record of a new event', () => {
      const result = mergeDefaultShortcuts([], defaults, ['run-or-reload', 'toggle-ai-panel']);

      expect(result.shortcuts).toEqual([
         record('toggle-console', 'CommandOrControl+F12'),
         record('toggle-console', 'CommandOrControl+`')
      ]);
   });

   it('skips the keys the user already assigned to another action', () => {
      const stored = [record('run-or-reload', 'commandorcontrol+shift+a')];
      const result = mergeDefaultShortcuts(stored, defaults, ['run-or-reload', 'toggle-console']);

      expect(result.shortcuts).toEqual(stored);
      expect(result.knownEvents).toContain('toggle-ai-panel');
   });

   it('skips the keys already assigned with the modifiers in another order', () => {
      const stored = [record('run-or-reload', 'Shift+CommandOrControl+A')];
      const result = mergeDefaultShortcuts(stored, defaults, ['run-or-reload', 'toggle-console']);

      expect(result.shortcuts).toEqual(stored);
   });

   it('does not duplicate an event the user already added by hand', () => {
      const stored = [record('toggle-ai-panel', 'F9')];
      const result = mergeDefaultShortcuts(stored, defaults, ['run-or-reload', 'toggle-console']);

      expect(result.shortcuts).toEqual(stored);
   });

   it('treats the events of the old releases as known when nothing was tracked yet', () => {
      const stored = [record('run-or-reload', 'F5')];
      const result = mergeDefaultShortcuts(stored, defaults, undefined);

      expect(LEGACY_SHORTCUT_EVENTS).toContain('toggle-console');
      expect(result.shortcuts).toEqual([...stored, record('toggle-ai-panel', 'CommandOrControl+Shift+A')]);
   });
});

describe('command palette shortcuts', () => {
   const known = [...new Set(shortcuts.map(shortcut => shortcut.event))]
      .filter(event => !event.startsWith('open-command-palette'));

   it('reach the users who upgrade', () => {
      const result = mergeDefaultShortcuts([record('run-or-reload', 'F5')], shortcuts, known);

      expect(result.shortcuts).toContainEqual(record('open-command-palette', 'CommandOrControl+P'));
      expect(result.shortcuts).toContainEqual(record('open-command-palette-commands', 'Shift+CommandOrControl+P'));
   });

   it('skip keys the user already bound to another action', () => {
      const result = mergeDefaultShortcuts([record('run-or-reload', 'CommandOrControl+P')], shortcuts, known);

      expect(result.shortcuts.some(shortcut => shortcut.event === 'open-command-palette')).toBe(false);
   });
});
