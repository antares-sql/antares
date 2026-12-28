<template>
   <div
      ref="tableWrapper"
      class="vscroll"
      :style="{'height': resultsSize+'px'}"
   >
      <TableContext
         v-if="isContext"
         :context-event="contextEvent"
         :selected-field="selectedField"
         :index-types="indexTypes"
         :indexes="indexes"
         :is-sortable="customizations.sortableFields"
         :can-move-up="canMoveInList(fields, selectedField, -1)"
         :can-move-down="canMoveInList(fields, selectedField, 1)"
         @delete-selected="removeField"
         @move-selected="moveField"
         @duplicate-selected="duplicateField"
         @close-context="isContext = false"
         @add-new-index="emit('add-new-index', $event)"
         @add-to-index="emit('add-to-index', $event)"
      />
      <HeaderContext
         v-if="headerContext"
         :context-event="headerContext.event"
         :can-choose-columns="false"
         :can-hide="false"
         :has-hidden="false"
         @action="fitColumn(headerContext.column)"
         @close-context="headerContext = null"
      />
      <div
         ref="propTable"
         class="table table-hover"
         :class="{ 'fixed-columns': isFixed }"
         role="table"
         :aria-label="table"
      >
         <div class="thead" role="rowgroup">
            <div class="tr" role="row">
               <div class="th" role="columnheader">
                  <div class="text-right">
                     {{ t('database.order') }}
                  </div>
               </div>
               <div class="th" role="columnheader">
                  <div class="table-column-title">
                     {{ t('database.key', 2) }}
                  </div>
               </div>
               <div
                  v-for="column in columns"
                  :key="column.name"
                  class="th"
                  role="columnheader"
                  tabindex="0"
                  :title="column.label"
                  @contextmenu.prevent="headerContext = { event: $event, column: column.name }"
               >
                  <div
                     class="column-resizable"
                     :class="{ 'min-100': column.isWide }"
                     :style="{ width: columnWidths[column.name] ? `${columnWidths[column.name]}px` : undefined }"
                  >
                     <div class="table-column-title">
                        <span class="table-column-name">{{ column.label }}</span>
                     </div>
                  </div>
                  <BaseColumnResizer
                     @resize="setColumnWidth(column.name, $event)"
                     @fit="fitColumn(column.name)"
                  />
               </div>
            </div>
         </div>
         <Draggable
            ref="resultTable"
            :list="fields"
            class="tbody"
            role="rowgroup"
            item-key="_antares_id"
            handle=".row-draggable"
         >
            <template #item="{element}">
               <TableRow
                  :row="element"
                  :indexes="getIndexes(element.name)"
                  :foreigns="getForeigns(element.name)"
                  :data-types="dataTypes"
                  :customizations="customizations"
                  :marks="marks?.get(element._antares_id)"
                  @contextmenu="contextMenu"
                  @rename-field="emit('rename-field', $event)"
               />
            </template>
         </Draggable>
      </div>
   </div>
</template>

<script setup lang="ts">
import { TableField, TableForeign, TableIndex } from 'common/interfaces/antares';
import { Component, computed, onUpdated, Prop, PropType, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import * as Draggable from 'vuedraggable';

import BaseColumnResizer from '@/components/BaseColumnResizer.vue';
import TableContext from '@/components/WorkspaceTabPropsTableContext.vue';
import TableRow from '@/components/WorkspaceTabPropsTableRow.vue';
import HeaderContext from '@/components/WorkspaceTabQueryTableHeaderContext.vue';
import { useFillHeight } from '@/composables/useFillHeight';
import { useRenderedColumnWidths } from '@/composables/useRenderedColumnWidths';
import { canMoveInList, moveInList, refocusCell } from '@/libs/moveInList';
import { fieldMarks, TableStructure } from '@/libs/tableChanges';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   fields: Array as Prop<TableField[]>,
   indexes: Array as Prop<TableIndex[]>,
   foreigns: Array as Prop<TableForeign[]>,
   /** Structure in the database, to mark what changed: not passed for a new table */
   saved: { type: Object as PropType<TableStructure>, default: undefined },
   indexTypes: Array as Prop<string[]>,
   tabUid: [String, Number],
   connUid: String,
   table: String,
   schema: String,
   mode: String
});

