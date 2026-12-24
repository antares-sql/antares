/**
 * Closing the window while background tasks run: the renderer asks first (listing them), then the tasks are
 * stopped and the window closes.
 */
import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';

import { guardWindowClose } from '../../../src/main/libs/tasks/closeGuard';
import { TaskRegistry } from '../../../src/main/libs/tasks/TaskRegistry';

class FakeWindow extends EventEmitter {
   sent: string[] = [];
   closed = 0;
   webContents = { send: (channel: string) => this.sent.push(channel) };

   /** Like BrowserWindow.close(): emits `close`, closes unless prevented */
   close () {
      let prevented = false;
      this.emit('close', { preventDefault: () => {
         prevented = true;
      } });
      if (!prevented) this.closed++;
   }
}

const exportTask = (tasks: TaskRegistry, cancel = vi.fn()) =>
   tasks.start({ kind: 'export', uid: 'c1', schema: 'main', busy: [] }, { cancel });

describe('guardWindowClose', () => {
   it('closes at once with no running task', () => {
      const window = new FakeWindow();
      guardWindowClose(window, new TaskRegistry());
      window.close();
      expect(window.closed).toBe(1);
      expect(window.sent).toEqual([]);
   });

   it('asks the renderer instead of closing while a task runs', () => {
      const window = new FakeWindow();
      const tasks = new TaskRegistry();
      exportTask(tasks);
      guardWindowClose(window, tasks);
      window.close();
      expect(window.closed).toBe(0);
      expect(window.sent).toEqual(['confirm-close-with-tasks']);
   });

   it('closes at once when the tasks have ended', () => {
      const window = new FakeWindow();
      const tasks = new TaskRegistry();
      const { id } = exportTask(tasks);
      tasks.finish(id, 'completed');
      guardWindowClose(window, tasks);
      window.close();
      expect(window.closed).toBe(1);
   });

   it('stops the running tasks and closes when confirmed', () => {
      const window = new FakeWindow();
      const tasks = new TaskRegistry();
      const cancel = vi.fn();
      exportTask(tasks, cancel);
      const guard = guardWindowClose(window, tasks);
      window.close();
      guard.closeAnyway();
      expect(cancel).toHaveBeenCalledOnce();
      expect(window.closed).toBe(1);
   });
});
