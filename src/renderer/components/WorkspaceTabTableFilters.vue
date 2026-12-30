<template>
   <form
      :id="id"
      ref="root"
      class="workspace-table-filters"
      role="dialog"
      :aria-label="t('database.filters')"
      @submit.prevent="apply"
      @keydown.esc="onEscape"
   >
      <div class="workspace-table-filters-header">
         <div class="btn-group" role="group">
            <button
               type="button"
               class="btn btn-sm"
               :class="draft.mode === 'builder' ? 'btn-primary' : 'btn-dark'"
               :aria-pressed="draft.mode === 'builder'"
               @click="setMode('builder')"
            >
               {{ t('database.conditions') }}
            </button>
            <button
               type="button"
               class="btn btn-sm"
               :class="draft.mode === 'raw' ? 'btn-primary' : 'btn-dark'"
               :aria-pressed="draft.mode === 'raw'"
               @click="setMode('raw')"
            >
               SQL WHERE
            </button>
         </div>
         <button
            type="button"
            class="btn btn-sm btn-link"
            :disabled="!hasContent"
            @click="clear"
         >
            {{ t('general.clear') }}
         </button>
      </div>

      <div v-if="draft.mode === 'builder'" class="workspace-table-filters-rows">
         <div
            v-for="(row, index) of draft.rows"
            :key="index"
            ref="rowEls"
            class="workspace-table-filters-row"
            role="group"
            :aria-label="t('database.conditionNumber', { n: index + 1 })"
         >
            <label class="form-checkbox my-0" :title="t('database.enableCondition')">
               <input
                  v-model="row.active"
                  type="checkbox"
                  :aria-label="t('database.enableCondition')"
               ><i class="form-icon" />
            </label>
            <BaseSelect
               v-model="row.field"
               class="form-select ml-2 col-auto select-sm"
               :options="fields"
               option-track-by="name"
               option-label="name"
               :aria-label="t('database.field')"
            />
            <BaseSelect
               v-model="row.op"
               class="form-select ml-2 col-auto select-sm"
               :options="operators"
               :aria-label="t('database.operator')"
            />
            <div class="workspace-table-filters-row-value ml-2">
               <input
                  v-if="!NO_VALUE_OPERATORS.includes(row.op)"
                  v-model="row.value"
                  type="text"
                  class="form-input input-sm"
                  data-filter-value
                  :placeholder="row.op === 'IN' || row.op === 'NOT IN' ? 'a, b, c' : ''"
                  :aria-label="t('general.value')"
               >
               <input
                  v-if="row.op === 'BETWEEN'"
                  v-model="row.value2"
                  type="text"
                  class="form-input ml-2 input-sm"
                  :aria-label="t('general.value')"
               >
            </div>
            <button
               class="btn btn-sm btn-dark mr-0 ml-2"
               type="button"
               :title="t('database.removeCondition')"
               :aria-label="t('database.removeCondition')"
               @click="removeRow(index)"
            >
               <BaseIcon
                  icon-name="circle-minus"
                  class="mt-1"
                  :size="16"
               />
            </button>
         </div>
      </div>

      <div
         v-else
         class="workspace-table-filters-raw"
         @keydown.ctrl.enter.prevent="apply"
         @keydown.meta.enter.prevent="apply"
      >
         <QueryEditor
            ref="rawEditor"
            v-model="draft.raw"
            bordered
            :workspace="workspace"
            :schema="schema"
            :height="90"
            :aria-label="t('database.whereCondition')"
         />
      </div>

      <div class="workspace-table-filters-buttons">
         <button
            v-if="draft.mode === 'builder'"
            class="btn btn-sm btn-dark workspace-table-filters-add"
            type="button"
            @click="addRow"
         >
            <BaseIcon
               icon-name="circle-plus"
               class="mr-1"
               :size="16"
            />
            {{ t('database.addCondition') }}
         </button>
         <small v-else class="text-muted">{{ t('database.rawWhereHint') }}</small>
         <button
            class="btn btn-sm btn-link workspace-table-filters-cancel"
            type="button"
            @click="emit('close')"
         >
            {{ t('general.cancel') }}
         </button>
         <button
            class="btn btn-sm btn-primary ml-2"
            type="submit"
            :disabled="isQuering"
         >
            {{ t('general.filter') }}
         </button>
      </div>
   </form>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ClientCode, TableField } from 'common/interfaces/antares';
