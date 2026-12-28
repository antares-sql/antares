import type { ScriptEngine } from '../../EngineRegistry';
import { FirebirdDialect } from './FirebirdDialect';
import { FirebirdMigrationWriter } from './FirebirdMigrationWriter';
import { FirebirdSchemaWriter } from './FirebirdSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new FirebirdDialect(),
   createSchemaWriter: options => new FirebirdSchemaWriter(options),
   createMigrationWriter: input => new FirebirdMigrationWriter(input)
};
