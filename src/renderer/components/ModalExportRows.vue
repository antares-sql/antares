<template>
   <ConfirmModal
      :confirm-text="t('database.export')"
      @confirm="confirm"
      @hide="emit('hide')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="file+up"
               class="mr-1"
               :size="24"
            />
            <span class="cut-text">{{ t('database.exportFormat', { format: FORMAT_NAMES[format] }) }}</span>
         </div>
      </template>
      <template #body>
         <div v-if="total && shown !== null && format !== 'parquet'" class="form-group">
            <label class="form-radio">
               <input
                  v-model="all"
                  type="radio"
                  name="export-rows"
                  :value="false"
               ><i class="form-icon" /> {{ t('database.shownRows', { rows: localeString(shown) }, shown) }}
            </label>
            <label class="form-radio">
               <input
                  v-model="all"
                  type="radio"
                  name="export-rows"
                  :value="true"
               ><i class="form-icon" /> {{ allRowsLabel }}
            </label>
         </div>
         <div v-if="all && (isLarge || isOverExcel)" class="export-rows-warnings">
            <p v-if="isLarge" class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning warning-icon"
                  :size="18"
               />
               <span>{{ t(total.count === null ? 'database.exportRowsUnknown' : 'database.exportRowsTakesTime') }}</span>
            </p>
            <p v-if="isOverExcel" class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning warning-icon"
                  :size="18"
               />
               <span>{{ t('database.exportRowsOverExcel', { rows: localeString(EXCEL_MAX_ROWS) }) }}</span>
            </p>
         </div>

         <div v-if="format === 'csv'">
            <div class="h6 mt-2 mb-2">
               {{ t('application.csvExportOptions') }}
            </div>
            <div class="form-group">
               <label class="form-label">{{ t('application.csvFieldDelimiter') }}</label>
               <input
                  v-model="csvOptions.fieldDelimiter"
                  type="text"
                  class="form-input"
               >
            </div>
            <div class="form-group">
               <label class="form-label">{{ t('application.csvStringDelimiter') }}</label>
               <BaseSelect
                  v-model="csvOptions.stringDelimiter"
                  class="form-select"
                  :options="[
                     { value: '', label: t('general.none') },
                     { value: 'single', label: t('general.singleQuote') },
                     { value: 'double', label: t('general.doubleQuote') }
                  ]"
               />
            </div>
            <div class="form-group">
               <label class="form-label">{{ t('application.csvLinesTerminator') }}</label>
               <textarea
                  v-model="csvOptions.linesTerminator"
                  class="form-input"
                  :style="'resize: none'"
                  rows="1"
               />
            </div>
            <div class="form-group">
               <label class="form-switch" @click.prevent="csvOptions.header = !csvOptions.header">
                  <input type="checkbox" :checked="csvOptions.header">
                  <i class="form-icon" /> {{ t('application.csvIncludeHeader') }}
               </label>
            </div>
         </div>

         <div v-if="format === 'sql' && (sqlChunks || autoIncrement.length)" class="h6 mt-2 mb-2">
            {{ t('database.sqlExportOptions') }}
         </div>
         <div v-if="format === 'sql' && sqlChunks" class="columns">
            <label class="column col-12 mb-2 cut-text">{{ t('database.targetTable') }}</label>
            <div class="column col-12">
               <input
                  v-model="sqlOptions.targetTable"
                  type="text"
                  class="form-input"
                  :aria-label="t('database.targetTable')"
                  :placeholder="table"
               >
            </div>
            <label class="column col-12 mb-2 mt-4 cut-text">{{ t('database.newInsertStmtEvery') }}:</label>
            <div class="column col-6">
               <input
                  v-model.number="sqlOptions.sqlInsertAfter"
                  type="number"
                  class="form-input"
                  :aria-label="t('database.newInsertStmtEvery')"
               >
            </div>
            <div class="column col-6">
               <BaseSelect
                  v-model="sqlOptions.sqlInsertDivider"
                  class="form-select"
                  :aria-label="t('database.newInsertStmtEvery')"
                  :options="[{ value: 'bytes', label: 'KiB' }, { value: 'rows', label: t('database.row', 2) }]"
               />
            </div>
         </div>
         <div
            v-if="format === 'sql' && autoIncrement.length"
            class="form-group"
            :class="{'mt-2': sqlChunks}"
         >
            <label class="form-checkbox" @click.prevent="includeAutoIncrement = !includeAutoIncrement">
               <input type="checkbox" :checked="includeAutoIncrement">
               <i class="form-icon" /> {{ t('database.includeAutoIncrement', { columns: autoIncrement.join(', ') }) }}
            </label>
         </div>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { computed, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { useFilters } from '@/composables/useFilters';
import { RowsExportFormat } from '@/composables/useRowsExport';
import { EXCEL_MAX_ROWS, ExportChoice, ExportTotal, isLargeExport } from '@/libs/exportRows';
import { useSettingsStore } from '@/stores/settings';

const FORMAT_NAMES: Record<RowsExportFormat, string> = { csv: 'CSV', json: 'JSON', sql: 'SQL', php: 'PHP', md: 'Markdown', parquet: 'Parquet' };

/**
 * Before an export to a file: which rows (when the grid doesn't hold them all), what it can cost, the options of the format.
 * Parquet always writes all the rows: only the warning
 */
const props = defineProps({
   format: { type: String as PropType<RowsExportFormat>, required: true },
   /** Rows in the grid, null when the export doesn't start from one: always all the rows */
   shown: { type: Number, default: null },
   /** Null when the grid holds all the rows, or when their count is not known without a grid */
   total: { type: Object as PropType<ExportTotal>, default: null },
   table: { type: String, default: '' },
   /** The SQL INSERT can be split (engines with `exportByChunks`) */
   sqlChunks: { type: Boolean, default: false },
   /** Names of the auto increment columns, which the SQL INSERT can leave out */
   autoIncrement: { type: Array as PropType<string[]>, default: () => [] as string[] }
});

const emit = defineEmits<{(e: 'confirm', choice: ExportChoice): void;
   (e: 'hide'): void;
}>();

const { t } = useI18n();
const { localeString } = useFilters();
const settingsStore = useSettingsStore();

const all = ref(props.format === 'parquet' || props.shown === null || !!props.total);
const csvOptions = ref({ ...settingsStore.csvOptions });
const sqlOptions = ref({ sqlInsertAfter: 250, sqlInsertDivider: 'bytes' as 'bytes' | 'rows', targetTable: '' });
const includeAutoIncrement = ref(true);

const allRowsLabel = computed(() => {
   const { count, estimate, capped } = props.total;
   if (count === null) return t('database.allRowsMoreThan', { rows: localeString(props.shown) });
   if (capped) return t('database.allRowsMoreThan', { rows: localeString(count) });
   return t(estimate ? 'database.allRowsAbout' : 'database.allRowsCount', { rows: localeString(count) });
});

const isLarge = computed(() => isLargeExport(props.total));
const isOverExcel = computed(() => props.format === 'csv' && !!props.total?.count && props.total.count > EXCEL_MAX_ROWS);

const confirm = () => {
   if (props.format === 'csv') settingsStore.changeCsvOptions(csvOptions.value);
   emit('confirm', {
      all: all.value,
      csvOptions: props.format === 'csv' ? { ...csvOptions.value } : undefined,
      sqlOptions: props.format === 'sql' && props.sqlChunks ? { ...sqlOptions.value } : undefined,
      omitAutoIncrement: props.format === 'sql' && props.autoIncrement.length > 0 && !includeAutoIncrement.value
   });
};
</script>

<style lang="scss" scoped>
.export-rows-warnings {
   margin-bottom: 0.4rem;

   p {
      align-items: flex-start;
      margin-bottom: 0.4rem;
   }

   /* Centered on the first line of a text that can wrap */
   .warning-icon {
      flex-shrink: 0;
      margin-top: calc((1lh - 18px) / 2);
   }
}
</style>
