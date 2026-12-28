import type { ScriptEngine } from '../../EngineRegistry';
import { DuckDBDialect } from './DuckDBDialect';
import { DuckDBMigrationWriter } from './DuckDBMigrationWriter';
import { DuckDBSchemaWriter } from './DuckDBSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new DuckDBDialect(),
   createSchemaWriter: options => new DuckDBSchemaWriter(options),
   createMigrationWriter: input => new DuckDBMigrationWriter(input)
};
