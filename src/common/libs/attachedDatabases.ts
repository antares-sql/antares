import { ConnectionParams } from 'common/interfaces/antares';
import { AttachDatabaseParams, AttachedDatabase, AttachedSource } from 'common/interfaces/attachedDatabases';
import { Customizations } from 'common/interfaces/customizations';
import { fileName, isMemoryDatabase } from 'common/libs/fileDatabases';

/** Setting that prevents a connection from being attached: the engine reaches the server on its own, with the credentials saved */
export const attachObstacle = ({ ssh, ask, connString }: ConnectionParams) => {
   if (ssh) return 'sshTunnel';
   if (ask) return 'askCredentials';
   return connString ? 'connectionString' : null;
};

export const canBeAttached = (connection: ConnectionParams) =>
   !attachObstacle(connection) && !isMemoryDatabase(connection.databasePath);

/** Saved connections whose engine can be attached to the connected one */
export const attachableConnections = ({ attachDatabases }: Pick<Customizations, 'attachDatabases'>, connections: ConnectionParams[], uid: string) =>
   connections.filter(connection => connection.uid !== uid && !isMemoryDatabase(connection.databasePath) && !!attachDatabases?.includes(connection.client));

/** What to attach: null if its connection was deleted or can't be attached anymore */
export function resolveAttachedSource (source: AttachedSource, connections: ConnectionParams[]): AttachDatabaseParams | null {
   if (!source.connection) return source.file ? { name: source.name, file: source.file } : null;

   const connection = connections.find(({ uid }) => uid === source.connection);
   if (!connection || !canBeAttached(connection)) return null;
   return connection.databasePath
      ? { name: source.name, file: connection.databasePath }
      : { name: source.name, connection };
}

/** Name to propose for a database: short to write in the queries, so without characters that need quotes */
export function attachedNameOf (label: string, taken: string[]) {
   const base = fileName(label)
      .replace(/\.(duckdb|ddb|db|db3|sqlite|sqlite3)$/i, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_]+/gu, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/^(?=\d)/, 'db_') || 'db';
   const isTaken = (name: string) => taken.some(other => other.toLowerCase() === name);

   let name = base;
   for (let i = 2; isTaken(name); i++) name = `${base}_${i}`;
   return name;
}

interface SchemaOfDatabase { name: string; attached?: AttachedDatabase }

/** Names a new attached database can't have: the connected one is named as its file */
export const takenNames = (databasePath: string, structure: SchemaOfDatabase[], attached: { name: string }[]) =>
   ['main', 'temp', 'system', isMemoryDatabase(databasePath) ? 'memory' : fileName(databasePath ?? '').replace(/\.[^.]*$/, ''), ...structure.filter(schema => !schema.attached).map(schema => schema.name), ...attached.map(({ name }) => name)];

/** Databases attached before and not anymore: detached by a statement, or because they couldn't be reached */
export function lostDatabases (before: SchemaOfDatabase[], after: SchemaOfDatabase[]): string[] {
   const namesOf = (structure: SchemaOfDatabase[]) => new Set(structure.flatMap(({ attached }) => attached ? [attached.name] : []));
   const now = namesOf(after);
   return [...namesOf(before)].filter(name => !now.has(name));
}