import { TableFilterOperator, TableFilterState } from 'common/interfaces/tableApis';
import { computed, nextTick, onMounted, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import QueryEditor from '@/components/QueryEditor.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { newFilterRow, NO_VALUE_OPERATORS } from '@/libs/tableFilters';
import { Workspace } from '@/stores/workspaces';

const { t } = useI18n();

/**
 * Filter editor shown in the popover of a table data tab. It edits a draft (v-model):
 * nothing runs until "Filter", and closing it keeps the draft for the next time.
 */
const props = defineProps({
   id: String,
   fields: Array as Prop<TableField[]>,
   connClient: String as Prop<ClientCode>,
   workspace: Object as Prop<Workspace>,
   schema: String,
   isQuering: Boolean,
   /** Row to focus when the editor opens (opened from a chip) */
   focusRow: { type: Number, default: null }
});

const draft = defineModel<TableFilterState>({ required: true });

const emit = defineEmits(['apply', 'close']);

const root: Ref<HTMLFormElement> = ref(null);
const rowEls: Ref<HTMLDivElement[]> = ref([]);
const rawEditor: Ref<InstanceType<typeof QueryEditor>> = ref(null);

const operators: TableFilterOperator[] = customizations[props.connClient].operators;

const hasContent = computed(() => draft.value.mode === 'raw'
   ? !!draft.value.raw.trim()
   : draft.value.rows.length > 0);

const focusRowEl = async (index: number) => {
   await nextTick();
   const rowEl = rowEls.value[index];
   if (!rowEl) return;
   const target = rowEl.querySelector<HTMLElement>('[data-filter-value]') ?? rowEl.querySelector<HTMLElement>('input, button');
   target?.focus();
};

const focusFirst = async () => {
   if (draft.value.mode === 'raw') {
      await nextTick();
      rawEditor.value?.focus();
   }
   else
      focusRowEl(props.focusRow ?? Math.max(draft.value.rows.length - 1, 0));
};

const addRow = () => {
   draft.value.rows.push(newFilterRow(props.fields[0]?.name ?? ''));
   if (isKeyboardModality())
      focusRowEl(draft.value.rows.length - 1);
};

const removeRow = (i: number) => {
   draft.value.rows.splice(i, 1);
   if (isKeyboardModality()) {
      if (draft.value.rows.length)
         focusRowEl(Math.min(i, draft.value.rows.length - 1));
      else
         root.value?.querySelector<HTMLElement>('.workspace-table-filters-add')?.focus();
   }
};

const setMode = (mode: TableFilterState['mode']) => {
   draft.value.mode = mode;
   if (mode === 'builder' && !draft.value.rows.length)
      draft.value.rows.push(newFilterRow(props.fields[0]?.name ?? ''));
};

const clear = () => {
   if (draft.value.mode === 'raw')
      draft.value.raw = '';
   else
      draft.value.rows = [newFilterRow(props.fields[0]?.name ?? '')];
};

const apply = () => {
   if (props.isQuering) return;
   emit('apply');
};

const onEscape = (e: KeyboardEvent) => {
   // Escape already used inside (a select list, the editor autocompletion)
   if (e.defaultPrevented) return;
   e.preventDefault();
   emit('close');
};

onMounted(() => {
   if (draft.value.mode === 'builder' && !draft.value.rows.length)
      draft.value.rows.push(newFilterRow(props.fields[0]?.name ?? ''));

   if (isKeyboardModality() || props.focusRow !== null)
      focusFirst();
});
</script>

<style lang="scss">
.workspace-table-filters {
  position: absolute;
  top: 0;
  left: 0.6rem;
  z-index: 20;
  width: min(46rem, calc(100% - 1.2rem));
  padding: 0.4rem 0.6rem;
  background: var(--bg-raised);
  border: var(--border-width) solid var(--border);
  border-radius: $border-radius;
  box-shadow: 0 0.2rem 0.6rem color-mix(in srgb, var(--shadow-color) 35%, transparent);
  white-space: normal;
}

.workspace-table-filters-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 0.4rem;
}

.workspace-table-filters-rows {
  max-height: 50vh;
  overflow-y: auto;
}

.workspace-table-filters-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 0.4rem;
}

.workspace-table-filters-row-value {
  width: 100%;
  display: flex;
}

.workspace-table-filters-add {
  display: inline-flex;
  align-items: center;
}

.workspace-table-filters-raw {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.workspace-table-filters-buttons {
  display: flex;
  align-items: center;
  padding-top: 0.4rem;

  .workspace-table-filters-cancel {
    margin-left: auto;
  }
}

// The rows already end with their own bottom padding
.workspace-table-filters-rows + .workspace-table-filters-buttons {
  padding-top: 0;
}
</style>
