import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { CopyTable } from 'common/interfaces/copy';
import { clientNames } from 'common/libs/clientNames';

import { NEW_SCHEMA } from './importTarget';

/** Destination of a copy: a schema of a connection */
export interface CopyTarget {
   uid: string;
   schema: string;
   isNewSchema: boolean;
}

/** Why a connection can't be the destination */
export type CopyObstacle = 'readOnly' | 'isSource';

export interface CopyConnection {
   value: string;
   label: string;
   client: string;
   icon: string;
   obstacle?: CopyObstacle;
}

type Connection = Pick<ConnectionParams, 'uid' | 'client' | 'readonly'>;

function obstacleOf (connection: Connection, source: Connection): CopyObstacle | undefined {
   if (connection.uid === source.uid && !customizations[source.client].schemas) return 'isSource'; // It has nowhere else to go
   return connection.readonly ? 'readOnly' : undefined;
}

/** The saved connections by name, the ones that can't be the destination last with the reason */
export function copyConnections (connections: Connection[], source: Connection, nameOf: (uid: string) => string): CopyConnection[] {
   return connections
      .map(connection => {
         const obstacle = obstacleOf(connection, source);
         return {
            value: connection.uid,
            label: nameOf(connection.uid) || connection.uid,
            client: clientNames.get(connection.client) ?? connection.client,
            icon: customizations[connection.client]?.connectionIcon,
            ...(obstacle ? { obstacle } : {})
         };
      })
      .sort((a, b) => Number(!!a.obstacle) - Number(!!b.obstacle) || a.label.localeCompare(b.label));
}

/** Schema proposed in a connection: the one with the same name, or a new one. The name is always free, for a new one */
export function proposedSchema (schemas: string[], source: string, isSameConnection: boolean): { selected: string; name: string } {
   const isTaken = schemas.includes(source);
   if (!isSameConnection && !isTaken) return { selected: NEW_SCHEMA, name: source };

   let name = `${source}_copy`;
   for (let i = 2; schemas.includes(name); i++) name = `${source}_copy_${i}`;
   return { selected: isSameConnection ? NEW_SCHEMA : source, name };
}

type Selected = CopyTable & { includeDropStatement: boolean };

/**
 * Rows go only in the table created with them: choosing the content chooses the structure, and the opposite.
 * `withDrop`: the same for the DROP of a table, where it's not written alone
 */
export function withStructure (table: Selected, changed: keyof Selected, withDrop = false) {
   if (changed === 'includeStructure' && !table.includeStructure) table.includeContent = false;
   else if (table.includeContent || (withDrop && changed === 'includeDropStatement' && table.includeDropStatement)) table.includeStructure = true;
   if (withDrop && !table.includeStructure) table.includeDropStatement = false;
}
