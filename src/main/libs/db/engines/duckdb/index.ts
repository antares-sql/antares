import * as antares from 'common/interfaces/antares';

import { DuckDBClient } from '../../../clients/DuckDBClient';
import DuckDBExporter from '../../../exporters/sql/DuckDBExporter';
import DuckDBImporter from '../../../importers/sql/DuckDBImporter';
import type { Engine } from '../../EngineRegistry';
import { createDatabaseFile } from './DuckDBConnections';
import { DuckDBSchemaReader } from './DuckDBSchemaReader';
import { DuckDBSchemaWriter } from './DuckDBSchemaWriter';
import { DuckDBSnapshotReader } from './DuckDBSnapshotReader';
import { usesSequence } from './sequenceUse';

export const engine: Engine = {
   createClient: args => new DuckDBClient(args),
   createExporter: (client, tables, options) => new DuckDBExporter(client as DuckDBClient, tables, options),
   createImporter: async (client, options) => new DuckDBImporter(client as DuckDBClient, options),
   createSchemaReader: client => new DuckDBSchemaReader(client as DuckDBClient),
   createSnapshotReader: (client, options) => new DuckDBSnapshotReader(client as DuckDBClient, options),
   createSchemaWriter: options => new DuckDBSchemaWriter(options),
   getSharedObjects: async (client, schema) => {
      const { catalog, dialect } = client as DuckDBClient;
      const inSchema = `database_name = ${dialect.quoteString(catalog)} AND schema_name = ${dialect.quoteString(schema)}`;
      const { rows } = await client.raw<antares.QueryResult<{ name: string; definition: string }>>(
         `SELECT 'type ' || type_name AS name, labels::VARCHAR AS definition FROM duckdb_types() WHERE ${inSchema} AND NOT internal AND logical_type = 'ENUM'`
      );
      return Object.fromEntries(rows.map(({ name, definition }) => [name, definition]));
   },
   getSequenceUsers: async (client, schema) => {
      const { catalog, dialect } = client as DuckDBClient;
      const inSchema = `database_name = ${dialect.quoteString(catalog)} AND schema_name = ${dialect.quoteString(schema)}`;
      const { rows: sequences } = await client.raw<antares.QueryResult<{ name: string }>>(`SELECT sequence_name AS name FROM duckdb_sequences() WHERE ${inSchema} AND NOT temporary`);
      const { rows: defaults } = await client.raw<antares.QueryResult<{ table: string; value: string }>>(
         `SELECT table_name AS "table", column_default AS value FROM duckdb_columns() WHERE ${inSchema} AND NOT internal AND column_default LIKE '%nextval(%'`
      );
      return Object.fromEntries(sequences.map(({ name }) => [
         name,
         defaults.filter(({ value }) => usesSequence(value, name, dialect.quoteIdentifier(name))).map(({ table }) => table)
      ]));
   },
   createDatabaseFile
};
