import { parentPort } from 'worker_threads';

import { createExportTask } from './transferTask';
import log from './workerLog';

parentPort.on('message', createExportTask({
   send: message => parentPort.postMessage(message),
   logError: message => log.error(message),
   onClosed: () => parentPort.unref()
}));
