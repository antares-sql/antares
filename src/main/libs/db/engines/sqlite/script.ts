import type { ScriptEngine } from '../../EngineRegistry';
import { SQLiteDialect } from './SQLiteDialect';
import { SQLiteMigrationWriter } from './SQLiteMigrationWriter';
import { SQLiteRowCheckWriter } from './SQLiteRowCheckWriter';
import { SQLiteSchemaWriter } from './SQLiteSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new SQLiteDialect(),
   createSchemaWriter: options => new SQLiteSchemaWriter(options),
   createMigrationWriter: input => new SQLiteMigrationWriter(input),
   createRowCheckWriter: input => new SQLiteRowCheckWriter(input)
};
