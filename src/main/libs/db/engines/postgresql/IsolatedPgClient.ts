import * as pg from 'pg';

/** Takes the PG* variables away and returns how to put them back: the programs the app starts can need them */
function hidePgVariables () {
   const variables = Object.entries(process.env).filter(([name]) => /^PG/i.test(name));
   for (const [name] of variables) delete process.env[name];
   return () => Object.assign(process.env, Object.fromEntries(variables));
}

/**
 * Client that connects only with what the connection says. The driver takes every parameter without a value from the
 * variables of psql (PGHOST, PGPASSWORD, PGOPTIONS...), and reads them only while the client is created.
 */
export class IsolatedPgClient extends pg.Client {
   constructor (config?: pg.ClientConfig) {
      const restore = hidePgVariables();
      try {
         super(config);
      }
      finally {
         restore();
      }
   }
}
