import { WebFrameMain } from 'electron';
import * as path from 'path';
import { fileURLToPath } from 'url';

const isDevelopment = process.env.NODE_ENV !== 'production';
const isWindows = process.platform === 'win32';
const indexPath = path.resolve(__dirname, 'index.html');

/** Whether a page is the given file. The URL has the path encoded: with the app in "My Apps", it is "My%20Apps" there */
export function isPage (url: string, file: string) {
   try {
      // Electron leaves a % of the path as it is ("100%"), and it can't be decoded
      const page = fileURLToPath(url.replace(/%(?![0-9a-f]{2})/gi, '%25'));
      // The URL changes the case of the disk ("c:") and of the server ("\\SERVER") of a Windows path
      return isWindows ? page.toLowerCase() === file.toLowerCase() : page === file;
   }
   catch { // Not the URL of a local file
      return false;
   }
}

export function validateSender (frame: WebFrameMain | null) {
   if (!frame) return false; // Page closed or changed in the meantime

   const devHost = `localhost:${process.env.ANTARES_DEV_PORT || 9080}`;
   return (isDevelopment && new URL(frame.url).host === devHost) || isPage(frame.url, indexPath);
}
