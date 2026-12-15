import { allFakers, faker } from '@faker-js/faker';
import { DATE, DATETIME } from 'common/fieldTypes';
import { InsertRowsParams } from 'common/interfaces/tableApis';
import { formatDateTime } from 'common/libs/dates';
import { fakeValue } from 'common/libs/fakerCustom';

import { formatValue } from './db/core/formatValue';
import { QueryDialect } from './db/core/QueryDialect';

type RowParams = Pick<InsertRowsParams, 'row' | 'fields' | 'locale'>;
type RowValues = Record<string, unknown>;

const isManual = (column: InsertRowsParams['row'][string]) => !('group' in column) || column.group === 'manual';

/** Generator params typed in the modal (strings) as numbers, non numeric ones dropped */
function numericParams (params: Record<string, string>) {
   const parsed: Record<string, number> = {};
   for (const key in params) {
      if (params[key] !== '' && !isNaN(Number(params[key])))
         parsed[key] = Number(params[key]);
   }
   return Object.keys(parsed).length ? parsed : undefined;
}

/**
 * Values of `count` rows of the insert rows modal, as JS values: manual values as they are,
 * fake ones generated in the chosen language (strings cut to the column length).
 */
export function generateRowValues (params: RowParams, count: number): RowValues[] {
   const localeFaker = (params.locale && allFakers[params.locale as keyof typeof allFakers]) || faker;
   const rows: RowValues[] = [];

   for (let i = 0; i < count; i++) {
      const row: RowValues = {};

      for (const key in params.row) {
         const column = params.row[key];

         if (isManual(column)) {
            row[key] = column.value;
            continue;
         }

         let value = fakeValue(localeFaker, column.group, column.method, numericParams(column.params || {}));
         if (typeof value === 'string' && column.length)
            value = value.substring(0, column.length);
         row[key] = value;
      }

      rows.push(row);
   }

   return rows;
}

/** A row of `generateRowValues` as SQL literals for the INSERT */
export function toSqlRow (
   dialect: QueryDialect,
   params: Pick<InsertRowsParams, 'row' | 'fields'>,
   values: RowValues,
   readFile: (path: string) => Buffer
): Record<string, string | number | boolean> {
   const row: Record<string, string | number | boolean> = {};

   for (const key in values) {
      const type = params.fields[key];
      const value = values[key];

      if (isManual(params.row[key]))
         row[key] = formatValue(dialect, type, value, { readFile }).sql;
      else if (typeof value === 'string')
         row[key] = dialect.quoteString(value);
      else if ([...DATE, ...DATETIME].includes(type))
         row[key] = `'${formatDateTime(value as Date | number, 'YYYY-MM-DD HH:mm:ss.SSSSSS')}'`;
      else
         row[key] = value as number | boolean;
   }

   return row;
}

/** A row of `generateRowValues` as text for the preview: NULL stays `null` */
export function displayRow (values: RowValues): Record<string, string | null> {
   const row: Record<string, string | null> = {};

   for (const key in values) {
      const value = values[key];

      if (value === null || value === undefined) row[key] = null;
      else if (value instanceof Date) row[key] = formatDateTime(value, 'YYYY-MM-DD HH:mm:ss');
      else row[key] = String(value);
   }

   return row;
}
