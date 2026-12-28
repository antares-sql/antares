import type { ScriptEngine } from '../../EngineRegistry';
import { PostgreSQLDialect } from './PostgreSQLDialect';
import { PostgreSQLMigrationWriter } from './PostgreSQLMigrationWriter';
import { PostgreSQLRowCheckWriter } from './PostgreSQLRowCheckWriter';
import { PostgreSQLSchemaWriter } from './PostgreSQLSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new PostgreSQLDialect(),
   createSchemaWriter: options => new PostgreSQLSchemaWriter(options),
   createMigrationWriter: input => new PostgreSQLMigrationWriter(input),
   createRowCheckWriter: input => new PostgreSQLRowCheckWriter(input)
};
