<template>
   <BaseContextMenu
      :context-event="contextEvent"
      @close-context="closeContext"
   >
      <div class="context-element">
         <span class="d-flex">
            <BaseIcon
               icon-name="copy"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('general.copy') }}</span>
         <BaseIcon
            icon-name="chevron-right"
            class="mt-1"
            :size="18"
         />
         <div class="context-submenu">
            <div
               v-if="selectedRows.length === 1"
               class="context-element"
               @click="copyCell"
            >
               <span class="d-flex">
                  <BaseIcon
                     icon-name="zero"
                     class="mr-1 mt-1"
                     :rotate="90"
                     :size="18"
                  /> {{ t('database.cell', 1) }}
               </span>
            </div>
            <div class="context-element" @click="copyRow('html')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :size="18"
                  /> {{ t('database.row', selectedRows.length) }} ({{ t('database.table') }})
               </span>
            </div>
            <div class="context-element" @click="copyRow('json')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :size="18"
                  /> {{ t('database.row', selectedRows.length) }} (JSON)
               </span>
            </div>
            <div class="context-element" @click="copyRow('csv')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :size="18"
                  /> {{ t('database.row', selectedRows.length) }} (CSV)
               </span>
            </div>
            <div class="context-element" @click="copyRow('php')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :size="18"
                  /> {{ t('database.row', selectedRows.length) }} (PHP)
               </span>
            </div>
            <div class="context-element" @click="copyRow('sql')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1"
                     :size="18"
                  /> {{ t('database.row', selectedRows.length) }} (SQL INSERT)
               </span>
            </div>
            <div class="context-element" @click="copyRow('md')">
               <span class="d-flex">
                  <BaseIcon
                     icon-name="table-row"
                     class="mr-1 mt-1 text-light"
                     :size="18"
                  /> {{ t('database.row', selectedRows.length) }} (Markdown)
               </span>
            </div>
            <template v-if="selectedRows.length > 1">
               <div class="context-separator" role="separator" />
               <div
                  v-tooltip="{ content: t('database.valuesNotCopyable'), disabled: canCopyValues, placement: 'right' }"
                  class="context-element"
                  :class="{ 'is-busy': !canCopyValues }"
                  :aria-disabled="canCopyValues ? undefined : 'true'"
                  @click="canCopyValues && copyValues('sql')"
               >
                  <span class="d-flex">
                     <BaseIcon
                        icon-name="table-row"
                        class="mr-1 mt-1"
                        :rotate="90"
                        :size="18"
                     /> {{ t('database.columnSqlList') }}
                  </span>
               </div>
               <div
                  v-tooltip="{ content: t('database.valuesNotCopyable'), disabled: canCopyValues, placement: 'right' }"
                  class="context-element"
                  :class="{ 'is-busy': !canCopyValues }"
                  :aria-disabled="canCopyValues ? undefined : 'true'"
                  @click="canCopyValues && copyValues('lines')"
               >
                  <span class="d-flex">
                     <BaseIcon
                        icon-name="table-row"
                        class="mr-1 mt-1"
                        :rotate="90"
                        :size="18"
                     /> {{ t('database.columnOnePerLine') }}
                  </span>
               </div>
            </template>
         </div>
      </div>
      <div v-if="isFilterable" class="context-element">
         <span class="d-flex">
            <BaseIcon
               icon-name="search"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.filterByValue') }}</span>
         <BaseIcon
            icon-name="chevron-right"
            class="mt-1"
            :size="18"
         />
         <div class="context-submenu">
            <div
               v-for="op in filterOperators"
               :key="op"
               class="context-element"
               :title="filterLabel(op)"
               @click="filterByValue(op)"
            >
               <span class="d-flex context-filter-value">{{ filterLabel(op) }}</span>
            </div>
         </div>
      </div>
      <div
         v-if="hasRowActions"
         class="context-separator"
         role="separator"
      />
      <div
         v-if="selectedRows.length === 1 && selectedCell.hasEditor"
         class="context-element"
         @click="editCell"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="pencil"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.editCell') }}
         </span>
      </div>
      <div
         v-if="selectedRows.length === 1 && selectedCell.isEditable && mode === 'table'"
         class="context-element"
         @click="duplicateRow"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="copy+plus"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('general.duplicate') }}
         </span>
      </div>
      <div
         v-if="selectedRows.length === 1 && selectedCell.isEditable && !selectedCell.isGenerated && mode === 'table' && fakerGroup"
         class="context-element"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="wand"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.fillCell') }}
         </span>
         <BaseIcon
            icon-name="chevron-right"
            class="mt-1"
            :size="18"
         />
         <div class="context-submenu">
            <div
               v-for="method in fakerMethods[fakerGroup]"
               :key="method.name"
               class="context-element"
               @click="fillCell(method)"
            >
               <span class="d-flex">
                  {{ t(`faker.${method.name}`) }}
               </span>
            </div>
         </div>
      </div>
      <div
         v-if="selectedRows.length === 1 && selectedCell.isEditable && !selectedCell.isGenerated"
         class="context-element"
         @click="setNull"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="null"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.setNull') }}
         </span>
      </div>
      <div
         v-if="selectedRows.length === 1 && isChanged"
         class="context-element"
         @click="restoreCell"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="restore"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.restoreCell') }}
         </span>
      </div>
      <div
         v-if="selectedRows.length === 1 && foreignKey && selectedCell.value !== null"
         class="context-element"
         @click="goToForeignKey"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="key+arrow"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.goToForeignKey') }}
         </span>
         <span class="ml-2"> (Ctrl+{{ t('general.click') }})</span>
      </div>
      <div
         v-if="selectedCell.isEditable"
         class="context-separator"
         role="separator"
      />
      <div
         v-if="selectedCell.isEditable"
         class="context-element is-danger"
         @click="showConfirmModal"
      >
         <span class="d-flex">
            <BaseIcon
               icon-name="trash"
               class="mr-1 mt-1"
               :size="18"
            /> {{ t('database.deleteRows', selectedRows.length) }}
         </span>
      </div>
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { DATE, DATETIME, FLOAT, LONG_TEXT, NUMBER, TEXT, TIME, UUID } from 'common/fieldTypes';
import { QueryForeign } from 'common/interfaces/antares';
import { TableFilterOperator } from 'common/interfaces/tableApis';
import { computed, Prop } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { ColumnValuesFormat } from '@/libs/columnValues';

