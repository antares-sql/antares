import { PostgreSQLClient } from '../../../clients/PostgreSQLClient';
import PostgreSQLExporter from '../../../exporters/sql/PostgreSQLExporter';
import PostgreSQLImporter from '../../../importers/sql/PostgreSQLImporter';
import type { Engine } from '../../EngineRegistry';
import { getSharedObjects } from './sharedObjects';

export const engine: Engine = {
   createClient: args => new PostgreSQLClient(args),
   createExporter: (client, tables, options) => new PostgreSQLExporter(client as PostgreSQLClient, tables, options),
   createImporter: async (client, options) => new PostgreSQLImporter(client as PostgreSQLClient, options),
   getSharedObjects: (client, schema) => getSharedObjects(client as PostgreSQLClient, schema)
};
