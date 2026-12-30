/** A connection borrowed for one query run. `release()` is idempotent. */
export interface ConnectionLease<C> {
   readonly connection: C;
   /** Borrowed from a pool, not the connection of a tab (which holds its session and transaction) */
   readonly pooled?: boolean;
   release (): void;
}

export function createLease<C> (connection: C, onRelease?: () => void, pooled = false): ConnectionLease<C> {
   let released = false;
   return {
      connection,
      pooled,
      release () {
         if (released) return;
         released = true;
         onRelease?.();
      }
   };
}

/**
 * Turns of the queries that ask the pool for other connections while they keep their own (`nest` and `details` of raw()
 * read the tables of the columns). If they took every connection, each one would wait forever for the others: one is
 * always left out of their reach.
 */
export class NestedLeases {
   private readonly _max: number;
   private readonly _waiting: (() => void)[] = [];
   private _held = 0;

   constructor (poolSize: number) {
      this._max = Math.max(poolSize - 1, 1);
   }

   async acquire<C> (borrow: () => Promise<ConnectionLease<C>>): Promise<ConnectionLease<C>> {
      if (this._held < this._max) this._held++;
      else await new Promise<void>(resolve => this._waiting.push(resolve)); // The turn of the one that ends

      try {
         const lease = await borrow();
         return createLease(lease.connection, () => {
            try {
               lease.release();
            }
            finally {
               this._end();
            }
         }, lease.pooled);
      }
      catch (err) {
         this._end();
         throw err;
      }
   }

   private _end () {
      const next = this._waiting.shift();
      if (next) next();
      else this._held--;
   }
}
