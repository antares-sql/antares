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
