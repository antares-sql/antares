import { ModelColumn, TakenName } from 'common/interfaces/conversion';
import { SourceField } from 'common/libs/conversion/columnModel';

import type { SQLServerClient } from '../../../clients/SQLServerClient';
import { TableRef } from '../../core/contracts';
import { IndexRow, SchemaReader } from '../../core/SchemaReader';
import { typeName } from './SQLServerValues';
import { variantText } from './variants';

const ROW_INDEXES = ['CLUSTERED', 'NONCLUSTERED'];

export class SQLServerSchemaReader extends SchemaReader<SQLServerClient> {
   /** The type under each alias of the user */
   protected async _fields (ref: TableRef): Promise<SourceField[]> {
      const aliases = await this._rows<{ name: string; base: string; length: number }>(`
         SELECT c.name, TYPE_NAME(c.system_type_id) AS base, c.max_length AS length FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id
         WHERE c.object_id = OBJECT_ID(${this._str(this._ref(ref))}) AND t.is_user_defined = 1 AND t.is_assembly_type = 0
      `);
      return (await super._fields(ref)).map(field => {
         const alias = aliases.find(({ name }) => name === field.name);
         return alias ? { ...field, baseType: typeName(alias.base, alias.length) } : field;
      });
   }

   protected async _hasRowSecurity (ref: TableRef) {
      const rows = await this._rows(`
         SELECT 1 AS found FROM sys.security_predicates p JOIN sys.security_policies s ON s.object_id = p.object_id
         WHERE s.is_enabled = 1 AND p.target_object_id = OBJECT_ID(${this._str(this._ref(ref))})
      `);
      return rows.length > 0;
   }

   protected _skippedType (rows: IndexRow[]) {
      const [{ indexType }] = rows;
      return ROW_INDEXES.includes(indexType) ? super._skippedType(rows) : indexType;
   }

   async getTakenNames (schema: string): Promise<TakenName[]> {
      const rows = await this._rows<{ name: string; tab: string | null }>(`
         SELECT name, OBJECT_NAME(NULLIF(parent_object_id, 0)) AS tab FROM sys.objects WHERE schema_id = SCHEMA_ID(${this._str(schema)})
      `);
      return rows.map(({ name, tab }) => ({ name, ...(tab ? { table: tab } : {}) }));
   }

   select ({ name, kind, baseType }: ModelColumn) {
      const column = this._id(name);
      switch (kind) {
         case 'integer': return `CONVERT(varchar(20), ${column})`;
         // Money has 2 digits by default
         case 'decimal': return baseType.endsWith('MONEY') ? `CONVERT(varchar(64), ${column}, 2)` : `CONVERT(varchar(64), ${column})`;
         case 'float': return `CONVERT(varchar(64), ${column}, 3)`;
         case 'uuid': return `LOWER(CONVERT(varchar(36), ${column}))`;
         case 'date': return `CONVERT(varchar(10), ${column}, 23)`;
         case 'time': return `CONVERT(varchar(16), ${column})`;
         case 'timestamp': return `CONVERT(varchar(30), ${column}, 121)`;
         case 'timestamptz': return `CONVERT(varchar(34), SWITCHOFFSET(${column}, 0), 121)`;
         case 'json': return `CONVERT(nvarchar(max), ${column})`;
         case 'other':
            if (baseType === 'SQL_VARIANT') return variantText(column);
            return ['HIERARCHYID', 'GEOMETRY', 'GEOGRAPHY'].includes(baseType) ? `${column}.ToString()` : `CONVERT(nvarchar(max), ${column})`;
         default: return column;
      }
   }

   /** LEN leaves out the spaces at the end */
   protected _length (value: string, isBinary: boolean) {
      return isBinary ? `DATALENGTH(${value})` : `LEN(${value} + N'.') - 1`;
   }
}
