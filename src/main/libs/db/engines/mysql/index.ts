import { MySQLClient } from '../../../clients/MySQLClient';
import MysqlExporter from '../../../exporters/sql/MysqlExporter';
import MySQLImporter from '../../../importers/sql/MySQLImporter';
import type { Engine } from '../../EngineRegistry';
import { MySQLSchemaReader } from './MySQLSchemaReader';
import { MySQLSchemaWriter } from './MySQLSchemaWriter';
import { MySQLSnapshotReader } from './MySQLSnapshotReader';

export const engine: Engine = {
   createClient: args => new MySQLClient(args),
   createExporter: (client, tables, options) => new MysqlExporter(client as MySQLClient, tables, options),
   createImporter: async (client, options) => new MySQLImporter(client as MySQLClient, options),
   createSchemaReader: client => new MySQLSchemaReader(client as MySQLClient),
   createSnapshotReader: (client, options) => new MySQLSnapshotReader(client as MySQLClient, options),
   createSchemaWriter: options => new MySQLSchemaWriter(options)
};
