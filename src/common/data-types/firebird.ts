import { TypesGroup } from 'common/interfaces/antares';

export default [
   {
      group: 'integer',
      types: [
         {
            name: 'SMALLINT',
            length: false,
            collation: false,
            unsigned: true,
            zerofill: true
         },
         {
            name: 'INTEGER',
            length: false,
            collation: false,
            unsigned: true,
            zerofill: true
         },
         {
            name: 'BIGINT',
            length: false,
            collation: false,
            unsigned: true,
            zerofill: true
         },
         {
            name: 'INT128',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false,
            minVersion: '4.0'
         }
      ]
   },
   {
      group: 'float',
      types: [
         {
            name: 'DECIMAL',
            length: true,
            scale: true,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'NUMERIC',
            length: true,
            scale: true,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'FLOAT',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'DOUBLE PRECISION',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'DECFLOAT(16)',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false,
            minVersion: '4.0'
         },
         {
            name: 'DECFLOAT(34)',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false,
            minVersion: '4.0'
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
            unsigned: false,
            zerofill: false
         },
         {
            name: 'VARCHAR',
            length: true,
            collation: true,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'BLOB-TEXT',
            length: false,
            collation: true,
            unsigned: false,
            zerofill: false
         }
      ]
   },
   {
      group: 'binary',
      types: [
         {
            name: 'BLOB',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'CHAR-BINARY',
            length: true,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'VARBINARY',
            length: true,
            collation: false,
            unsigned: false,
            zerofill: false
         }
      ]
   },
   {
      group: 'time',
      types: [
         {
            name: 'DATE',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'TIME',
            length: true,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'TIMESTAMP',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false
         },
         {
            name: 'TIME WITH TIME ZONE',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false,
            minVersion: '4.0'
         },
         {
            name: 'TIMESTAMP WITH TIME ZONE',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false,
            minVersion: '4.0'
         }
      ]
   },
   {
      group: 'boolean',
      types: [
         {
            name: 'BOOLEAN',
            length: false,
            collation: false,
            unsigned: false,
            zerofill: false
         }
      ]
   }
] as TypesGroup[];
