import { DuckDBClient } from '../../../clients/DuckDBClient';
import DuckDBExporter from '../../../exporters/sql/DuckDBExporter';
import DuckDBImporter from '../../../importers/sql/DuckDBImporter';
import type { EngineDefinition } from '../../EngineRegistry';

export const duckdbEngine: EngineDefinition = {
   codes: ['duckdb'],
   createClient: args => new DuckDBClient(args),
   createExporter: (client, tables, options) => new DuckDBExporter(client as DuckDBClient, tables, options),
   createImporter: async (client, options) => new DuckDBImporter(client as DuckDBClient, options),
   transfersInMain: true
};
