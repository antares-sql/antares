import * as antares from 'common/interfaces/antares';

import { buildClientParams } from '../db/core/connectionParams';
import { DatabaseClient } from '../db/core/contracts';
import { createClient } from '../db/EngineRegistry';
import { clientStructureReader } from './mcp/structureReader';

export interface AiConnectionTable { schema: string; name: string; type: 'table' | 'view' }

type ClientFactory = (conn: antares.ConnectionParams) => DatabaseClient | Promise<DatabaseClient>;

const spotClient: ClientFactory = conn => createClient({ uid: conn.uid, client: conn.client, params: buildClientParams(conn) });

/**
 * Tables and views of a connection, for the list of tables excluded from the AI agent.
 * Uses the open connection when there is one, otherwise connects just for this and disconnects.
 */
export async function listConnectionTables (
   conn: antares.ConnectionParams,
   connections: Record<string, DatabaseClient>,
   factory: ClientFactory = spotClient
): Promise<AiConnectionTable[]> {
   const open = connections[conn.uid];
   const client = open ?? await factory(conn);
   try {
      if (!open) await client.connect();
      const reader = clientStructureReader(client);
      const tables: AiConnectionTable[] = [];
      for (const schema of await reader.listSchemas()) {
         for (const table of await reader.listTables(schema))
            tables.push({ schema, name: table.name, type: table.type });
      }
      return tables;
   }
   finally {
      if (!open) client.destroy();
   }
}
