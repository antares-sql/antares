import customizations from 'common/customizations';
import { ClientCode, ConnectionParams } from 'common/interfaces/antares';
import { CopyTable, NewDatabaseFile } from 'common/interfaces/copy';
import { Customizations } from 'common/interfaces/customizations';
import { clientNames } from 'common/libs/clientNames';

import { NEW_SCHEMA } from './importTarget';

/** Destination of a copy: a schema of a connection, or a database file that the copy creates */
export interface CopyTarget {
   uid: string;
   schema: string;
   isNewSchema: boolean;
   /** `uid` is the one of the connection it could be saved with, the schema is chosen by the copy */
   newFile?: NewDatabaseFile;
}

/** Why a connection can't be the destination */
export type CopyObstacle = 'readOnly' | 'isSource';

export interface CopyConnection {
   value: string;
   label: string;
   client: string;
   icon: string;
   obstacle?: CopyObstacle;
   /** Not a connection: a new database file of this engine */
   newFile?: ClientCode;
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

/** A new file among the connections: not a valid uid */
export const newFileValue = (client: ClientCode) => `\0file:${client}`;

/** The engines whose database is a file a copy can create */
export function newFileOptions (source: Customizations, nameOf: (engine: string) => string): CopyConnection[] {
   return [...clientNames]
      .filter(([client]) => customizations[client].newDatabaseFile && (source.copyTo.includes(client) || customizations[client].conversion))
      .map(([client, engine]) => ({
         value: newFileValue(client),
         label: nameOf(engine),
         client: engine,
         icon: customizations[client].connectionIcon,
         newFile: client
      }));
}

/** In a database with schemas its name is the one of the file: with the same name as the schema, DuckDB confuses the two */
export function isNameOfSchema (source: Customizations, client: ClientCode, schema: string, file: string): boolean {
   if (!customizations[client].schemas) return false;
   const written = source.copyTo.includes(client) ? schema : 'main';
   return file.replace(/\.[^.]*$/, '').toLowerCase() === written.toLowerCase();
}

/** Schemas that every database has: their name says nothing */
const COMMON_SCHEMAS = ['main', 'public', 'dbo'];

/** Name proposed for a new database file, never the one of a file that is there: from the schema, or from its connection */
export function newFileName (client: ClientCode, from: { customizations: Customizations; schema: string; connection: string }, exists: (name: string) => boolean): string {
   const [extension] = customizations[client].newDatabaseFile;
   const isSchema = (name: string) => isNameOfSchema(from.customizations, client, from.schema, name);
   const isRefused = (name: string) => exists(name) || isSchema(name);
   const source = COMMON_SCHEMAS.includes(from.schema) || isSchema(`${from.schema}.${extension}`) ? from.connection : from.schema;
   // The database of the source can be a file: without its extension. No characters a file name can't have
   const base = source.replace(/\.(?:db|sqlite3?|duckdb|fdb)$/i, '').replace(/[<>:"/\\|?*\p{Cc}]+/gu, '_').replace(/[. ]+$/, '') || 'database';
   let name = `${base}.${extension}`;
   for (let i = 2; isRefused(name); i++) name = `${base}_${i}.${extension}`;
   return name;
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