const { t } = useI18n();

const props = defineProps({
   contextEvent: MouseEvent,
   selectedRows: Array,
   selectedCell: Object,
   keyUsage: Array as Prop<QueryForeign[]>,
   mode: String as Prop<'table' | 'query'>,
   /** The cell has a new value not saved yet */
   isChanged: Boolean,
   /** False for binary and spatial columns */
   canCopyValues: Boolean
});

const emit = defineEmits([
   'show-delete-modal',
   'close-context',
   'edit-cell',
   'set-null',
   'restore-cell',
   'copy-cell',
   'copy-row',
   'copy-values',
   'duplicate-row',
   'fill-cell',
   'go-to-foreign-key',
   'filter-by-value'
]);

const fakerMethods = {
   string: [
      { name: 'word', group: 'lorem' },
      { name: 'text', group: 'lorem' },
      { name: 'firstName', group: 'name' },
      { name: 'lastName', group: 'name' },
      { name: 'jobTitle', group: 'name' },
      { name: 'phoneNumber', group: 'phone' },
      { name: 'exampleEmail', group: 'internet' },
      { name: 'ip', group: 'internet' },
      { name: 'domainName', group: 'internet' },
      { name: 'color', group: 'internet' },
      { name: 'uuid', group: 'random' }
   ],
   number: [
      { name: 'number', group: 'random' }
   ],
   float: [
      { name: 'float', group: 'random' },
      { name: 'amount', group: 'finance' }
   ],
   datetime: [
      { name: 'now', group: 'date' },
      { name: 'past', group: 'date' },
      { name: 'future', group: 'date' }
   ],
   time: [
      { name: 'now', group: 'time' },
      { name: 'random', group: 'time' }
   ],
   uuid: [
      { name: 'uuid', group: 'random' }
   ]
};

