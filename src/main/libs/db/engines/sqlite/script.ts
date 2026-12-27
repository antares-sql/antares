import type { ScriptEngine } from '../../EngineRegistry';
import { SQLiteDialect } from './SQLiteDialect';
import { SQLiteSchemaWriter } from './SQLiteSchemaWriter';

export const script: ScriptEngine = {
   createDialect: () => new SQLiteDialect(),
   createSchemaWriter: options => new SQLiteSchemaWriter(options)
};
