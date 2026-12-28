import { CopyConflict, CopySchemaParams } from 'common/interfaces/copy';
import { ExportState } from 'common/interfaces/exporter';
import { TaskWarning } from 'common/interfaces/tasks';

import { prepareCopy } from '../../../src/main/libs/copy/prepareCopy';
import { createCopyTask } from '../../../src/main/workers/transferTask';
import { Place } from './places';

/** The main process and the task of the worker */
export async function copy (source: Pick<Place, 'client' | 'schema'>, target: Pick<Place, 'client' | 'schema'>, params: Partial<CopySchemaParams> = {}, onMessage?: (type: string, cancel: () => void, payload: ExportState) => void) {
   const structure = await source.client.getStructure(new Set([source.schema]));
   const tables = structure.find((s: { name: string }) => s.name === source.schema).tables
      .filter((t: { type: string }) => t.type === 'table')
      .map((t: { name: string }) => ({ table: t.name, includeStructure: true, includeContent: true }));
   const all: CopySchemaParams = {
      taskId: 'copy',
      uid: 'src',
      targetUid: 'dst',
      schema: source.schema,
      targetSchema: target.schema,
      tables,
      includes: { functions: true, views: true, triggers: true, routines: true, schedulers: true },
      ...params
   };
   const prepared = await prepareCopy(source.client, target.client, all);
   if ('conflicts' in prepared) return { type: 'conflicts', conflicts: prepared.conflicts, warnings: [] as TaskWarning[] };

   const warnings: TaskWarning[] = [];
   return await new Promise<{ type: string; error?: string; conflicts?: CopyConflict[]; warnings: TaskWarning[] }>(resolve => {
      const handler = createCopyTask({
         send: ({ type, payload }) => {
            if (type === 'warning') warnings.push(payload);
            onMessage?.(type, () => handler({ type: 'cancel' }), payload);
            if (['end', 'cancel', 'error'].includes(type)) resolve({ type, error: type === 'error' ? payload : undefined, warnings });
         },
         logError: () => null,
         onClosed: () => null
      });
      handler({ type: 'init', ...prepared.data });
   });
}
