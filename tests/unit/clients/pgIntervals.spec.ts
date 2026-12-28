import * as pg from 'pg';
import { describe, expect, it } from 'vitest';

import { offlineClient } from '../../helpers/offlineClient';

describe('PostgreSQL intervals', () => {
   offlineClient('pg'); // The parsers are set when the client is loaded
   const read = (oid: number, text: string) => pg.types.getTypeParser(oid as Parameters<typeof pg.types.getTypeParser>[0])(text);

   // As JSON, the object of the driver can be another interval: PostgreSQL reads '{"years":1,"months":2,"days":-3}' as 1 mon 2 days -00:00:03
   it('are read as PostgreSQL writes them', () => {
      expect(read(1186, '1 year 2 mons -3 days')).toBe('1 year 2 mons -3 days');
      expect(read(1186, '-01:02:03.000004')).toBe('-01:02:03.000004');
      expect(read(1186, 'P1Y2M-3D')).toBe('P1Y2M-3D'); // IntervalStyle iso_8601
      expect(read(1187, '{"1 day","02:03:04.5",NULL}')).toEqual(['1 day', '02:03:04.5', null]);
   });
});
