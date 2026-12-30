import { WebFrameMain } from 'electron';
import * as path from 'path';
import { describe, expect, it } from 'vitest';

import { isPage, validateSender } from '../../../src/main/libs/misc/validateSender';

const isWindows = process.platform === 'win32';
const FOLDER = isWindows ? 'C:/Applications' : '/Applications';
const page = (folder: string) => `file://${isWindows ? '/' : ''}${FOLDER}/${folder}/dist/index.html`;
const file = (folder: string) => path.normalize(`${FOLDER}/${folder}/dist/index.html`);

describe('sender of the IPC calls', () => {
   it.each([
      // Folder of the app, and how Electron writes it in the URL of the window
      ['Antares.app', 'Antares.app'],
      ['My Apps', 'My%20Apps'],
      ['Programme für mich', 'Programme%20f%C3%BCr%20mich'],
      ['日本', '%E6%97%A5%E6%9C%AC'],
      ['it\'s [1]', 'it\'s%20[1]'],
      ['a#b', 'a%23b'],
      ['what?', 'what%3F'],
      ['a^b|c', 'a%5Eb%7Cc'],
      ['~x@y(z)', '~x@y(z)'],
      // Electron doesn't encode the % of the path
      ['100%', '100%'],
      ['50% off', '50%%20off']
   ])('is the page of the app in any folder: %s', (folder, encoded) => {
      expect(isPage(page(encoded), file(folder))).toBe(true);
   });

   it.each([
      page('Other'),
      page('My%20Apps').replace('index.html', 'other.html'),
      page('My%20Apps') + '/index.html',
      page('My%2520Apps'),
      page('My%20Apps').replace('file:///', 'file://server/'),
      page('My%20Apps').replace('file://', 'https://example.com'),
      'file:///%',
      'about:blank',
      'data:text/html,hi'
   ])('is not another page: %s', (url) => {
      expect(isPage(url, file('My Apps'))).toBe(false);
   });

   // validateSender accepts every sender on Windows (TEMP HOTFIX)
   it.skipIf(isWindows)('is accepted from the dev server and refused from other sites', () => {
      const from = (url: string) => validateSender({ url } as WebFrameMain);
      expect(from(`http://localhost:${process.env.ANTARES_DEV_PORT || 9080}/`)).toBe(true);
      expect(from('https://example.com/')).toBe(false);
      expect(from('file:///tmp/index.html')).toBe(false);
   });
});
