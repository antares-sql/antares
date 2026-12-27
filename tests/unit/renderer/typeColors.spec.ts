import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

import { columnTypeClass } from '@/libs/columnType';

const colored = new Set([...readFileSync('src/renderer/scss/_data-types.scss', 'utf8').matchAll(/^ +"([^"]+)": \$/gm)].map(([, name]) => `type-${name}`));

/** A type added to the app needs its color in _data-types.scss */
describe('colors of the types', () => {
   it.each(Object.keys(customizations) as ClientCode[])('%s: every type has one', client => {
      const names = customizations[client].dataTypes.flatMap(({ types }) => types.map(({ name }) => name));
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter(name => !colored.has(columnTypeClass(name)))).toEqual([]);
   });
});
