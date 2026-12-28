import type { ScriptEngine } from '../../EngineRegistry';
import { FirebirdDialect } from './FirebirdDialect';
import { FirebirdMigrationWriter } from './FirebirdMigrationWriter';
import { FirebirdRowCheckWriter } from './FirebirdRowCheckWriter';
import { FirebirdSchemaWriter } from './FirebirdSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new FirebirdDialect(),
   createSchemaWriter: options => new FirebirdSchemaWriter(options),
   createMigrationWriter: input => new FirebirdMigrationWriter(input),
   createRowCheckWriter: input => new FirebirdRowCheckWriter(input)
};
