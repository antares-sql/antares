<template>
   <div class="column col-8 export-tables">
      <div class="columns mb-2 mt-1 p-vcentered">
         <div class="column has-icon-right">
            <input
               v-model="searchTerm"
               class="form-input input-sm"
               type="text"
               :aria-label="t('database.searchTables')"
               :placeholder="t('database.searchTables')"
            >
            <BaseIcon
               v-if="!searchTerm"
               icon-name="search"
               class="form-icon pr-2"
               :size="18"
            />
            <BaseIcon
               v-else
               v-button="t('general.clear')"
               icon-name="backspace"
               class="form-icon c-hand pr-2"
               :size="18"
               @click="searchTerm = ''"
            />
         </div>
         <div class="column col-auto col-ml-auto">
            <button
               class="btn btn-dark btn-sm pt-1"
               :title="t('general.refresh')"
               @click="emit('refresh')"
            >
               <BaseIcon icon-name="refresh" :size="15" />
            </button>
            <button
               class="btn btn-dark btn-sm mx-1 pt-1"
               :title="t('database.uncheckAllTables')"
               :disabled="isRefreshing"
               @click="checkAll(false)"
            >
               <BaseIcon icon-name="checkbox" :size="15" />
            </button>
            <button
               class="btn btn-dark btn-sm pt-1"
               :title="t('database.checkAllTables')"
               :disabled="isRefreshing"
               @click="checkAll(true)"
            >
               <BaseIcon icon-name="checkbox-checked" :size="15" />
            </button>
         </div>
      </div>
      <div class="workspace-query-results">
         <div class="table table-hover">
            <div class="thead">
               <div class="tr text-center">
                  <div class="th no-border" :style="'width: 50%;'" />
                  <div
                     v-for="{ option, label } in columns"
                     :key="option"
                     class="th no-border"
                  >
                     <label
                        class="form-checkbox m-0 px-2 form-inline"
                        @click.prevent="toggleAll(option)"
                     >
                        <input
                           type="checkbox"
                           :aria-label="label"
                           :indeterminate="optionStatus(option) === 2"
                           :checked="!!optionStatus(option)"
                        >
                        <i class="form-icon" />
                     </label>
                  </div>
               </div>
               <div class="tr">
                  <div class="th" :style="'width: 50%;'">
                     <div class="table-column-title">
                        <span>{{ t('database.table') }}</span>
                     </div>
                  </div>
                  <div
                     v-for="{ option, label } in columns"
                     :key="option"
                     class="th text-center"
                  >
                     <div class="table-column-title">
                        <span>{{ label }}</span>
                     </div>
                  </div>
               </div>
            </div>

            <div class="tbody">
               <div
                  v-for="item in filteredTables"
                  :key="item.table"
                  class="tr"
                  :class="{'selected': item.table === selectedTable}"
               >
                  <div class="td">
                     {{ item.table }}
                  </div>
                  <div
                     v-for="{ option, label } in columns"
                     :key="option"
                     class="td text-center"
                  >
                     <label class="form-checkbox m-0 px-2 form-inline">
                        <input
                           v-model="item[option]"
                           type="checkbox"
                           :aria-label="`${item.table}: ${label}`"
                           @change="tiesStructure && withStructure(item, option, !isCopy)"
                        ><i class="form-icon" />
                     </label>
                  </div>
               </div>
            </div>
         </div>
         <p
            v-if="searchTerm && !filteredTables.length"
            class="text-center text-gray mt-2"
            role="status"
         >
            {{ t('database.noMatchingTables') }}
         </p>
      </div>
   </div>
</template>

<script setup lang="ts">
import { TableParams } from 'common/interfaces/exporter';
import { computed, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { withStructure } from '@/libs/copyTarget';

/** Tables of the export window: what to export of each one (`tables` is changed in place) */
const props = defineProps({
   tables: { type: Array as PropType<TableParams[]>, required: true },
   selectedTable: { type: String, default: undefined },
   isRefreshing: { type: Boolean, default: false },
   /** To another connection: no DROP */
   isCopy: { type: Boolean, default: false },
   /** No rows without their table */
   tiesStructure: { type: Boolean, default: false }
});
const emit = defineEmits(['refresh']);
const { t } = useI18n();

type TableOption = 'includeStructure' | 'includeContent' | 'includeDropStatement';

const columns = computed<{ option: TableOption; label: string }[]>(() => [
   { option: 'includeStructure', label: t('database.structure') },
   { option: 'includeContent', label: t('general.content') },
   ...(props.isCopy ? [] : [{ option: 'includeDropStatement' as const, label: t('database.drop') }])
]);

const searchTerm = ref('');
/** Tables whose name contains the search term (case insensitive): the header and the check buttons act on these */
const filteredTables = computed(() => {
   const term = searchTerm.value.trim().toLowerCase();
   if (!term) return props.tables;
   return props.tables.filter(item => item.table.toLowerCase().includes(term));
});
/** 1 = all the listed tables have the option, 2 = some, 0 = none */
const optionStatus = (option: TableOption) => {
   const listed = filteredTables.value;
   if (listed.length && listed.every(item => item[option])) return 1;
   else if (listed.some(item => item[option])) return 2;
   else return 0;
};

/** Sets options of the listed tables only (the search filter hides the others) */
const checkAll = (value: boolean) => {
   for (const item of filteredTables.value)
      Object.assign(item, { includeStructure: value, includeContent: value, includeDropStatement: value });
};

const toggleAll = (option: TableOption) => {
   const value = optionStatus(option) !== 1;
   for (const item of filteredTables.value) {
      item[option] = value;
      if (props.tiesStructure) withStructure(item, option, !props.isCopy);
   }
};
</script>

<style lang="scss" scoped>
.export-tables {
  display: flex;
  flex-direction: column;
  flex: 1;
}

.workspace-query-results {
  flex: 1 0 1px;

  .table {
    width: 100% !important;
  }

  .form-checkbox {
    min-height: 0.8rem;
    padding: 0;

    .form-icon {
      top: 0.1rem;
    }
  }
}
</style>
