<template>
   <div
      :id="id"
      class="workspace-table-columns"
      role="dialog"
      :aria-label="t('database.columnsVisibility')"
      :style="{ insetInlineStart: `${start}px` }"
      @keydown.esc="onEscape"
   >
      <input
         ref="searchInput"
         v-model="search"
         type="search"
         class="form-input input-sm"
         :placeholder="t('database.searchColumns')"
         :aria-label="t('database.searchColumns')"
      >
      <div class="workspace-table-columns-list" role="group">
         <label
            v-for="field in shownFields"
            :key="field.name"
            class="form-checkbox workspace-table-columns-item"
            :title="[`${field.name} (${field.type})`, ...columnKeyLines(field)].join('\n')"
         >
            <input
               type="checkbox"
               :checked="!hiddenSet.has(field.name)"
               :disabled="!hiddenSet.has(field.name) && visibleCount === 1"
               @change="toggle(field.name)"
            ><i class="form-icon" />
            <span v-if="columnKeyTypes(field).length" class="d-flex mr-1">
               <TableKeys :field="field" />
            </span>
            <span class="cut-text">{{ field.name }}</span>
            <small class="workspace-table-columns-type" :class="columnTypeClass(field.type)">{{ field.type }}</small>
         </label>
         <div v-if="!shownFields.length" class="workspace-table-columns-empty text-muted">
            {{ t('database.noColumnsFound') }}
         </div>
      </div>
      <div class="workspace-table-columns-footer">
         <small class="text-muted">{{ t('database.visibleColumns', { n: visibleCount, total: fields.length }) }}</small>
         <button
            type="button"
            class="btn btn-sm btn-link ml-auto"
            :disabled="!hidden.length"
            @click="hidden = []"
         >
            {{ t('database.showAll') }}
         </button>
         <button
            type="button"
            class="btn btn-sm btn-link"
            @click="hidden = columnsToHideAll(fields)"
         >
            {{ t('database.hideAll') }}
         </button>
      </div>
   </div>
</template>

<script setup lang="ts">
import { TableField } from 'common/interfaces/antares';
import { computed, onMounted, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import TableKeys from '@/components/WorkspaceTabTableKeys.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { columnKeyLines, columnKeyTypes } from '@/libs/columnKeys';
import { columnTypeClass } from '@/libs/columnType';
import { columnsToHideAll } from '@/libs/tableColumns';

const { t } = useI18n();

/** Columns of a table data tab to show or hide: changes apply at once, no query runs */
const props = defineProps({
   id: String,
   fields: Array as Prop<TableField[]>,
   /** Distance from the left edge of the anchor, to open under the toggle */
   /** Distance from the side where the lines start (the right one in RTL) */
   start: { type: Number, default: 0 }
});

const hidden = defineModel<string[]>({ required: true });

const emit = defineEmits(['close']);

const searchInput: Ref<HTMLInputElement> = ref(null);
const search = ref('');

const hiddenSet = computed(() => new Set(hidden.value));
const visibleCount = computed(() => props.fields.filter(field => !hiddenSet.value.has(field.name)).length);

const shownFields = computed(() => {
   const term = search.value.trim().toLowerCase();
   return term ? props.fields.filter(field => field.name.toLowerCase().includes(term)) : props.fields;
});

const toggle = (name: string) => {
   hidden.value = hiddenSet.value.has(name)
      ? hidden.value.filter(col => col !== name)
      : [...hidden.value, name];
};

const onEscape = (e: KeyboardEvent) => {
   if (e.defaultPrevented) return;
   // The first Escape clears the search
   if (search.value && e.target === searchInput.value) {
      e.preventDefault();
      search.value = '';
      return;
   }
   e.preventDefault();
   emit('close');
};

onMounted(() => {
   if (isKeyboardModality())
      searchInput.value?.focus();
});
</script>

<style lang="scss">
.workspace-table-columns {
  position: absolute;
  top: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  width: min(20rem, calc(100% - 1.2rem));
  padding: 0.4rem 0.6rem;
  background: var(--bg-raised);
  border: var(--border-width) solid var(--border);
  border-radius: $border-radius;
  box-shadow: 0 0.2rem 0.6rem color-mix(in srgb, var(--shadow-color) 35%, transparent);
  white-space: normal;
}

.workspace-table-columns-list {
  max-height: 50vh;
  overflow-y: auto;
}

.workspace-table-columns-item.form-checkbox {
  display: flex;
  align-items: center;
  margin: 0;
  font-size: 0.7rem;

  .cut-text {
    flex: 1;
    min-width: 0;
  }
}

.workspace-table-columns-type {
  margin-left: 0.4rem;
  font-size: 0.6rem;
}

.workspace-table-columns-empty {
  padding: 0.2rem 0;
  font-size: 0.7rem;
}

.workspace-table-columns-footer {
  display: flex;
  align-items: center;

  .ml-auto {
    margin-left: auto;
  }
}
</style>
