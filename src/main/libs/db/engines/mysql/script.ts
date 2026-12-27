import type { ScriptEngine } from '../../EngineRegistry';
import { MariaDBDialect, MySQLDialect } from './MySQLDialect';
import { MySQLSchemaWriter } from './MySQLSchemaWriter';

export const script: ScriptEngine = {
   createDialect: client => client === 'maria' ? new MariaDBDialect() : new MySQLDialect(),
   createSchemaWriter: options => new MySQLSchemaWriter(options)
};
