<template>
   <div
      class="workspace-table-filter-chips"
      role="group"
      :aria-label="t('database.activeFilters')"
   >
      <BaseIcon
         icon-name="search"
         class="workspace-table-filter-chips-icon"
         :size="16"
         aria-hidden="true"
      />
      <div v-if="filters.mode === 'raw'" class="filter-chip">
         <button
            type="button"
            class="filter-chip-label"
            :title="filters.raw"
            :aria-label="`${t('database.editCondition')}: WHERE ${filters.raw}`"
            :disabled="disabled"
            @click="emit('edit', null)"
         >
            <span class="text-muted">WHERE</span> {{ filters.raw }}
         </button>
         <button
            type="button"
            class="filter-chip-action"
            :title="t('database.removeCondition')"
            :aria-label="t('database.removeCondition')"
            :disabled="disabled"
            @click="emit('remove', 0)"
         >
            <BaseIcon icon-name="x" :size="14" />
         </button>
      </div>
      <template v-else>
         <div
            v-for="(row, index) of filters.rows"
            :key="index"
            class="filter-chip"
            :class="{ 'filter-chip-off': !row.active }"
         >
            <button
               type="button"
               class="filter-chip-action"
               :title="t('database.enableCondition')"
               :aria-label="`${t('database.enableCondition')}: ${filterRowLabel(row)}`"
               :aria-pressed="row.active"
               :disabled="disabled"
               @click="emit('toggle', index)"
            >
               <BaseIcon :icon-name="row.active ? 'checkbox-checked' : 'checkbox'" :size="14" />
            </button>
            <button
               type="button"
               class="filter-chip-label"
               :title="filterRowLabel(row)"
               :aria-label="`${t('database.editCondition')}: ${filterRowLabel(row)}`"
               :disabled="disabled"
               @click="emit('edit', index)"
            >
               {{ filterRowLabel(row) }}
            </button>
            <button
               type="button"
               class="filter-chip-action"
               :title="t('database.removeCondition')"
               :aria-label="`${t('database.removeCondition')}: ${filterRowLabel(row)}`"
               :disabled="disabled"
               @click="emit('remove', index)"
            >
               <BaseIcon icon-name="x" :size="14" />
            </button>
         </div>
      </template>
      <button
         type="button"
         class="btn btn-link btn-sm workspace-table-filter-chips-clear"
         :disabled="disabled"
         @click="emit('clear')"
      >
         {{ t('database.clearFilters') }}
      </button>
   </div>
</template>

<script setup lang="ts">
import { TableFilterState } from 'common/interfaces/tableApis';
import { Prop } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { filterRowLabel } from '@/libs/tableFilters';

const { t } = useI18n();

/** Applied filters of a table data tab, one chip per condition */
defineProps({
   filters: Object as Prop<TableFilterState>,
   disabled: Boolean
});

const emit = defineEmits<{
   edit: [index: number | null];
   toggle: [index: number];
   remove: [index: number];
   clear: [];
}>();
</script>

<style lang="scss" scoped>
.workspace-table-filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.4rem;
  width: 100%;
  // Same side padding as the toolbar above, so the icon lines up with its buttons
  padding: 0 0.6rem 0.3rem;
  font-size: 0.7rem;
}

.workspace-table-filter-chips-icon {
  opacity: 0.7;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  max-width: 24rem;
  height: 1.2rem;
  border: var(--border-width) solid var(--border);
  border-radius: $border-radius;
  background: var(--bg-surface);

  button {
    height: 100%;
    padding: 0 0.2rem;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:hover:not(:disabled) {
      color: var(--primary-color);
    }

    &:disabled {
      cursor: default;
      opacity: 0.6;
    }
  }

  .filter-chip-action {
    display: inline-flex;
    align-items: center;
  }

  .filter-chip-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &.filter-chip-off .filter-chip-label {
    text-decoration: line-through;
    opacity: 0.6;
  }
}

.workspace-table-filter-chips-clear {
  height: 1.2rem;
  padding: 0 0.2rem;
  font-size: 0.7rem;
}
</style>
