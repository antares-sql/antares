import type { ScriptEngine } from '../../EngineRegistry';
import { PostgreSQLDialect } from './PostgreSQLDialect';
import { PostgreSQLMigrationWriter } from './PostgreSQLMigrationWriter';
import { PostgreSQLSchemaWriter } from './PostgreSQLSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new PostgreSQLDialect(),
   createSchemaWriter: options => new PostgreSQLSchemaWriter(options),
   createMigrationWriter: input => new PostgreSQLMigrationWriter(input)
};
