import { ConvertedTable } from 'common/interfaces/conversion';
import { describe, expect, it } from 'vitest';

import { ParentsFirst } from '../../../src/main/libs/dataCopy/ParentsFirst';

const foreign = (columns: string[], refColumns: string[], refTable = 't') => ({ name: 'fk', columns, refTable, refColumns, onUpdate: 'NO ACTION', onDelete: 'NO ACTION' });
const table = (foreigns: ConvertedTable['foreigns']) => ({
   source: 't',
   name: 't',
   columns: ['id', 'parent', 'other'].map(name => ({ source: name, name })),
   indexes: [],
   checks: [],
   foreigns
}) as unknown as ConvertedTable;

async function * stream (rows: string[][]) {
   yield * rows;
}

/** The statements, as the ids of their rows */
async function sort (rows: string[][], foreigns = [foreign(['parent'], ['id'])], size = Infinity) {
   const order = new ParentsFirst(table(foreigns));
   const statements: string[][] = [[]];
   for await (const row of order.sort(stream(rows))) {
      if (row && statements.at(-1).length < size) statements.at(-1).push(row[0]);
      else {
         if (row) order.onStatementEnd();
         statements.push(row ? [row[0]] : []);
      }
   }
   return statements;
}

describe('ParentsFirst', () => {
   it('keeps together the rows that don\'t refer to each other', async () => {
      expect(await sort([['1', 'NULL', 'NULL'], ['2', 'NULL', 'NULL'], ['3', '1', 'NULL'], ['4', '1', 'NULL'], ['5', '3', 'NULL']]))
         .toEqual([['1', '2'], ['3', '4'], ['5']]);
   });

   it('holds the rows that come before their parent', async () => {
      expect(await sort([['1', '2', 'NULL'], ['2', '3', 'NULL'], ['4', 'NULL', 'NULL'], ['3', 'NULL', 'NULL']]))
         .toEqual([['4', '3'], ['2'], ['1']]);
   });

   it('waits for all the parents of a row', async () => {
      const foreigns = [foreign(['parent'], ['id']), foreign(['other'], ['id']), foreign(['other'], ['id'], 'elsewhere')];
      const statements = await sort([['1', '2', '3'], ['2', 'NULL', 'NULL'], ['3', 'NULL', 'NULL']], foreigns);
      expect(statements.flat()).toEqual(['2', '3', '1']);
      expect(statements.findIndex(ids => ids.includes('1'))).toBeGreaterThan(statements.findIndex(ids => ids.includes('3')));
   });

   it('refuses the rows no order is right for', async () => {
      await expect(sort([['1', '2', 'NULL'], ['2', '1', 'NULL'], ['3', '3', 'NULL'], ['4', 'NULL', 'NULL']])).rejects.toThrow('Table "t": 3 rows refer to themselves');
   });
});
