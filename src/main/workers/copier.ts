import { parentPort } from 'worker_threads';

import { createCopyTask } from './transferTask';
import log from './workerLog';

parentPort.on('message', createCopyTask({
   send: message => parentPort.postMessage(message),
   logError: message => log.error(message),
   onClosed: () => parentPort.unref()
}));
