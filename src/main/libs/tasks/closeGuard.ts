import { TaskRegistry, taskRegistry } from './TaskRegistry';

/** What the guard needs of a BrowserWindow */
export interface ClosableWindow {
   on (event: 'close', listener: (event: { preventDefault: () => void }) => void): unknown;
   close (): void;
   webContents: { send: (channel: string) => void };
}

/**
 * Closing the window would stop the running background tasks without warning: the renderer asks first, listing
 * them (`confirm-close-with-tasks`), and `closeAnyway()` stops them and closes the window
 */
export function guardWindowClose (window: ClosableWindow, tasks: TaskRegistry = taskRegistry) {
   let confirmed = false;

   window.on('close', event => {
      if (confirmed || !tasks.running().length) return;
      event.preventDefault();
      window.webContents.send('confirm-close-with-tasks');
   });

   return {
      closeAnyway () {
         for (const task of tasks.running()) tasks.cancel(task.id);
         confirmed = true;
         window.close();
      }
   };
}
