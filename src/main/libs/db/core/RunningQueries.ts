import { ConnectionLease } from './ConnectionLease';

/** A query run of a tab, on the server connection `id` */
interface Run {
   id: number;
}

/**
 * Queries running in the tabs, for the engines that cancel them with a command sent through another connection.
 * That command stops whatever the connection is running when it arrives: sent or received late, it would stop
 * the next query (or the commit) of the tab.
 */
export class RunningQueries {
   private readonly _runs = new Map<string, Run>();
   /** Cancel commands sent and not yet answered, by the connection they stop */
   private readonly _cancelling = new Map<number, Set<Promise<unknown>>>();

   /** Registers a run; the returned function ends it */
   start (tabUid: string, id: number): () => void {
      const run: Run = { id };
      this._runs.set(tabUid, run);
      return () => {
         if (this._runs.get(tabUid) === run) this._runs.delete(tabUid);
      };
   }

   /** Cancels the query running in the tab, unless it ends before there is a connection to send the command with */
   async cancel<C> (tabUid: string, acquire: () => Promise<ConnectionLease<C>>, send: (connection: C, id: number) => Promise<unknown>) {
      const run = this._runs.get(tabUid);
      if (!run) return;

      const lease = await acquire();
      try {
         if (this._runs.get(tabUid) !== run) return;

         const sent = send(lease.connection, run.id);
         const pending = this._cancelling.get(run.id) ?? new Set();
         this._cancelling.set(run.id, pending.add(sent));
         try {
            await sent;
         }
         finally {
            pending.delete(sent);
            if (!pending.size) this._cancelling.delete(run.id);
         }
      }
      finally {
         lease.release();
      }
   }

   /** Resolves when no cancel command is on its way to the connection: only then it can run something else */
   async settled (id: number) {
      while (this._cancelling.has(id))
         await Promise.allSettled(this._cancelling.get(id));
   }
}
