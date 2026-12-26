import { describe, expect, it, vi } from 'vitest';

import { createLease } from '../../../src/main/libs/db/core/ConnectionLease';
import { RunningQueries } from '../../../src/main/libs/db/core/RunningQueries';

const deferred = <T = void>() => {
   let resolve: (value: T) => void;
   let reject: (err: Error) => void;
   const promise = new Promise<T>((_resolve, _reject) => {
      resolve = _resolve;
      reject = _reject;
   });
   return { promise, resolve, reject };
};
const turn = () => new Promise(resolve => setImmediate(resolve));

describe('RunningQueries', () => {
   it('sends the cancel of a running query and gives the connection back', async () => {
      const queries = new RunningQueries();
      const release = vi.fn();
      const send = vi.fn(async () => undefined);
      queries.start('tab', 7);
      await queries.cancel('tab', async () => createLease('other', release), send);
      expect(send).toHaveBeenCalledWith('other', 7);
      expect(release).toHaveBeenCalledOnce();
   });

   it('borrows no connection when nothing runs in the tab', async () => {
      const queries = new RunningQueries();
      const acquire = vi.fn();
      queries.start('tab', 7)();
      await queries.cancel('tab', acquire, vi.fn());
      expect(acquire).not.toHaveBeenCalled();
   });

   it('sends nothing if the query ended while waiting for a connection, even with another one on the same connection', async () => {
      const queries = new RunningQueries();
      const waiting = deferred();
      const release = vi.fn();
      const send = vi.fn();
      const end = queries.start('tab', 7);
      const cancelling = queries.cancel('tab', async () => {
         await waiting.promise;
         return createLease('other', release);
      }, send);
      end();
      queries.start('tab', 7);
      waiting.resolve();
      await cancelling;
      expect(send).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
   });

   it('a connection is settled only after the cancels sent to it are answered, failed ones too', async () => {
      const queries = new RunningQueries();
      const answers = [deferred<unknown>(), deferred<unknown>()];
      const end = queries.start('tab', 7);
      const cancels = answers.map(({ promise }) => queries.cancel('tab', async () => createLease('other'), () => promise).catch((): null => null));
      await turn();
      end();

      let isSettled = false;
      const settled = queries.settled(7).then(() => {
         isSettled = true;
      });
      await queries.settled(8); // Other connections don't wait
      answers[0].resolve(null);
      await turn();
      expect(isSettled).toBe(false);
      answers[1].reject(new Error('Unknown thread id'));
      await settled;
      await Promise.all(cancels);
      expect(isSettled).toBe(true);
   });

   it('the end of a run does not forget a newer one of the same tab', async () => {
      const queries = new RunningQueries();
      const send = vi.fn(async () => undefined);
      const endFirst = queries.start('tab', 7);
      queries.start('tab', 9);
      endFirst();
      await queries.cancel('tab', async () => createLease('other'), send);
      expect(send).toHaveBeenCalledWith('other', 9);
   });
});
