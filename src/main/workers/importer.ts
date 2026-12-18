import { parentPort } from 'worker_threads';

import { createImportTask } from './transferTask';
import log from './workerLog';

parentPort.on('message', createImportTask({
   send: message => parentPort.postMessage(message),
   logError: message => log.error(message),
   onClosed: () => parentPort.unref()
}));
