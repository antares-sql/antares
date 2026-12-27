import type { ScriptEngine } from '../../EngineRegistry';
import { FirebirdDialect } from './FirebirdDialect';
import { FirebirdSchemaWriter } from './FirebirdSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new FirebirdDialect(),
   createSchemaWriter: options => new FirebirdSchemaWriter(options)
};
