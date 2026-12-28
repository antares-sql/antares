import type { Readable } from 'stream';

import * as antares from './antares';

export interface ImportOptions {
   uid: string;
   /** Current schema when the import starts, empty for the default one of the connection */
   schema: string;
   /**
    * - `schema`: the script stays in `schema`: changes to the `skipSchemas` are left out, any other one stops the import
    * - `file`: the script runs as it is
    */
   destination: 'schema' | 'file';
   /** Schemas the file sets, left out to stay in `schema` */
   skipSchemas?: string[];
   /** Schemas the file writes in with qualified names, known by the user */
   writtenSchemas?: string[];
   type: antares.ClientCode;
   /** SQL file, also compressed (gzip or zip) */
   file?: string;
   /** The file to import of a zip archive with more than one */
   entry?: string;
   /** Only for a copy from another connection: the first error stops the script, and what it created is removed */
   copy?: {
      /** The script, in place of the file */
      input: Readable;
      /** Types, sequences... already there before the copy, by type and name (`sequence orders_seq`): never removed */
      existingObjects: string[];
   };
}

export interface ImportState {
   fileSize?: number;
   readPosition?: number;
   percentage?: number;
   queryCount?: number;
   op?: string;
}

/** Schemas named by an SQL file */
export interface ScriptSchemas {
   schemas: string[];
   /**
    * Where the file can be imported:
    * - `any`: it names no schema
    * - `replaceable`: it sets its schema, that can be left out to use another one
    * - `fixed`: only in its schemas, they are in the names of the objects or more than one
    * - `partial`: in any schema, but some objects have the name of theirs
    */
   choice: 'any' | 'replaceable' | 'fixed' | 'partial';
   /** The ones it creates */
   creates?: string[];
   /** Databases it works in, where a connection can reach several (SQL Server, DuckDB) */
   databases: string[];
}

export interface ScriptFileSchemas extends ScriptSchemas {
   /** SQL files of a zip archive: with more than one the user chooses, before that nothing is known of the schemas */
   entries: string[];
}
