import { PostgreSQLClient } from '../../../clients/PostgreSQLClient';
import PostgreSQLExporter from '../../../exporters/sql/PostgreSQLExporter';
import PostgreSQLImporter from '../../../importers/sql/PostgreSQLImporter';
import type { Engine } from '../../EngineRegistry';
import { getMissingRoles } from './policyRoles';
import { PostgreSQLSchemaReader } from './PostgreSQLSchemaReader';
import { PostgreSQLSchemaWriter } from './PostgreSQLSchemaWriter';
import { PostgreSQLSnapshotReader } from './PostgreSQLSnapshotReader';
import { getSharedObjects } from './sharedObjects';

export const engine: Engine = {
   createClient: args => new PostgreSQLClient(args),
   createExporter: (client, tables, options) => new PostgreSQLExporter(client as PostgreSQLClient, tables, options),
   createImporter: async (client, options) => new PostgreSQLImporter(client as PostgreSQLClient, options),
   createSchemaReader: client => new PostgreSQLSchemaReader(client as PostgreSQLClient),
   createSnapshotReader: (client, options) => new PostgreSQLSnapshotReader(client as PostgreSQLClient, options),
   createSchemaWriter: options => new PostgreSQLSchemaWriter(options),
   getSharedObjects: (client, schema) => getSharedObjects(client as PostgreSQLClient, schema),
   getMissingRoles: (source, schema, target) => getMissingRoles(source as PostgreSQLClient, schema, target as PostgreSQLClient)
};