const emit = defineEmits([
   'add-new-index',
   'add-to-index',
   'rename-field',
   'duplicate-field',
   'remove-field'
]);

const workspacesStore = useWorkspacesStore();

const { getWorkspace, getDataTypes } = workspacesStore;

const tableWrapper: Ref<HTMLDivElement> = ref(null);
const propTable: Ref<HTMLDivElement> = ref(null);
const resultTable: Ref<Component> = ref(null);
const resultsSize = ref(1000);
const isContext = ref(false);
const contextEvent = ref(null);
const selectedField = ref(null);
const scrollElement = ref(null);
const headerContext: Ref<{ event: MouseEvent; column: string }> = ref(null);

const customizations = computed(() => getWorkspace(props.connUid).customizations);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dataTypes = computed(() => getDataTypes(props.connUid, props.schema)) as any;
/** Resizable columns, in the order of the cells of WorkspaceTabPropsTableRow */
const columns = computed(() => [
   { name: 'name', label: t('general.name'), isWide: true },
   { name: 'type', label: t('database.type'), isWide: true },
   customizations.value.tableArray && { name: 'array', label: t('database.array') },
   { name: 'length', label: t('database.length') },
   customizations.value.unsigned && { name: 'unsigned', label: t('database.unsigned') },
   customizations.value.nullable && { name: 'nullable', label: t('database.allowNull') },
   customizations.value.zerofill && { name: 'zerofill', label: t('database.zeroFill') },
   { name: 'default', label: t('database.default') },
   customizations.value.comment && { name: 'comment', label: t('database.comment') },
   customizations.value.collation && { name: 'collation', label: t('database.collation'), isWide: true }
].filter(Boolean) as { name: string; label: string; isWide?: boolean }[]);
const marks = computed(() => props.saved
   ? fieldMarks(props.saved, { fields: props.fields, indexes: props.indexes, foreigns: props.foreigns })
   : null);
const fieldsLength = computed(() => props.fields.length);

const { refresh: refreshScroller } = useFillHeight(tableWrapper, height => {
   resultsSize.value = height;
});

const { columnWidths, isFixed, setColumnWidth, fitColumn } = useRenderedColumnWidths({
   table: propTable,
   columns: computed(() => columns.value.map(({ name }) => name))
});

const contextMenu = (event: MouseEvent, uid: string) => {
   selectedField.value = props.fields.find(field => field._antares_id === uid);
   contextEvent.value = event;
   isContext.value = true;
};

const duplicateField = () => {
   emit('duplicate-field', selectedField.value._antares_id);
};

const moveField = (direction: number) => {
   moveInList(props.fields, selectedField.value, direction);
   refocusCell(contextEvent.value);
};

const removeField = () => {
   emit('remove-field', selectedField.value._antares_id);
};

const getIndexes = (field: string) => {
   return props.indexes.reduce((acc, curr) => {
      acc.push(...curr.fields.map(f => ({ name: f, type: curr.type })));
      return acc;
   }, []).filter(f => f.name === field);
};

const getForeigns = (field: string) => {
   return props.foreigns.reduce((acc, curr) => {
      if (curr.field === field)
         acc.push(`${curr.refTable}.${curr.refField}`);
      return acc;
   }, []);
};

watch(fieldsLength, () => {
   refreshScroller();
});

onUpdated(() => {
   if (propTable.value)
      refreshScroller();

   if (tableWrapper.value)
      scrollElement.value = tableWrapper.value;
});

defineExpose({ tableWrapper });
</script>

<style lang="scss" scoped>
.vscroll {
  overflow: auto;
}

.min-100 {
  min-width: 100px !important;
}
</style>
