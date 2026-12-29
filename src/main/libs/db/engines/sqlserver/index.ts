import * as antares from 'common/interfaces/antares';

import { SQLServerClient } from '../../../clients/SQLServerClient';
import SQLServerExporter from '../../../exporters/sql/SQLServerExporter';
import SQLServerImporter from '../../../importers/sql/SQLServerImporter';
import type { Engine } from '../../EngineRegistry';
import { checkPolicies } from './securityPolicies';
import { SQLServerSchemaReader } from './SQLServerSchemaReader';
import { SQLServerSchemaWriter } from './SQLServerSchemaWriter';
import { SQLServerSnapshotReader } from './SQLServerSnapshotReader';

export const engine: Engine = {
   createClient: args => new SQLServerClient(args),
   createExporter: (client, tables, options) => new SQLServerExporter(client as SQLServerClient, tables, options),
   createImporter: async (client, options) => new SQLServerImporter(client as SQLServerClient, options),
   createSchemaReader: client => new SQLServerSchemaReader(client as SQLServerClient),
   createSnapshotReader: (client, options) => new SQLServerSnapshotReader(client as SQLServerClient, options),
   createSchemaWriter: options => new SQLServerSchemaWriter(options),
   getScriptSchema: async client => (await client.raw<antares.QueryResult<{ name: string }>>('SELECT SCHEMA_NAME() AS name')).rows[0]?.name ?? 'dbo',
   checkPolicies: (source, target, params) => checkPolicies(source as SQLServerClient, target as SQLServerClient, params)
};
