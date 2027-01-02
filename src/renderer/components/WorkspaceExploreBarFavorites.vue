<template>
   <!-- Rendered as a schema of the tree, with its styles -->
   <details class="accordion workspace-explorebar-database workspace-explorebar-favorites" open>
      <summary tabindex="-1" class="accordion-header database-name">
         <BaseIcon
            class="icon"
            icon-name="chevron-right"
            :size="18"
         />
         <BaseIcon
            class="database-icon mr-1"
            icon-name="heart"
            :size="18"
         />
         <div class="schema-label">
            {{ t('database.favorites') }}
         </div>
      </summary>
      <div class="accordion-body">
         <div class="database-tables">
            <ul class="menu menu-nav pt-0">
               <li
                  v-for="{ schema, table } of favorites"
                  :key="`${schema}.${table.name}`"
                  class="menu-item"
                  tabindex="-1"
                  data-tree-item
                  :title="[`${schema}.${table.name}`, table.temporary && t(`database.temporaryTableHint.${table.temporary}`)].filter(Boolean).join('\n')"
                  :class="{ selected: isSelected(schema, table) }"
                  @mousedown.left="open(schema, table, 'temp-data')"
                  @dblclick="open(schema, table, 'data')"
                  @contextmenu.prevent="emit('show-table-context', { event: $event, schema, table })"
               >
                  <a class="table-name">
                     <BaseIcon
                        class="table-icon mr-1"
                        :icon-name="iconOfTable(table)"
                        :size="18"
                        style="min-width: 18px"
                     />
                     <span v-html="highlightElementName(search, schema, table.name)" />
                     <span v-if="severalSchemas" class="favorite-schema">{{ schema }}</span>
                  </a>
               </li>
            </ul>
         </div>
      </div>
   </details>
</template>

<script setup lang="ts">
import { TableInfos } from 'common/interfaces/antares';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { ExplorebarSearch, highlightElementName } from '@/libs/explorebarSearch';
import { ShownFavorite } from '@/libs/favoriteTables';
import { iconOfTable } from '@/libs/tabLabel';
import { useWorkspacesStore } from '@/stores/workspaces';

/** Favorite tables and views of every schema, at the top of the explorer */
const props = defineProps<{
   uid: string;
   favorites: ShownFavorite[];
   search: ExplorebarSearch;
   /** The connection has more than one schema: each favorite tells its own */
   severalSchemas: boolean;
}>();

const emit = defineEmits(['show-table-context']);

const { t } = useI18n();
const { getWorkspace, newTab, changeBreadcrumbs } = useWorkspacesStore();

const breadcrumbs = computed(() => getWorkspace(props.uid).breadcrumbs);

const isSelected = (schema: string, table: TableInfos) =>
   breadcrumbs.value.schema === schema && breadcrumbs.value[table.type as 'table' | 'view' | 'materializedView'] === table.name;

/** As the tables of the tree: a click opens a temporary tab, a double click a permanent one */
const open = (schema: string, table: TableInfos, type: 'temp-data' | 'data') => {
   newTab({ uid: props.uid, elementName: table.name, schema, type, elementType: table.type });
   if (!isSelected(schema, table)) changeBreadcrumbs({ schema, [table.type]: table.name });
};
</script>

<style lang="scss">
.workspace-explorebar-favorites a.table-name > .favorite-schema {
  flex-shrink: 1000;
  min-width: 1.5rem;
  margin-left: 0.4rem;
  color: var(--text-muted);
  font-weight: 400;
}
</style>
