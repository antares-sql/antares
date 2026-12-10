export type ExportFormat = 'sql' | 'sql.zip';

/** Longest first: `x.sql.zip` must lose `.sql.zip`, not be taken for a name without a known extension */
const EXPORT_FORMATS: ExportFormat[] = ['sql.zip', 'sql'];

/**
 * Path of the dump with the extension of the format: a known extension (any case) is replaced,
 * otherwise the extension is appended (e.g. a name typed in the save dialog without it)
 */
export const replaceExportExtension = (filePath: string, format: ExportFormat) => {
   const lower = filePath.toLowerCase();
   const current = EXPORT_FORMATS.find(ext => lower.endsWith(`.${ext}`));
   const base = current ? filePath.slice(0, -(current.length + 1)) : filePath;
   return `${base}.${format}`;
};
