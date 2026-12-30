import '../../../src/main/libs/clients/PostgreSQLClient';

import { formatRows } from 'common/libs/exportRows';
import * as pg from 'pg';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '' }, dialog: {}, ipcMain: {} }));

const fields = { a: { type: 'DOUBLE', datePrecision: 0 }, b: { type: 'ARRAY', datePrecision: 0 } };
const read = (oid: number, text: string) => pg.types.getTypeParser(oid as never)(text as never) as unknown;

describe('NaN and the infinities', () => {
   it('are read as text from PostgreSQL, at any depth, and the numbers stay numbers', () => {
      for (const oid of [700, 701])
         expect(['NaN', 'Infinity', '-Infinity', '1.5'].map(text => read(oid, text))).toEqual(['NaN', 'Infinity', '-Infinity', 1.5]);
      for (const oid of [1021, 1022])
         expect(read(oid, '{{NaN,1.5},{NULL,-Infinity}}')).toEqual([['NaN', 1.5], [null, '-Infinity']]);
      expect(read(600, '(NaN,1)')).toEqual({ x: 'NaN', y: 1 });
      expect(read(718, '<(1,Infinity),2>')).toEqual({ x: 1, y: 'Infinity', radius: 2 });
      expect(read(1017, '{"(1,NaN)"}')).toEqual([{ x: 1, y: 'NaN' }]);
   });

   it('are never NULL in an export', () => {
      const row = { a: read(701, '-Infinity'), b: read(1022, '{NaN,1.5,NULL}') };
      const text = (type: 'json' | 'csv' | 'md' | 'php') => formatRows({ type, content: [row], table: 't', client: 'pg', fields });
      expect(JSON.parse(text('json'))).toEqual([{ a: '-Infinity', b: ['NaN', 1.5, null] }]);
      expect(text('csv')).toContain('"-Infinity";"[""NaN"",1.5,null]"');
      expect(text('md')).toContain('["NaN",1.5,null]');
      expect(text('php')).toContain('\'a\' => \'-Infinity\'');
      expect(text('php')).toContain('\'NaN\'');
   });
});
