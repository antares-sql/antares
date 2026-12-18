<template>
   <div class="workspace-explorebar-database detached-database">
      <div
         class="database-name c-hand"
         tabindex="-1"
         data-tree-item
         :title="hint"
         @click="attach"
         @dblclick="!$event.detail && attach()"
      >
         <div v-if="isAttaching" class="icon loading" />
         <span v-else class="detached-space" />
         <BaseIcon
            class="database-icon mr-1"
            icon-name="database"
            :size="18"
         />
         <div class="schema-label">
            <div class="schema-name">
               <span v-html="highlightSchemaName(search, source.name)" />
            </div>
            <span class="attached-icon">
               <BaseIcon icon-name="link+off" :size="14" />
               <span class="text-assistive">{{ hint }}</span>
            </span>
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { AttachedSource } from 'common/interfaces/attachedDatabases';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { highlightSchemaName, parseExplorebarSearch } from '@/libs/explorebarSearch';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

/** A database saved with the connection that isn't attached now, e.g. because its server doesn't answer */
const props = defineProps({
   uid: String,
   source: Object as PropType<AttachedSource>
});

const { t } = useI18n();
const workspacesStore = useWorkspacesStore();
const { addNotification } = useNotificationsStore();

const search = computed(() => parseExplorebarSearch(workspacesStore.getWorkspace(props.uid).searchTerm));
const isAttaching = computed(() => workspacesStore.isAttaching(props.uid, props.source.name));
const hint = computed(() => isAttaching.value ? t('database.attaching') : t('database.clickToAttach'));

/** The second click of a double one finds it attaching. Enter, in the tree, is a double click without a first one */
const attach = async () => {
   if (isAttaching.value) return;
   const error = await workspacesStore.attachDatabase({ uid: props.uid, source: props.source });
   if (error) addNotification({ status: 'error', message: `${t('database.attachFailed', { name: props.source.name })} ${error}` });
};
</script>

<style lang="scss">
.workspace-explorebar-database.detached-database {
  .database-name {
    position: static;

    &:hover {
      background: transparent;
    }
  }

  .schema-name {
    opacity: 0.6;
  }

  .detached-space {
    flex: none;
    width: 18px;
  }
}
</style>
