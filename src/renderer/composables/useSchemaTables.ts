import { computed, MaybeRefOrGetter, ref, toValue, watch } from 'vue';

import { useWorkspacesStore } from '@/stores/workspaces';

/**
 * Tables of a schema, for selects and lists. The explorer loads a schema only when it is opened: if it hasn't been
 * loaded yet, it is loaded here, and `isLoading` is true meanwhile (e.g. for the `loading` prop of BaseSelect).
 */
export const useSchemaTables = (uid: MaybeRefOrGetter<string>, schema: MaybeRefOrGetter<string>) => {
   const workspacesStore = useWorkspacesStore();
   const isLoading = ref(false);

   const tables = computed(() => {
      const elements = workspacesStore.getWorkspace(toValue(uid))?.structure
         .find(_schema => _schema.name === toValue(schema))?.tables || [];
      return elements.filter(table => table.type === 'table');
   });

   watch(() => [toValue(uid), toValue(schema)], async ([currentUid, currentSchema]) => {
      const workspace = workspacesStore.getWorkspace(currentUid);
      if (!workspace || !currentSchema || workspace.loadedSchemas.has(currentSchema)) return;

      isLoading.value = true;
      await workspacesStore.ensureSchemaLoaded({ uid: currentUid, schema: currentSchema });
      // Another schema may have been asked for meanwhile: that request handles the flag
      if (toValue(uid) === currentUid && toValue(schema) === currentSchema) isLoading.value = false;
   }, { immediate: true });

   return { tables, isLoading };
};
