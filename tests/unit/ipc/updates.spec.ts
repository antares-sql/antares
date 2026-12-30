import { EventEmitter } from 'events';
import { IpcMainLike } from 'src/main/ipc-handlers/handle';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { updater } = vi.hoisted(() => ({
   updater: { current: undefined as unknown }
}));

vi.mock('electron', () => ({ ipcMain: {} }));
vi.mock('electron-log/main', () => ({ transports: { file: {} } }));
vi.mock('electron-store', () => ({
   default: class {
      get (_key: string, fallback: unknown) {
         return fallback;
      }
   }
}));
vi.mock('electron-updater', () => ({
   get autoUpdater () {
      return updater.current;
   }
}));

const originalPlatform = process.platform;
const originalAppImage = process.env.APPIMAGE;

/** Like the one of electron-updater: a new version is downloaded at once when `autoDownload` is on */
class FakeUpdater extends EventEmitter {
   autoDownload = true;
   newVersion = true;
   offline = false;
   downloadUpdate = vi.fn();

   checkForUpdates = vi.fn(async () => {
      this.emit('checking-for-update');
      if (this.offline) throw new Error('net::ERR_INTERNET_DISCONNECTED');
      this.emit(this.newVersion ? 'update-available' : 'update-not-available');
      if (this.newVersion && this.autoDownload) this.downloadUpdate();
   });

   checkForUpdatesAndNotify = vi.fn(() => this.checkForUpdates());
}

describe('check for updates', () => {
   let fake: FakeUpdater;

   beforeEach(() => {
      vi.resetModules();
      fake = new FakeUpdater();
      updater.current = fake;
   });

   afterEach(() => {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
      if (originalAppImage === undefined) delete process.env.APPIMAGE;
      else process.env.APPIMAGE = originalAppImage;
   });

   /** Channels sent to the window by a check on a platform */
   const check = async (platform: NodeJS.Platform) => {
      Object.defineProperty(process, 'platform', { value: platform });
      const ipc = new EventEmitter();
      const { default: registerUpdates } = await import('src/main/ipc-handlers/updates');
      registerUpdates(ipc as unknown as IpcMainLike);

      const reply = vi.fn();
      ipc.emit('check-for-updates', { reply });
      await new Promise(resolve => setImmediate(resolve));
      return reply.mock.calls.map(([channel]) => channel);
   };

   it('links to the download page on macOS, without downloading the new version', async () => {
      expect(await check('darwin')).toEqual(['checking-for-update', 'link-to-download']);
      expect(fake.downloadUpdate).not.toHaveBeenCalled();
   });

   it('tells when there is no new version on macOS', async () => {
      fake.newVersion = false;
      expect(await check('darwin')).toEqual(['checking-for-update', 'update-not-available']);
   });

   it('tells when the check fails on macOS', async () => {
      fake.offline = true;
      expect(await check('darwin')).toEqual(['checking-for-update', 'check-failed']);
   });

   it('downloads the new version on Windows', async () => {
      expect(await check('win32')).toEqual(['checking-for-update', 'update-available']);
      expect(fake.downloadUpdate).toHaveBeenCalledOnce();
   });

   it('leaves the updates to the package manager on Linux', async () => {
      delete process.env.APPIMAGE;
      expect(await check('linux')).toEqual(['no-auto-update']);
      expect(fake.checkForUpdates).not.toHaveBeenCalled();
   });
});
