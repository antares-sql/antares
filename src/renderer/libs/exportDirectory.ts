import * as fs from 'fs';

import Application from '@/ipc-api/Application';
import { useSettingsStore } from '@/stores/settings';

/** Folder of the last export if it still exists, otherwise Downloads */
export async function defaultExportDirectory (): Promise<string> {
   const { exportDirectory } = useSettingsStore();
   return exportDirectory && fs.existsSync(exportDirectory) ? exportDirectory : await Application.getDownloadPathDirectory();
}
