import { writeFile } from 'fs/promises';

import { SQLiteClient } from '../../../clients/SQLiteClient';
import SQLiteExporter from '../../../exporters/sql/SQLiteExporter';
import SQLiteImporter from '../../../importers/sql/SQLiteImporter';
import type { Engine } from '../../EngineRegistry';
import { SQLiteSchemaReader } from './SQLiteSchemaReader';
import { SQLiteSchemaWriter } from './SQLiteSchemaWriter';
import { SQLiteSnapshotReader } from './SQLiteSnapshotReader';

export const engine: Engine = {
   createClient: args => new SQLiteClient(args),
   createExporter: (client, tables, options) => new SQLiteExporter(client as SQLiteClient, tables, options),
   createImporter: async (client, options) => new SQLiteImporter(client as SQLiteClient, options),
   createSchemaReader: client => new SQLiteSchemaReader(client as SQLiteClient),
   createSnapshotReader: (client, options) => new SQLiteSnapshotReader(client as SQLiteClient, options),
   createSchemaWriter: options => new SQLiteSchemaWriter(options),
   // An empty file is a valid empty database
   createDatabaseFile: databasePath => writeFile(databasePath, '', { flag: 'wx' })
};
