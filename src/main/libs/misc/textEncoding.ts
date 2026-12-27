/**
 * Encoding of a text file, from its first bytes: UTF-16 only with its BOM, UTF-8 for the others. The scripts SQL Server
 * Management Studio saves as Unicode text are UTF-16, and so is what Windows PowerShell writes with `mysqldump ... > dump.sql`.
 */
export function textEncoding (firstBytes: Uint8Array): 'utf-8' | 'utf-16le' | 'utf-16be' {
   if (firstBytes[0] === 0xFF && firstBytes[1] === 0xFE) return 'utf-16le';
   if (firstBytes[0] === 0xFE && firstBytes[1] === 0xFF) return 'utf-16be';
   return 'utf-8';
}
