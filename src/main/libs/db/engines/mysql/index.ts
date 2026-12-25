import { MySQLClient } from '../../../clients/MySQLClient';
import MysqlExporter from '../../../exporters/sql/MysqlExporter';
import MySQLImporter from '../../../importers/sql/MySQLImporter';
import type { Engine } from '../../EngineRegistry';

export const engine: Engine = {
   createClient: args => new MySQLClient(args),
   createExporter: (client, tables, options) => new MysqlExporter(client as MySQLClient, tables, options),
   createImporter: async (client, options) => new MySQLImporter(client as MySQLClient, options)
};
