import { ColumnFill, DiffOptions, DiffRename, SchemaDiff, SnapshotPair } from 'common/interfaces/schemaDiff';
import { MigrationItem, migrationItems } from 'common/libs/schemaDiff/migrationItems';
import { uidGen } from 'common/libs/uidGen';
import { computed, Ref, ref, shallowRef } from 'vue';

import Schema from '@/ipc-api/Schema';
import { itemsByObject, renamesOf, restoredSelection, SelectionChoices, selectionState, toggled } from '@/libs/schemaMigration';

interface Compared {
   snapshots: Ref<SnapshotPair | null>;
   diff: Ref<SchemaDiff | null>;
   options: Ref<DiffOptions>;
   renames: Ref<DiffRename[]>;
   /** Whether a script can be written for these schemas */
   isAvailable: Ref<boolean>;
}

/** What of a comparison goes in the migration script, and the script */
export function useSchemaMigration ({ snapshots, diff, options, renames, isAvailable }: Compared) {
   const choices = shallowRef<SelectionChoices>(new Map());
   const fills = ref<Record<string, ColumnFill>>({});

   const items = computed(() => isAvailable.value && diff.value ? migrationItems(diff.value) : []);
   const byKey = computed(() => new Map(items.value.map(item => [item.key, item])));
   const byObject = computed(() => itemsByObject(items.value));
   const selected = computed(() => restoredSelection(items.value, choices.value));
   /** By key of the object. Nothing where there is no script */
   const states = computed(() => isAvailable.value ? new Map([...byObject.value].map(([key, list]) => [key, selectionState(list, selected.value)])) : null);
   const renameChoices = computed(() => isAvailable.value && diff.value ? renamesOf(diff.value, renames.value) : []);

   /** Takes in or leaves out some differences. The answer has the other ones that had to follow */
   const toggle = (keys: string[], isSelected: boolean): MigrationItem[] => {
      const { choices: changed, others } = toggled(items.value, selected.value, choices.value, keys, isSelected);
      choices.value = changed;
      return others.map(key => byKey.value.get(key));
   };

   const toggleObjects = (objects: string[], isSelected: boolean) => toggle(objects.flatMap(key => byObject.value.get(key) ?? []).map(({ key }) => key), isSelected);

   const setFill = (key: string, fill?: ColumnFill) => {
      const others = Object.entries(fills.value).filter(([other]) => other !== key);
      fills.value = Object.fromEntries(fill ? [...others, [key, fill]] : others);
   };

   /** Other schemas: what was chosen means nothing for them */
   const reset = () => {
      choices.value = new Map();
      fills.value = {};
      renames.value = [];
   };

   const taskId = ref('');

   const write = async (targetUid: string, labels: { source: string; target: string }) => {
      const id = uidGen('D');
      taskId.value = id;
      try {
         const { status, response } = await Schema.writeMigration({
            taskId: id,
            targetUid,
            snapshots: snapshots.value,
            options: options.value,
            choices: {
               selected: [...selected.value],
               renames: renames.value,
               fills: Object.fromEntries(Object.entries(fills.value).filter(([, fill]) => !('value' in fill) || fill.value.trim()))
            },
            labels
         });
         if (status === 'error') throw new Error(String(response).replace(/^Error: /, ''));
         return response;
      }
      finally {
         taskId.value = '';
      }
   };

   return {
      items,
      byObject,
      selected,
      states,
      fills,
      renameChoices,
      toggle,
      toggleObjects,
      setFill,
      reset,
      write,
      isWriting: computed(() => !!taskId.value),
      cancel: () => taskId.value && Schema.cancelCompareSchemas(taskId.value)
   };
}