const fakerGroup = computed(() => {
   if ([...TEXT, ...LONG_TEXT].includes(props.selectedCell.type))
      return 'string';
   else if (NUMBER.includes(props.selectedCell.type))
      return 'number';
   else if (FLOAT.includes(props.selectedCell.type))
      return 'float';
   else if ([...DATE, ...DATETIME].includes(props.selectedCell.type))
      return 'datetime';
   else if (TIME.includes(props.selectedCell.type))
      return 'time';
   else if (UUID.includes(props.selectedCell.type))
      return 'uuid';
   else
      return false;
});

/** Table data tabs can be filtered by the value of a cell (a scalar value: no blobs, JSON or spatial objects) */
const isFilterable = computed(() => {
   if (props.mode !== 'table' || props.selectedRows.length !== 1 || !props.selectedCell) return false;
   const value = props.selectedCell.value;
   return value === null || ['string', 'number', 'bigint', 'boolean'].includes(typeof value);
});

const filterOperators = computed((): TableFilterOperator[] => props.selectedCell?.value === null
   ? ['IS NULL', 'IS NOT NULL']
   : ['=', '!=']);

const filterLabel = (op: TableFilterOperator) => {
   if (op === 'IS NULL' || op === 'IS NOT NULL')
      return `${props.selectedCell.field} ${op}`;
   let value = String(props.selectedCell.value);
   if (value.length > 40) value = `${value.substring(0, 40)}…`;
   return `${props.selectedCell.field} ${op} ${value}`;
};

const filterByValue = (op: TableFilterOperator) => {
   const value = props.selectedCell.value;
   emit('filter-by-value', {
      field: props.selectedCell.field,
      op,
      value: value === null ? '' : typeof value === 'boolean' ? String(Number(value)) : String(value)
   });
   closeContext();
};

const foreignKey = computed(() => {
   if (!props.keyUsage || !props.selectedCell) return null;
   let fieldName = props.selectedCell.field;
   if (fieldName && fieldName.includes('.'))
      fieldName = fieldName.split('.').pop();
   return props.keyUsage.find(key => key.field === fieldName) || null;
});

/** Duplicate, fill, set NULL, go to the foreign key: the group of row actions, when one of them fits */
const hasRowActions = computed(() => {
   const { selectedRows, selectedCell, mode } = props;
   if (selectedRows.length !== 1) return false;
   const editable = selectedCell.isEditable;
   return (editable && mode === 'table') ||
      (editable && !selectedCell.isGenerated) ||
      (!!foreignKey.value && selectedCell.value !== null);
});

const showConfirmModal = () => {
   emit('show-delete-modal');
};

const closeContext = () => {
   emit('close-context');
};

const editCell = () => {
   emit('edit-cell');
   closeContext();
};

const setNull = () => {
   emit('set-null');
   closeContext();
};

const restoreCell = () => {
   emit('restore-cell');
   closeContext();
};

const copyCell = () => {
   emit('copy-cell');
   closeContext();
};

const copyRow = (format: string) => {
   emit('copy-row', format);
   closeContext();
};

/** The values of the column of the cell, in the selected rows */
const copyValues = (format: ColumnValuesFormat) => {
   emit('copy-values', format);
   closeContext();
};

const duplicateRow = () => {
   emit('duplicate-row');
   closeContext();
};

const fillCell = (method: {name: string; group: string}) => {
   emit('fill-cell', { ...method, type: fakerGroup.value });
   closeContext();
};

const goToForeignKey = () => {
   if (foreignKey.value)
      emit('go-to-foreign-key', foreignKey.value);

   closeContext();
};
</script>

<style lang="scss" scoped>
.context-filter-value {
  max-width: 20rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
