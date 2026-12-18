<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container summary-container p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="chart-kpi"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.dataSummary') }}<span v-if="name" class="summary-name">{{ name }}</span></span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body" :aria-busy="isLoading">
               <div v-if="isLoading" class="summary-loading">
                  <BaseLoader />
               </div>
               <p
                  v-else-if="error"
                  class="summary-error"
                  role="alert"
               >
                  {{ error }}
               </p>
               <template v-else-if="summary">
                  <p class="summary-counts">
                     <span>{{ t('database.row', 2) }}: <b>{{ localeString(summary.rows) }}</b></span>
                     <span>{{ t('database.columns') }}: <b>{{ localeString(summary.columns.length) }}</b></span>
                  </p>
                  <BaseDataTable
                     class="summary-table"
                     :label="t('database.dataSummary')"
                     :columns="columns"
                     :rows="rows"
                     row-names
                  />
               </template>
            </div>
            <div class="modal-footer">
               <button class="btn btn-link" @click.stop="closeModal">
                  {{ isLoading ? t('general.cancel') : t('general.close') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { ColumnSummary, DataSummary, DataSummaryParams } from 'common/interfaces/dataSummary';
import { computed, onBeforeUnmount, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseDataTable from '@/components/BaseDataTable.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Schema from '@/ipc-api/Schema';
import Tables from '@/ipc-api/Tables';
import { DataTableCell, DataTableColumn } from '@/libs/dataTable';
import { shortNumber } from '@/libs/shortNumber';

/** What each column of a table or of a query result contains, over all the rows and not only the ones in the grid */
const props = defineProps({
   uid: String,
   name: String,
   params: Object as PropType<DataSummaryParams>
});

const emit = defineEmits(['close']);

const { t } = useI18n();
const { cutText, localeString } = useFilters();
const { trapRef } = useFocusTrap({ disableAutofocus: true });

const summary = ref<DataSummary>(null);
const error = ref('');
const isLoading = ref(true);

/** Characters of a value: the whole summary has to fit in a small window */
const MAX_LENGTH = 16;

type Measure = Exclude<keyof ColumnSummary, 'name' | 'type'>;

const measures = computed<{ key: Measure; label: string; hint?: string }[]>(() => [
   { key: 'nullPercentage', label: 'NULL' },
   { key: 'distinct', label: `≈ ${t('database.distinctValues')}`, hint: t('database.estimatedValue') },
   { key: 'min', label: t('database.minimum') },
   { key: 'max', label: t('database.maximum') },
   { key: 'average', label: t('database.average') },
   { key: 'deviation', label: t('database.standardDeviation') },
   { key: 'q25', label: '≈ 25%', hint: t('database.quartileHint', { n: 25 }) },
   { key: 'median', label: `≈ ${t('database.median')}`, hint: t('database.quartileHint', { n: 50 }) },
   { key: 'q75', label: '≈ 75%', hint: t('database.quartileHint', { n: 75 }) }
]);

const textOf = (column: ColumnSummary, key: Measure): string => {
   if (column[key] === null) return '–';
   if (key === 'nullPercentage') return `${localeString(column.nullPercentage)}%`;
   if (key === 'distinct') return localeString(column.distinct);
   // Minimum and maximum are values of the column: rounded only when cutting them would hide the exponent
   const isValue = key === 'min' || key === 'max';
   return isValue && (column.average === null || !/e/i.test(column[key])) ? column[key] : shortNumber(column[key]);
};

/** Nothing to tell: what stands out are the other values */
const isQuiet = (column: ColumnSummary, key: Measure) => column[key] === null || (key === 'nullPercentage' && column[key] === 0);

/** The whole value, when the cell doesn't show it */
const titleOf = (column: ColumnSummary, key: Measure) => {
   const value = column[key];
   return typeof value === 'string' && value !== cutText(textOf(column, key), MAX_LENGTH) ? value.slice(0, 1000) : undefined;
};

const columns = computed<DataTableColumn[]>(() => [
   { name: t('database.summaryColumn') },
   { name: t('database.type') },
   ...measures.value.map(({ label, hint }) => ({ name: label, title: hint, isNumeric: true }))
]);

/** Measures of the column have its type, and so its color */
const VALUES: Measure[] = ['min', 'max', 'average', 'q25', 'median', 'q75'];

const rows = computed<DataTableCell[][]>(() => summary.value.columns.map(column => [
   { text: column.name },
   { text: cutText(column.type, 24), title: column.type, type: column.type },
   ...measures.value.map(({ key }) => ({
      text: cutText(textOf(column, key), MAX_LENGTH),
      title: titleOf(column, key),
      type: VALUES.includes(key) ? column.type : undefined,
      isQuiet: isQuiet(column, key)
   }))
]));

const load = async () => {
   const { status, response } = await Tables.getDataSummary({ ...props.params, uid: props.uid });
   isLoading.value = false;
   if (status === 'success') summary.value = response;
   else error.value = String(response);
};

const closeModal = () => {
   // With manual commit, stopping it would undo the changes of the tab not yet committed: it ends on its own
   if (isLoading.value && props.params.autocommit !== false)
      Schema.killTabQuery({ uid: props.uid, tabUid: props.params.tabUid });
   emit('close');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape') closeModal();
};

window.addEventListener('keydown', onKey);
load();
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped lang="scss">
.summary-container {
  width: auto; // As wide as the table
  min-width: min(560px, 94vw);
  max-width: min(1180px, 94vw);
}

.summary-name {
  margin-left: 0.4rem;
  color: var(--primary-color);
  text-transform: none;
}

// Only the table scrolls: its horizontal scrollbar has to stay in sight
.modal-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-bottom: 0;
}

.summary-loading {
  position: relative;
  height: 190px;
}

.summary-counts {
  display: flex;
  gap: 0.8rem;
  margin: 0 0 0.4rem;
  color: var(--text-muted);

  b {
    color: var(--text);
  }
}

.summary-table {
  min-height: 0;
}

.summary-error {
  margin: 0;
  color: var(--error);
  max-height: 50vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
