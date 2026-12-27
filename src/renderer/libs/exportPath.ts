import type { ExportFormat } from 'common/interfaces/exporter';

/** Longest first: `x.sql.zip` must lose `.sql.zip`; `.gz` and `.zip` alone are added by the save dialogs of Windows and macOS (filter of the format) */
const KNOWN_EXTENSIONS = ['sql.gz', 'sql.zip', 'sql', 'gz', 'zip'];

/**
 * Path of the dump with the extension of the format: a known extension (any case) is replaced,
 * otherwise the extension is appended (e.g. a name typed in the save dialog without it)
 */
export const replaceExportExtension = (filePath: string, format: ExportFormat) => {
   const lower = filePath.toLowerCase();
   const current = KNOWN_EXTENSIONS.find(ext => lower.endsWith(`.${ext}`));
   const base = current ? filePath.slice(0, -(current.length + 1)) : filePath;
   return `${base}.${format}`;
};
