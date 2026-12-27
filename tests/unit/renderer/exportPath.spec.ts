import { describe, expect, it } from 'vitest';

import { replaceExportExtension } from '@/libs/exportPath';

describe('export path', () => {
   it('replaces a known extension', () => {
      expect(replaceExportExtension('/d/x.sql.zip', 'sql')).toBe('/d/x.sql');
      expect(replaceExportExtension('/d/x.sql', 'sql.zip')).toBe('/d/x.sql.zip');
      expect(replaceExportExtension('/d/x.sql.zip', 'sql.gz')).toBe('/d/x.sql.gz');
      expect(replaceExportExtension('/d/x.sql.gz', 'sql')).toBe('/d/x.sql');
      expect(replaceExportExtension('/d/x.sql', 'sql')).toBe('/d/x.sql');
      expect(replaceExportExtension('/d/x.sql.zip', 'sql.zip')).toBe('/d/x.sql.zip');
   });

   // The save dialog returns what the user typed: the extension may be missing or another one
   it('appends the extension when missing or foreign', () => {
      expect(replaceExportExtension('/d/dump', 'sql')).toBe('/d/dump.sql');
      expect(replaceExportExtension('/d/dump', 'sql.zip')).toBe('/d/dump.sql.zip');
      expect(replaceExportExtension('/d/dump.txt', 'sql')).toBe('/d/dump.txt.sql');
      expect(replaceExportExtension('C:\\d\\x.SQL', 'sql.zip')).toBe('C:\\d\\x.sql.zip');
   });

   // Windows and macOS dialogs add the extension of the filter (zip) to a name typed without one
   it('turns a bare .zip into .sql.zip', () => {
      expect(replaceExportExtension('/d/dump.zip', 'sql.zip')).toBe('/d/dump.sql.zip');
      expect(replaceExportExtension('/d/dump.gz', 'sql.gz')).toBe('/d/dump.sql.gz');
      expect(replaceExportExtension('/d/dump.ZIP', 'sql')).toBe('/d/dump.sql');
   });
});
