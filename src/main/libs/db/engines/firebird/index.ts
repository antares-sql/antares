import { FirebirdSQLClient } from '../../../clients/FirebirdSQLClient';
import FirebirdExporter from '../../../exporters/sql/FirebirdExporter';
import FirebirdImporter from '../../../importers/sql/FirebirdImporter';
import type { Engine } from '../../EngineRegistry';
import { FirebirdSchemaReader } from './FirebirdSchemaReader';
import { FirebirdSchemaWriter } from './FirebirdSchemaWriter';
import { FirebirdSnapshotReader } from './FirebirdSnapshotReader';
import { getSharedObjects } from './sharedObjects';

export const engine: Engine = {
   createClient: args => new FirebirdSQLClient(args),
   createExporter: (client, tables, options) => new FirebirdExporter(client as FirebirdSQLClient, tables, options),
   createImporter: async (client, options) => new FirebirdImporter(client as FirebirdSQLClient, options),
   createSchemaReader: client => new FirebirdSchemaReader(client as FirebirdSQLClient),
   createSnapshotReader: (client, options) => new FirebirdSnapshotReader(client as FirebirdSQLClient, options),
   createSchemaWriter: options => new FirebirdSchemaWriter(options),
   getSharedObjects: client => getSharedObjects(client as FirebirdSQLClient)
};
