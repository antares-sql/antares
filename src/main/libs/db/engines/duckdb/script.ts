import type { ScriptEngine } from '../../EngineRegistry';
import { DuckDBDialect } from './DuckDBDialect';
import { DuckDBMigrationWriter } from './DuckDBMigrationWriter';
import { DuckDBRowCheckWriter } from './DuckDBRowCheckWriter';
import { DuckDBSchemaWriter } from './DuckDBSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new DuckDBDialect(),
   createSchemaWriter: options => new DuckDBSchemaWriter(options),
   createMigrationWriter: input => new DuckDBMigrationWriter(input),
   createRowCheckWriter: input => new DuckDBRowCheckWriter(input)
};
