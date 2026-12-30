/* eslint-disable @typescript-eslint/no-explicit-any */
import { ClientCode } from 'common/interfaces/antares';
import { literalsOf } from 'common/libs/sqlLiterals';

import customizations from '../customizations';

export { querySplitter, removeComments, removeOuterComments } from './sqlScanner';

/**
 * Converts a JSON array into an SQL INSERT query.
 *
 * @param {object} args - Arguments containing the JSON data, database type, fields, and options.
 * @returns {string} - The generated SQL INSERT query.
 */
export const jsonToSqlInsert = (args: {
   json: Record<string, any>[];
   client: ClientCode;
   fields: Record<string, { type: string; datePrecision: number }>;
   table: string;
   options?: { sqlInsertAfter: number; sqlInsertDivider: 'bytes' | 'rows' };
}) => {
   const { client, json, fields, table, options } = args;
   const sqlInsertAfter = options && options.sqlInsertAfter ? options.sqlInsertAfter : 1;
   const sqlInsertDivider = options && options.sqlInsertDivider ? options.sqlInsertDivider : 'rows';
   const { elementsWrapper: ew } = customizations[client];
   const literals = literalsOf(client);
   const quote = (name: string) => `${ew}${name.replaceAll(ew, ew + ew)}${ew}`;
   const fieldNames = Object.keys(json[0]).map(key => quote(key.split('.').pop()));
   let insertStmt = `INSERT INTO ${quote(table)} (${fieldNames.join(', ')}) VALUES `;
   let insertsString = '';
   let queryLength = 0;
   let rowsWritten = 0;

   for (const row of json) {
      const values = [];

      values.push(Object.keys(row).map(key => (
         literals.ofColumn(row[key], fields[key])
      )));

      if (
         (sqlInsertDivider === 'bytes' && queryLength >= sqlInsertAfter * 1024) ||
         (sqlInsertDivider === 'rows' && rowsWritten === sqlInsertAfter)
      ) {
         insertsString += insertStmt + ';';
         insertStmt = `\nINSERT INTO ${quote(table)} (${fieldNames.join(', ')}) VALUES `;
         rowsWritten = 0;
      }
      rowsWritten++;

      if (rowsWritten > 1) insertStmt += ',\n';

      insertStmt += `(${values.join(',')})`;
      queryLength = insertStmt.length;
   }

   if (rowsWritten > 0)
      insertsString += insertStmt + ';';

   return insertsString;
};
