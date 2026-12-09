import { describe, expect, it } from 'vitest';

import { modelConfigOf } from '../../../src/main/libs/ai/acp/modelOptions';

const select = (category: string, options: unknown[]) => ({ id: `${category}-id`, name: category, category, type: 'select', currentValue: 'b', options });

describe('ACP model config option', () => {
   it('reads the model selector, groups flattened', () => {
      const config = modelConfigOf([
         select('mode', [{ value: 'plan', name: 'Plan' }]),
         select('model', [{ group: 'g', name: 'G', options: [{ value: 'a', name: 'A' }, { value: 'b', name: 'B', description: 'big' }] }])
      ] as never);
      expect(config).toEqual({ configId: 'model-id', state: { options: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', description: 'big' }], current: 'b' } });
   });

   it('flat options', () => {
      expect(modelConfigOf([select('model', [{ value: 'a', name: 'A' }])] as never).state.options).toEqual([{ id: 'a', name: 'A' }]);
   });

   it('no model selector', () => {
      expect(modelConfigOf(undefined)).toBeNull();
      expect(modelConfigOf([select('mode', [])] as never)).toBeNull();
      expect(modelConfigOf([{ id: 'x', name: 'X', category: 'model', type: 'boolean', currentValue: true }] as never)).toBeNull();
   });
});
