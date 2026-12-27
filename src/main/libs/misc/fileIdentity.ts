import * as fs from 'fs';

/** The same text for every path of a file: relative, through links, with another case on Windows */
export function fileIdentity (file: string): string {
   const path = fs.realpathSync.native(file);
   return process.platform === 'win32' ? path.toLowerCase() : path;
}
