import type { ScriptEngine } from '../../EngineRegistry';
import { SQLServerDialect } from './SQLServerDialect';
import { SQLServerMigrationWriter } from './SQLServerMigrationWriter';
import { SQLServerRowCheckWriter } from './SQLServerRowCheckWriter';
import { SQLServerSchemaWriter } from './SQLServerSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new SQLServerDialect(),
   createSchemaWriter: options => new SQLServerSchemaWriter(options),
   createMigrationWriter: input => new SQLServerMigrationWriter(input),
   createRowCheckWriter: input => new SQLServerRowCheckWriter(input)
};
