import type { ScriptEngine } from '../../EngineRegistry';
import { SQLServerDialect } from './SQLServerDialect';
import { SQLServerMigrationWriter } from './SQLServerMigrationWriter';
import { SQLServerSchemaWriter } from './SQLServerSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new SQLServerDialect(),
   createSchemaWriter: options => new SQLServerSchemaWriter(options),
   createMigrationWriter: input => new SQLServerMigrationWriter(input)
};
