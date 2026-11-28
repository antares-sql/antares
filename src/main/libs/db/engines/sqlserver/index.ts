import { SQLServerClient } from '../../../clients/SQLServerClient';
import type { EngineDefinition } from '../../EngineRegistry';

export const sqlserverEngine: EngineDefinition = {
   codes: ['mssql'],
   createClient: args => new SQLServerClient(args)
};
