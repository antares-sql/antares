import { describe, expect, it } from 'vitest';

import customizations from '../../../src/common/customizations';
import duckdbTypes from '../../../src/common/data-types/duckdb';
import firebirdTypes from '../../../src/common/data-types/firebird';
import mariadbTypes from '../../../src/common/data-types/mariadb';
import mysqlTypes from '../../../src/common/data-types/mysql';
import postgresqlTypes from '../../../src/common/data-types/postgresql';
import sqliteTypes from '../../../src/common/data-types/sqlite';
import sqlserverTypes from '../../../src/common/data-types/sqlserver';
import { importColumnType as mapType, importTableField } from '../../../src/common/libs/importTypes';

const importColumnType = (client: keyof typeof customizations, duckType: string, maxLength?: number) =>
   mapType(customizations[client].importTypes, duckType, maxLength);

describe('types of a new table from a file', () => {
   it('integers and decimals', () => {
      expect(importColumnType('mysql', 'BIGINT')).toEqual({ type: 'BIGINT' });
      expect(importColumnType('pg', 'INTEGER')).toEqual({ type: 'INTEGER' });
      expect(importColumnType('mssql', 'DOUBLE')).toEqual({ type: 'FLOAT' });
      expect(importColumnType('pg', 'DOUBLE')).toEqual({ type: 'DOUBLE PRECISION' });
      expect(importColumnType('mysql', 'DECIMAL(12,3)')).toEqual({ type: 'DECIMAL', length: 12, scale: 3 });
      expect(importColumnType('firebird', 'DECIMAL(38,4)')).toEqual({ type: 'DECIMAL', length: 18, scale: 4 });
   });

   it('texts sized on the longest value of the file, or the long text type', () => {
      expect(importColumnType('mysql', 'VARCHAR', 12)).toEqual({ type: 'VARCHAR', length: 255 });
      expect(importColumnType('mssql', 'VARCHAR', 3000)).toEqual({ type: 'NVARCHAR', length: 4000 });
      expect(importColumnType('mssql', 'VARCHAR', 9000)).toEqual({ type: 'NVARCHAR(MAX)' });
      expect(importColumnType('mysql', 'VARCHAR', 20000)).toEqual({ type: 'LONGTEXT' });
      expect(importColumnType('pg', 'VARCHAR', 900)).toEqual({ type: 'CHARACTER VARYING', length: 1000 });
      expect(importColumnType('sqlite', 'VARCHAR', 5)).toEqual({ type: 'TEXT' });
      expect(importColumnType('duckdb', 'VARCHAR', 5)).toEqual({ type: 'VARCHAR' });
   });

   it('booleans, dates and times', () => {
      expect(importColumnType('mysql', 'BOOLEAN')).toEqual({ type: 'TINYINT', length: 1 });
      expect(importColumnType('mssql', 'BOOLEAN')).toEqual({ type: 'BIT' });
      expect(importColumnType('pg', 'TIMESTAMP')).toEqual({ type: 'TIMESTAMP WITHOUT TIME ZONE' });
      expect(importColumnType('mssql', 'TIMESTAMP WITH TIME ZONE')).toEqual({ type: 'DATETIMEOFFSET' });
      expect(importColumnType('mysql', 'DATE')).toEqual({ type: 'DATE' });
   });

   it('nested values as JSON, unknown types as text', () => {
      expect(importColumnType('pg', 'STRUCT(a BIGINT)')).toEqual({ type: 'JSONB' });
      expect(importColumnType('mysql', 'BIGINT[]')).toEqual({ type: 'JSON' });
      expect(importColumnType('duckdb', 'STRUCT(a BIGINT)')).toEqual({ type: 'STRUCT(a BIGINT)' });
      expect(importColumnType('pg', 'INTERVAL', 8)).toEqual({ type: 'CHARACTER VARYING', length: 255 });
   });

   it('a column of the new table, nullable, without default', () => {
      expect(importTableField('s', 't', { name: 'price', type: 'DECIMAL', length: 10, scale: 2 })).toMatchObject({
         name: 'price', type: 'DECIMAL', numLength: 10, numScale: 2, nullable: true, default: null, schema: 's', table: 't'
      });
      expect(importTableField('s', 't', { name: 'name', type: 'VARCHAR', length: 255 })).toMatchObject({ charLength: 255, numLength: undefined });
   });
});

describe('importTypes of every engine', () => {
   const dataTypes = {
      maria: mariadbTypes, mysql: mysqlTypes, pg: postgresqlTypes, sqlite: sqliteTypes, firebird: firebirdTypes, mssql: sqlserverTypes, duckdb: duckdbTypes
   };

   it.each(Object.keys(dataTypes) as (keyof typeof dataTypes)[])('%s: types known to its editor, with a length where it takes one', client => {
      const known = new Map(dataTypes[client].flatMap(group => group.types).map(type => [type.name, type]));
      const map = customizations[client].importTypes;
      for (const duckType of ['INTEGER', 'BIGINT', 'DOUBLE', 'DECIMAL(10,2)', 'BOOLEAN', 'DATE', 'TIME', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE', 'UUID', 'BLOB', 'STRUCT(a INTEGER)']) {
         for (const maxLength of [10, 100000]) {
            const { type, length } = mapType(map, duckType, maxLength);
            if (client === 'duckdb' && type === 'STRUCT(a INTEGER)') continue;
            expect(known.has(type), `${client} ${duckType} → ${type}`).toBe(true);
            if (length !== undefined) expect(known.get(type).length, `${client} ${type} takes a length`).toBeTruthy();
         }
      }
      for (const maxLength of [10, 100000]) {
         const { type, length } = mapType(map, 'VARCHAR', maxLength);
         expect(known.has(type), `${client} VARCHAR → ${type}`).toBe(true);
         if (length !== undefined) expect(known.get(type).length).toBeTruthy();
      }
   });
});
