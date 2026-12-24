import { describe, expect, it } from 'vitest';

import { triggerGenerators } from '../../../src/main/libs/db/engines/firebird/FirebirdParsers';

describe('triggerGenerators', () => {
   it('reads the columns numbered by GEN_ID and NEXT VALUE FOR', () => {
      const source = `AS
         BEGIN
            IF (NEW.ID IS NULL) THEN NEW.ID = GEN_ID(gen_orders_id, 1);
            if (new."seq" is null) then new."seq" = next value for "Gen ""Seq""";
         END`;
      expect(triggerGenerators(source)).toEqual(new Map([
         ['ID', { generator: 'GEN_ORDERS_ID', step: 1 }],
         ['seq', { generator: 'Gen "Seq"', step: null }]
      ]));
   });

   it('reads a generator inside an expression, as COALESCE', () => {
      expect(triggerGenerators('AS BEGIN NEW.CODE_ID = COALESCE(NEW.CODE_ID, GEN_ID(G_CODE, 10)); END'))
         .toEqual(new Map([['CODE_ID', { generator: 'G_CODE', step: 10 }]]));
   });

   it('skips comments, other assignments and decreasing generators', () => {
      const source = `AS
         BEGIN
            -- NEW.A = GEN_ID(G_A, 1);
            /* NEW.B = GEN_ID(G_B, 1); */
            NEW.C = 'GEN_ID(G_C, 1)';
            NEW.D = GEN_ID(G_D, -1);
            NEW.UPDATED = CURRENT_TIMESTAMP;
         END`;
      expect(triggerGenerators(source)).toEqual(new Map());
   });
});
