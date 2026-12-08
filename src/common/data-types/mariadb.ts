import { TypesGroup } from 'common/interfaces/antares';

import mysqlTypes from './mysql';

const noOptions = { length: false, scale: false, collation: false, unsigned: false, zerofill: false };

/**
 * MySQL types plus the MariaDB-only ones. Types with a version range are shown only
 * on the servers that have them (common/customizations/resolve.ts).
 */
const mariaOnlyTypes: TypesGroup[] = [
   {
      group: 'network',
      types: [
         { name: 'INET4', ...noOptions, minVersion: '10.10' },
         { name: 'INET6', ...noOptions, minVersion: '10.5' }
      ]
   },
   {
      group: 'uuid',
      types: [
         { name: 'UUID', ...noOptions, minVersion: '10.7' }
      ]
   }
];

// Before "other" and "unknown", as in the PostgreSQL catalog
const tailGroups = ['other', 'unknown'];

export default [
   ...mysqlTypes.filter(group => !tailGroups.includes(group.group)),
   ...mariaOnlyTypes,
   ...mysqlTypes.filter(group => tailGroups.includes(group.group))
].map(group => ({ ...group, types: group.types.map(type => ({ ...type })) })) as TypesGroup[];
