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
         <div v-if="total && format !== 'parquet'" class="form-group">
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

         <div v-if="format === 'csv'" class="columns">
            <div class="column col-12 h6 mt-2 mb-2">
               {{ t('application.csvExportOptions') }}
            </div>
            <div class="form-group column col-12 columns col-gapless">
               <div class="column col-5">
                  <label class="form-label cut-text">{{ t('application.csvFieldDelimiter') }}:</label>
               </div>
               <div class="column col-7">
                  <input
                     v-model="csvOptions.fieldDelimiter"
                     type="text"
                     class="form-input"
                  >
               </div>
            </div>
            <div class="form-group column col-12 columns col-gapless">
               <div class="column col-5">
                  <label class="form-label cut-text">{{ t('application.csvStringDelimiter') }}:</label>
               </div>
               <div class="column col-7">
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
            </div>
            <div class="form-group column col-12 columns col-gapless">
               <div class="column col-5">
                  <label class="form-label cut-text">{{ t('application.csvLinesTerminator') }}:</label>
               </div>
               <div class="column col-7">
                  <textarea
                     v-model="csvOptions.linesTerminator"
                     class="form-input"
                     :style="'resize: none'"
                     rows="1"
                  />
               </div>
            </div>
            <div class="form-group column col-12 columns col-gapless">
               <div class="column col-5">
                  <label class="form-label">
                     {{ t('application.csvIncludeHeader') }}
                  </label>
               </div>
               <div class="column col-7">
                  <label
                     class="form-switch d-inline-block"
                     @click.prevent="csvOptions.header = !csvOptions.header"
                  >
                     <input type="checkbox" :checked="csvOptions.header">
                     <i class="form-icon" />
                  </label>
               </div>
            </div>
         </div>

         <div v-if="format === 'sql' && sqlChunks" class="columns">
            <div class="column col-12 h6 mt-2 mb-2">
               {{ t('database.sqlExportOptions') }}
            </div>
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
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { DEFAULT_CSV_OPTIONS } from 'common/libs/exportRows';
import { computed, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { useFilters } from '@/composables/useFilters';
import { RowsExportFormat } from '@/composables/useRowsExport';
import { EXCEL_MAX_ROWS, ExportChoice, ExportTotal, isLargeExport } from '@/libs/exportRows';

const FORMAT_NAMES: Record<RowsExportFormat, string> = { csv: 'CSV', json: 'JSON', sql: 'SQL', php: 'PHP', md: 'Markdown', parquet: 'Parquet' };

/**
 * Before an export to a file: which rows (when the grid doesn't hold them all), what it can cost, the options of the format.
 * Parquet always writes all the rows: only the warning
 */
const props = defineProps({
   format: { type: String as PropType<RowsExportFormat>, required: true },
   /** Rows in the grid */
   shown: { type: Number, required: true },
   /** Null when the grid holds all the rows */
   total: { type: Object as PropType<ExportTotal>, default: null },
   table: { type: String, default: '' },
   /** The SQL INSERT can be split (engines with `exportByChunks`) */
   sqlChunks: { type: Boolean, default: false }
});

const emit = defineEmits<{(e: 'confirm', choice: ExportChoice): void;
   (e: 'hide'): void;
}>();

const { t } = useI18n();
const { localeString } = useFilters();

const all = ref(props.format === 'parquet' || !!props.total);
const csvOptions = ref({ ...DEFAULT_CSV_OPTIONS });
const sqlOptions = ref({ sqlInsertAfter: 250, sqlInsertDivider: 'bytes' as 'bytes' | 'rows', targetTable: '' });

const allRowsLabel = computed(() => {
   const { count, estimate, capped } = props.total;
   if (count === null) return t('database.allRowsMoreThan', { rows: localeString(props.shown) });
   if (capped) return t('database.allRowsMoreThan', { rows: localeString(count) });
   return t(estimate ? 'database.allRowsAbout' : 'database.allRowsCount', { rows: localeString(count) });
});

const isLarge = computed(() => isLargeExport(props.total));
const isOverExcel = computed(() => props.format === 'csv' && !!props.total?.count && props.total.count > EXCEL_MAX_ROWS);

const confirm = () => {
   emit('confirm', {
      all: all.value,
      csvOptions: props.format === 'csv' ? { ...csvOptions.value } : undefined,
      sqlOptions: props.format === 'sql' && props.sqlChunks ? { ...sqlOptions.value } : undefined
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
