import Store from 'electron-store';

import type { UsageMap } from './usage';

const store = new Store({ name: 'command-palette' });

export const loadUsage = (): UsageMap => store.get('usage', {}) as UsageMap;

export const saveUsage = (map: UsageMap): void => {
   store.set('usage', map);
};
