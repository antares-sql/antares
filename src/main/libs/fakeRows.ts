import { BINARY, BLOB, DATE, DATETIME } from 'common/fieldTypes';
import { InsertRowsParams } from 'common/interfaces/tableApis';
import { bytesText, typedBytes } from 'common/libs/binaryValue';
import { formatDateTime } from 'common/libs/dates';

import { DatabaseClient, hasCapability, tableHasTransactions } from './db/core/contracts';
import { formatValue } from './db/core/formatValue';
import { QueryDialect } from './db/core/QueryDialect';

type RowParams = Pick<InsertRowsParams, 'row' | 'fields' | 'locale'>;
type RowValues = Record<string, unknown>;

const isManual = (column: InsertRowsParams['row'][string]) => !('group' in column) || column.group === 'manual';
const isForeign = (column: InsertRowsParams['row'][string]) => column.group === 'foreign';

/** Faker takes about 25 MB: loaded at the first row that needs it */
async function loadGenerators (locale: string) {
   const [{ allFakers, faker }, { fakeValue }] = await Promise.all([import('@faker-js/faker'), import('common/libs/fakerCustom')]);
   return { fakeValue, localeFaker: (locale && allFakers[locale as keyof typeof allFakers]) || faker };
}

/** Existing values of the referenced columns, by column: at most this many distinct ones are read */
const FOREIGN_SAMPLE_SIZE = 1000;

/**
 * Existing values of the column referenced by every foreign key on its generator (`group: 'foreign'`),
 * read once per insert or preview. Throws when a referenced table has no rows: nothing could be inserted.
 */
export async function loadForeignSamples (
   client: { select: DatabaseClient['select']; dialect: QueryDialect },
   row: InsertRowsParams['row']
): Promise<Record<string, unknown[]>> {
   const samples: Record<string, unknown[]> = {};

   for (const key in row) {
      if (!isForeign(row[key])) continue;
      const { refSchema, refTable, refField } = row[key].params;
      const column = client.dialect.quoteIdentifier(refField);

      const { rows } = await client
         .select(`${column} AS foreign_column`)
         .schema(refSchema)
         .from(refTable)
         .groupBy(column)
         .limit(FOREIGN_SAMPLE_SIZE)
         .run<Record<string, unknown>>();

      // Firebird returns upper case column names
      const values = rows.map(r => r.foreign_column ?? r.FOREIGN_COLUMN).filter(v => v !== null && v !== undefined);
      if (!values.length)
         throw new Error(`Table ${refTable} has no rows to reference in ${key}`);

      samples[key] = values;
   }

   return samples;
}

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
 * fake ones generated in the chosen language (strings cut to the column length), foreign keys picked
 * among `foreignSamples` (see `loadForeignSamples`).
 */
export async function generateRowValues (params: RowParams, count: number, foreignSamples: Record<string, unknown[]> = {}): Promise<RowValues[]> {
   const generators = Object.values(params.row).every(isManual) ? null : await loadGenerators(params.locale);
   const rows: RowValues[] = [];

   for (let i = 0; i < count; i++) {
      const row: RowValues = {};

      for (const key in params.row) {
         const column = params.row[key];

         if (isManual(column)) {
            row[key] = column.value;
            continue;
         }

         if (isForeign(column)) {
            row[key] = generators.localeFaker.helpers.arrayElement(foreignSamples[key]);
            continue;
         }

         let value = generators.fakeValue(generators.localeFaker, column.group, column.method, numericParams(column.params || {}));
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
      const { isText, size } = params.row[key];

      if (isManual(params.row[key]) || isForeign(params.row[key])) // Typed values (existing foreign keys too)
         row[key] = formatValue(dialect, type, value, { readFile, isText, size }).sql;
      else if (typeof value !== 'string' && [...DATE, ...DATETIME].includes(type))
         row[key] = dialect.literals.dateTime(formatDateTime(value as Date | number, 'YYYY-MM-DD HH:mm:ss.SSSSSS'), type);
      else if (typeof value === 'string' && [...BLOB, ...BINARY].includes(type))
         row[key] = dialect.literals.blob(typedBytes(value, size), true);
      else
         row[key] = dialect.literals.of(value);
   }

   return row;
}

/**
 * Writes the rows of the insert rows modal with one INSERT. Where the server could change the values that don't fit
 * their column, on a connection of its own that refuses them.
 */
export async function insertRows (
   client: DatabaseClient,
   { schema, table }: Pick<InsertRowsParams, 'schema' | 'table'>,
   rows: Record<string, string | number | boolean>[],
   tabUid: string
) {
   const query = client.schema(schema).into(table).insert(rows);
   if (!hasCapability(client, 'strictWrites')) {
      await query.run();
      return;
   }

   try {
      await client.useStrictWrites(tabUid);
      await query.run({ tabUid, autocommit: false, split: false });
      await client.commitTab(tabUid);
   }
   catch (err) {
      await client.rollbackTab(tabUid).catch((): null => null);
      if (rows.length > 1 && !await tableHasTransactions(client, { schema, table }).catch(() => true))
         throw new Error(`${err.message ?? err}. The table has no transactions: any rows written before the error stay in it`);
      throw err;
   }
   finally {
      await client.destroyConnectionToCommit(tabUid);
   }
}

/** A row of `generateRowValues` as text for the preview: NULL stays `null` */
export function displayRow (values: RowValues): Record<string, string | null> {
   const row: Record<string, string | null> = {};

   for (const key in values) {
      const value = values[key];

      if (value === null || value === undefined) row[key] = null;
      else if (value instanceof Date) row[key] = formatDateTime(value, 'YYYY-MM-DD HH:mm:ss');
      else if (value instanceof Uint8Array) row[key] = bytesText(value);
      else row[key] = String(value);
   }

   return row;
}
