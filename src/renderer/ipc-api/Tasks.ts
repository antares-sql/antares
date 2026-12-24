import { IpcResponse } from 'common/interfaces/antares';
import { TaskInfo } from 'common/interfaces/tasks';
import { ipcRenderer, IpcRendererEvent } from 'electron';

export default class {
   static list (): Promise<IpcResponse<TaskInfo[]>> {
      return ipcRenderer.invoke('get-tasks');
   }

   /** `confirm`: the main process asks the user first */
   static cancel (params: { id: string; confirm?: boolean }): Promise<IpcResponse<{ willAbort: boolean }>> {
      return ipcRenderer.invoke('cancel-task', params);
   }

   static clearFinished (): Promise<IpcResponse> {
      return ipcRenderer.invoke('clear-tasks');
   }

   /** The user agreed to stop the running tasks: main stops them and closes the window */
   static closeAnyway () {
      ipcRenderer.send('close-with-tasks');
   }

   /** The window is closing while tasks run: the user is asked first */
   static onCloseRequested (listener: () => void) {
      const wrapped = () => listener();
      ipcRenderer.on('confirm-close-with-tasks', wrapped);
      return () => ipcRenderer.off('confirm-close-with-tasks', wrapped);
   }

   static onUpdate (listener: (task: TaskInfo) => void) {
      const wrapped = (_: IpcRendererEvent, task: TaskInfo) => listener(task);
      ipcRenderer.on('task-update', wrapped);
      return () => ipcRenderer.off('task-update', wrapped);
   }

   static onRemoved (listener: (id: string) => void) {
      const wrapped = (_: IpcRendererEvent, id: string) => listener(id);
      ipcRenderer.on('task-removed', wrapped);
      return () => ipcRenderer.off('task-removed', wrapped);
   }
}
