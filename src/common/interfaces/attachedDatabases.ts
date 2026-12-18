import { ConnectionParams } from './antares';

/** A database the user attached to a connection: attached again every time it connects */
export interface AttachedSource {
   /** Name to use in the queries */
   name: string;
   /** Database file */
   file?: string;
   /** Or uid of the saved connection to the server */
   connection?: string;
}

export interface AttachDatabaseParams {
   name: string;
   file?: string;
   connection?: ConnectionParams;
}

/** A database attached to the connected one, by Antares or by a statement of the user */
export interface AttachedDatabase {
   name: string;
   /** Type for the engine, e.g. `postgres` */
   type: string;
   /** Database file, when it's in one */
   file?: string;
}
