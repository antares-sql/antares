import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { copyText } from '../../../src/renderer/libs/copyText';
import { useConsoleStore } from '../../../src/renderer/stores/console';
import { useNotificationsStore } from '../../../src/renderer/stores/notifications';

vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }));
vi.mock('@/libs/a11y/announce', () => ({ announce: vi.fn() }));
vi.mock('../../../src/renderer/stores/console', () => {
   const putLog = vi.fn();
   return { useConsoleStore: () => ({ putLog }) };
});

const writeText = vi.fn();
const shown = () => useNotificationsStore().notifications.map(({ status, message }) => ({ status, message }));

describe('copyText', () => {
   beforeEach(() => {
      setActivePinia(createPinia());
      writeText.mockReset().mockResolvedValue(undefined);
      vi.stubGlobal('navigator', { clipboard: { writeText } });
      vi.mocked(useConsoleStore().putLog).mockClear();
   });
   afterEach(() => vi.unstubAllGlobals());

   it('says that the text is copied, without a line in the console', async () => {
      await copyText('a');
      expect(writeText).toHaveBeenCalledWith('a');
      expect(shown()).toEqual([{ status: 'success', message: 'general.copiedToClipboard' }]);
      expect(useConsoleStore().putLog).not.toHaveBeenCalled();
   });

   it('replaces the notification of the previous copy, not the others', async () => {
      useNotificationsStore().addNotification({ status: 'success', message: 'saved' });
      await copyText('a');
      await copyText('b', '3 values copied');
      expect(shown()).toEqual([{ status: 'success', message: '3 values copied' }, { status: 'success', message: 'saved' }]);
   });

   it('tells when the copy fails', async () => {
      writeText.mockRejectedValue(new Error('Document is not focused'));
      await copyText('a');
      expect(shown()).toEqual([{ status: 'error', message: 'Error: Document is not focused' }]);
   });
});
