import { SQLServerClient } from '../../../clients/SQLServerClient';
import SQLServerExporter from '../../../exporters/sql/SQLServerExporter';
import SQLServerImporter from '../../../importers/sql/SQLServerImporter';
import type { Engine } from '../../EngineRegistry';

export const engine: Engine = {
   createClient: args => new SQLServerClient(args),
   createExporter: (client, tables, options) => new SQLServerExporter(client as SQLServerClient, tables, options),
   createImporter: async (client, options) => new SQLServerImporter(client as SQLServerClient, options)
};
