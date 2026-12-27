import type { ScriptEngine } from '../../EngineRegistry';
import { PostgreSQLDialect } from './PostgreSQLDialect';
import { PostgreSQLSchemaWriter } from './PostgreSQLSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new PostgreSQLDialect(),
   createSchemaWriter: options => new PostgreSQLSchemaWriter(options)
};
