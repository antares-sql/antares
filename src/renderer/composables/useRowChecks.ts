import { ColumnFill, DataChecks, DiffOptions, DiffRename, SchemaDiff, SnapshotPair } from 'common/interfaces/schemaDiff';
import { uidGen } from 'common/libs/uidGen';
import { computed, Ref, ref, shallowRef, watch } from 'vue';

import Schema from '@/ipc-api/Schema';
import { objectRisks, rowProblems } from '@/libs/rowChecks';

interface Compared {
   snapshots: Ref<SnapshotPair | null>;
   diff: Ref<SchemaDiff | null>;
   options: Ref<DiffOptions>;
   renames: Ref<DiffRename[]>;
   fills: Ref<Record<string, ColumnFill>>;
}

/** How many rows of the destination would stop the differences of a comparison */
export function useRowChecks ({ snapshots, diff, options, renames, fills }: Compared) {
   const checks = shallowRef<DataChecks | null>(null);
   const taskId = ref('');
   const progress = ref<{ done: number; total: number } | null>(null);

   const cancel = () => taskId.value && Schema.cancelCompareSchemas(taskId.value);
   // They are of other schemas, or of other columns
   watch([snapshots, renames], () => {
      cancel();
      checks.value = null;
   });

   const filled = computed(() => new Set(Object.entries(fills.value).filter(([, fill]) => !('value' in fill) || fill.value.trim()).map(([key]) => key)));
   const objects = computed(() => diff.value?.objects ?? []);

   /** False if it was stopped */
   const run = async (targetUid: string): Promise<boolean> => {
      const id = uidGen('D');
      const compared = [snapshots.value, renames.value];
      taskId.value = id;
      progress.value = null;
      try {
         const { status, response } = await Schema.checkRows({ taskId: id, targetUid, snapshots: snapshots.value, options: options.value, renames: renames.value }, update => {
            progress.value = update;
         });
         if (status === 'error') throw new Error(String(response).replace(/^Error: /, ''));
         if ('cancelled' in response || compared[0] !== snapshots.value || compared[1] !== renames.value) return false;
         checks.value = response.checks;
         return true;
      }
      finally {
         taskId.value = '';
      }
   };

   return {
      checks,
      progress,
      /** By key of the object */
      risks: computed(() => objectRisks(objects.value, checks.value, filled.value)),
      /** null until they are counted */
      problems: computed(() => checks.value && rowProblems(objects.value, checks.value, filled.value)),
      isAvailable: computed(() => objects.value.some(({ type, target, risk }) => type === 'table' && !!target && risk !== 'safe')),
      isChecking: computed(() => !!taskId.value),
      run,
      cancel
   };
}
