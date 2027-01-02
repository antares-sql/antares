import Database = require('better-sqlite3');
import firebird = require('node-firebird');
import { getTestDatabases } from 'common/libs/testConnections';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { createClient } from '../../helpers/loadedEngines';
import { getTestEngines } from './engines';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

export interface Place { client: Client; schema: string; reset: () => Promise<void>; close: () => Promise<void> }

const temporary = (name: string, extension: string) => path.join(os.tmpdir(), `antares-${name}-${process.pid}.${extension}`);

/** An empty schema for the test: a file (or a database) where there are no schemas */
export async function openPlace (engine: ReturnType<typeof getTestEngines>[number], name: string): Promise<Place> {
   if (engine.name === 'sqlite') {
      const databasePath = temporary(name, 'db');
      const place: Place = {
         client: null,
         schema: 'main',
         reset: async () => {
            await place.client?.destroy();
            fs.rmSync(databasePath, { force: true });
            new Database(databasePath).close();
            place.client = createClient({ client: 'sqlite', uid: name, params: { databasePath, readonly: false } as never });
            await place.client.connect();
         },
         close: async () => {
            await place.client?.destroy();
            fs.rmSync(databasePath, { force: true });
         }
      };
      return place;
   }
   if (engine.name === 'firebird') {
      const { host, port, user, password } = getTestDatabases().firebird;
      const params = { host, port, user, password, database: `/var/lib/firebird/data/${name}.fdb` };
      const drop = () => new Promise<void>(resolve => {
         firebird.attach(params, (err, db) => err ? resolve() : db.drop(() => resolve()));
      });
      const place: Place = {
         client: null,
         schema: `${name}.fdb`,
         reset: async () => {
            await place.client?.destroy();
            await drop();
            await new Promise<void>((resolve, reject) => firebird.create(params, (err, db) => err ? reject(err) : db.detach(() => resolve())));
            place.client = createClient({ client: 'firebird', uid: name, params: params as never, poolSize: 1 });
            await place.client.connect();
            await place.client.loadServerVersion();
         },
         close: async () => {
            await place.client?.destroy();
            await drop();
         }
      };
      return place;
   }

   const client: Client = await engine.connect();
   await client.loadServerVersion();
   const drop = async () => {
      const structure = await client.getStructure(new Set());
      if (structure.some((item: { name: string }) => item.name === name)) {
         if (engine.name === 'mssql') await emptySqlServer(client, name);
         await client.dropSchema({ database: name });
      }
   };
   return {
      client,
      schema: name,
      reset: async () => {
         await drop();
         await client.createSchema({ name });
      },
      close: async () => {
         await drop();
         await client.destroy();
      }
   };
}

async function emptySqlServer (client: Client, schema: string) {
   const objects = `SELECT o.type, QUOTENAME(s.name) + '.' + QUOTENAME(o.name) AS name, OBJECT_NAME(o.parent_object_id) AS parent
      FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id WHERE s.name = '${schema}'`;
   const { rows } = await client.raw(objects);
   const of = (types: string[]) => rows.filter((row: { type: string }) => types.includes(row.type.trim()));
   for (const { name } of of(['SP'])) await client.raw(`DROP SECURITY POLICY ${name}`);
   for (const { name, parent } of of(['F'])) await client.raw(`ALTER TABLE [${schema}].[${parent}] DROP CONSTRAINT ${name.split('.')[1]}`);
   for (const { name } of of(['V'])) await client.raw(`DROP VIEW ${name}`);
   for (const { name } of of(['P'])) await client.raw(`DROP PROCEDURE ${name}`);
   for (const { name } of of(['U'])) await client.raw(`DROP TABLE ${name}`);
   for (const { name } of of(['FN', 'IF', 'TF'])) await client.raw(`DROP FUNCTION ${name}`);
   for (const { name } of of(['SO'])) await client.raw(`DROP SEQUENCE ${name}`);
   for (const { name } of of(['SN'])) await client.raw(`DROP SYNONYM ${name}`);
   const { rows: types } = await client.raw(`SELECT QUOTENAME(name) AS name FROM sys.types WHERE is_user_defined = 1 AND SCHEMA_NAME(schema_id) = '${schema}'`);
   for (const { name } of types) await client.raw(`DROP TYPE [${schema}].${name}`);
}
