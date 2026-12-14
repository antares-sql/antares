import { afterEach, describe, expect, it, vi } from 'vitest';

import { AiTabRequest } from '../../../src/common/interfaces/ai';
import { createTabBridge } from '../../../src/main/libs/ai/tabBridge';

const setup = (timeoutMs?: number) => {
   const sent: AiTabRequest[] = [];
   const bridge = createTabBridge(req => sent.push(req), timeoutMs);
   return { sent, bridge };
};

afterEach(() => {
   vi.useRealTimers();
});

describe('AI tab bridge', () => {
   it('resolves with the renderer result', async () => {
      const { sent, bridge } = setup();
      const pending = bridge.request('w1', { action: 'open', sql: 'SELECT 1', title: 'Q' });
      expect(sent[0]).toMatchObject({ workspaceUid: 'w1', request: { action: 'open', sql: 'SELECT 1' } });
      bridge.respond({ requestId: sent[0].requestId, ok: true, result: { tabId: 't1' } });
      expect(await pending).toEqual({ tabId: 't1' });
   });

   it('rejects with the renderer error', async () => {
      const { sent, bridge } = setup();
      const pending = bridge.request('w1', { action: 'result', tabUid: 'x' });
      bridge.respond({ requestId: sent[0].requestId, ok: false, error: 'Tab not found' });
      await expect(pending).rejects.toThrow('Tab not found');
   });

   it('times out', async () => {
      vi.useFakeTimers();
      const { bridge } = setup(1000);
      const pending = bridge.request('w1', { action: 'result', tabUid: 'x' });
      const check = expect(pending).rejects.toThrow('Antares did not answer in time: the workspace may be closed.');
      await vi.advanceTimersByTimeAsync(1001);
      await check;
   });

   it('ignores unknown responses', () => {
      const { bridge } = setup();
      expect(() => bridge.respond({ requestId: 'nope', ok: true, result: null })).not.toThrow();
   });

   it('cancelAll rejects pending requests of that workspace only', async () => {
      const { sent, bridge } = setup();
      const a = bridge.request('w1', { action: 'result', tabUid: 'x' });
      const b = bridge.request('w2', { action: 'result', tabUid: 'y' });
      bridge.cancelAll('w1');
      await expect(a).rejects.toThrow();
      bridge.respond({ requestId: sent[1].requestId, ok: true, result: 'ok' });
      expect(await b).toBe('ok');
   });
});
