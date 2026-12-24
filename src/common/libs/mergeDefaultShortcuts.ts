import { fromAccelerator } from 'common/libs/keyNames';
import { ShortcutRecord } from 'common/shortcuts';

/**
 * Events with a default shortcut in v0.7.35, the last release that did not track known events.
 * Used as the known events of lists saved before the tracking started.
 */
export const LEGACY_SHORTCUT_EVENTS = [
   'run-or-reload',
   'setFullScreen',
   'setZoomIn',
   'setZoomOut',
   'setZoomReset',
   'save-content',
   'kill-query',
   'format-query',
   'clear-query',
   'query-history',
   'open-new-tab',
   'close-tab',
   'next-tab',
   'prev-tab',
   'open-filter',
   'next-page',
   'prev-page',
   'open-all-connections',
   'toggle-console',
   'open-file',
   'save-file-as',
   ...Array.from({ length: 9 }, (_, i) => `select-tab-${i + 1}`)
];

const normalizeKey = (key: string) => fromAccelerator(key, process.platform === 'darwin');

/**
 * Adds to the stored shortcuts the defaults of the events that did not exist when the list was saved,
 * so that new shortcuts reach the users who upgrade. Events already known are left alone: the user may
 * have deleted or remapped them. Default keys already assigned to another action are skipped.
 */
export function mergeDefaultShortcuts (
   stored: ShortcutRecord[] | undefined,
   defaults: ShortcutRecord[],
   knownEvents: string[] | undefined
): { shortcuts: ShortcutRecord[]; knownEvents: string[] } {
   const defaultEvents = [...new Set(defaults.map(shortcut => shortcut.event))];

   if (!stored)
      return { shortcuts: defaults, knownEvents: defaultEvents };

   const known = new Set(knownEvents ?? LEGACY_SHORTCUT_EVENTS);
   const storedEvents = new Set(stored.map(shortcut => shortcut.event));
   const usedKeys = new Set(stored.flatMap(shortcut => shortcut.keys.map(key => normalizeKey(String(key)))));
   const added: ShortcutRecord[] = [];

   for (const shortcut of defaults) {
      if (known.has(shortcut.event) || storedEvents.has(shortcut.event)) continue;

      const keys = shortcut.keys.filter(key => !usedKeys.has(normalizeKey(String(key))));
      if (!keys.length) continue;

      keys.forEach(key => usedKeys.add(normalizeKey(String(key))));
      added.push({ ...shortcut, keys });
   }

   return {
      shortcuts: [...stored, ...added],
      knownEvents: [...new Set([...known, ...defaultEvents])]
   };
}
