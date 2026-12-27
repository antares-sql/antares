import { TaskInfo } from 'common/interfaces/tasks';

/** The task needs the connection: it stops if the connection is closed. A copy needs two */
export const usesConnection = (task: Pick<TaskInfo, 'uid' | 'targetUid'>, uid: string) => task.uid === uid || task.targetUid === uid;

/** An import into the connection, or a copy with it as destination */
export const isWritingInto = (task: Pick<TaskInfo, 'kind' | 'uid' | 'targetUid'>, uid: string) =>
   task.targetUid ? task.targetUid === uid : task.uid === uid && task.kind.startsWith('import');
