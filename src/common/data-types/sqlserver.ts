import { TypesGroup } from 'common/interfaces/antares';

export default [
   {
      group: 'integer',
      types: [
         {
            name: 'TINYINT',
            length: false,
            unsigned: false
         },
         {
            name: 'SMALLINT',
            length: false,
            unsigned: false
         },
         {
            name: 'INT',
            length: false,
            unsigned: false
         },
         {
            name: 'BIGINT',
            length: false,
            unsigned: false
         },
         {
            name: 'BIT',
            length: false,
            unsigned: false
         }
      ]
   },
   {
      group: 'float',
      types: [
         {
            name: 'DECIMAL',
            length: true,
            unsigned: false,
            scale: true
         },
         {
            name: 'NUMERIC',
            length: true,
            unsigned: false,
            scale: true
         },
         {
            name: 'FLOAT',
            length: true,
            unsigned: false
         },
         {
            name: 'REAL',
            length: false,
            unsigned: false
         },
         {
            name: 'MONEY',
            length: false,
            unsigned: false
         },
         {
            name: 'SMALLMONEY',
            length: false,
            unsigned: false
         }
      ]
   },
   {
      group: 'string',
      types: [
         {
            name: 'CHAR',
            length: true,
            collation: true,
            unsigned: false
         },
         {
            name: 'VARCHAR',
            length: true,
            collation: true,
            unsigned: false
         },
         {
            name: 'VARCHAR(MAX)',
            length: false,
            collation: true,
            unsigned: false
         },
         {
            name: 'NCHAR',
            length: true,
            collation: true,
            unsigned: false
         },
         {
            name: 'NVARCHAR',
            length: true,
            collation: true,
            unsigned: false
         },
         {
            name: 'NVARCHAR(MAX)',
            length: false,
            collation: true,
            unsigned: false
         },
         {
            name: 'TEXT',
            length: false,
            collation: true,
            unsigned: false
         },
         {
            name: 'NTEXT',
            length: false,
            collation: true,
            unsigned: false
         },
         {
            name: 'XML',
            length: false,
            unsigned: false
         },
         {
            // Native JSON type: SQL Server 2025, Azure SQL
            name: 'JSON',
            length: false,
            unsigned: false,
            minVersion: '17'
         }
      ]
   },
   {
      group: 'binary',
      types: [
         {
            name: 'BINARY',
            length: true,
            unsigned: false
         },
         {
            name: 'VARBINARY',
            length: true,
            unsigned: false
         },
         {
            name: 'VARBINARY(MAX)',
            length: false,
            unsigned: false
         },
         {
            name: 'IMAGE',
            length: false,
            unsigned: false
         }
      ]
   },
   {
      group: 'time',
      types: [
         {
            name: 'DATE',
            length: false,
            unsigned: false
         },
         {
            name: 'TIME',
            length: true,
            unsigned: false
         },
         {
            name: 'DATETIME',
            length: false,
            unsigned: false
         },
         {
            name: 'DATETIME2',
            length: true,
            unsigned: false
         },
         {
            name: 'SMALLDATETIME',
            length: false,
            unsigned: false
         },
         {
            name: 'DATETIMEOFFSET',
            length: true,
            unsigned: false
         }
      ]
   },
   {
      group: 'other',
      types: [
         {
            name: 'UNIQUEIDENTIFIER',
            length: false,
            unsigned: false
         },
         {
            name: 'ROWVERSION',
            length: false,
            unsigned: false
         },
         {
            name: 'SQL_VARIANT',
            length: false,
            unsigned: false
         },
         {
            name: 'HIERARCHYID',
            length: false,
            unsigned: false
         },
         {
            name: 'GEOMETRY',
            length: false,
            unsigned: false
         },
         {
            name: 'GEOGRAPHY',
            length: false,
            unsigned: false
         }
      ]
   },
   {
      group: 'vector',
      types: [
         {
            // Length = dimensions: SQL Server 2025, Azure SQL
            name: 'VECTOR',
            length: true,
            unsigned: false,
            minVersion: '17'
         }
      ]
   }
] as TypesGroup[];
