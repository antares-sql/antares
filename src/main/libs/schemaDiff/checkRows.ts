import { QueryResult } from 'common/interfaces/antares';
import { CheckRowsParams, DataChecks } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';

import { DatabaseClient, hasCapability } from '../db/core/contracts';
import { RowCheck } from '../db/core/RowCheckWriter';
import { loadScriptEngine } from '../db/EngineRegistry';

export interface CheckRowsOptions {
   /** Id of the queries, to cancel them */
   tabUid: string;
   signal?: AbortSignal;
   onProgress?: (done: number, total: number) => void;
}

type Step = () => Promise<void>;

/** Counted with the others of the same rows */
type RowsWhere = RowCheck & { from: string; condition?: string };

/** Counts the rows of the destination that each risky difference is about. It only reads, and the values stay in the server */
export async function checkRows (client: DatabaseClient, { snapshots: { source, target }, options, renames }: Pick<CheckRowsParams, 'snapshots' | 'options' | 'renames'>, { tabUid, signal, onProgress }: CheckRowsOptions): Promise<DataChecks> {
   if (!client) throw new Error('The connection of the destination must be open');
   const { createRowCheckWriter } = await loadScriptEngine(client._client);
   const writer = createRowCheckWriter({ source, target, diff: compareSchemas(source, target, options, renames), renames, dialect: client.dialect });
   const { checks } = writer;

   const query = async (sql: string): Promise<Record<string, unknown>> => {
      // Where the driver holds the process, this is when it can be stopped
      await new Promise(resolve => setImmediate(resolve));
      signal?.throwIfAborted();
      // Not in a transaction: an error of a count would stop the next ones
      const { rows } = await client.raw<QueryResult<Record<string, unknown>>>(sql, { split: false, tabUid });
      signal?.throwIfAborted();
      return rows[0];
   };
   const counts = new Map<RowCheck, number | null>();
   /** A count that fails is unknown: the reason can have a value in it. But the table must be there */
   const tryCount = async (check: RowCheck, sql: string, name: string) => {
      try {
         counts.set(check, Number((await query(sql))[name] ?? 0));
      }
      catch {
         signal?.throwIfAborted();
         await query(check.probe);
         counts.set(check, null);
      }
   };

   const steps: Step[] = [];
   const byRows = new Map<string, RowsWhere[]>();
   for (const check of checks) {
      if ('rows' in check) counts.set(check, check.rows);
      else if ('sql' in check) steps.push(() => tryCount(check, check.sql, 'total'));
      else byRows.set(check.from, [...byRows.get(check.from) ?? [], check]);
   }
   for (const [from, group] of byRows) {
      steps.unshift(async () => {
         try {
            const row = await query(writer.countTogether(from, group.map(({ condition }) => condition)));
            group.forEach((check, i) => counts.set(check, Number(row[`c${i}`] ?? 0)));
         }
         catch {
            signal?.throwIfAborted();
            for (const check of group) await tryCount(check, writer.countTogether(from, [check.condition]), 'c0');
         }
      });
   }

   const stop = () => {
      if (hasCapability(client, 'cancelQueries')) Promise.resolve(client.killTabQuery(tabUid)).catch((): null => null);
   };
   signal?.addEventListener('abort', stop);
   try {
      signal?.throwIfAborted();
      for (const [i, step] of steps.entries()) {
         await step();
         onProgress?.(i + 1, steps.length);
      }
   }
   finally {
      signal?.removeEventListener('abort', stop);
      await client.destroyConnectionToCommit(tabUid);
   }

   const result: DataChecks = {};
   for (const check of checks) {
      const { key, reason, isTolerated } = check;
      (result[key] ??= []).push({ reason, rows: counts.get(check), ...(isTolerated ? { isTolerated } : {}) });
   }
   return result;
}
