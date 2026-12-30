<template>
   <div class="diff-list" :style="{ height: `${height}px` }">
      <div class="diff-list-filters">
         <div class="has-icon-right">
            <input
               :value="search"
               class="form-input input-sm"
               type="text"
               :placeholder="t('general.search')"
               :aria-label="t('database.comparison.searchObjects')"
               @input="emit('update:search', ($event.target as HTMLInputElement).value)"
               @keydown.down.prevent="listRef?.focus()"
            >
            <BaseIcon
               v-if="!search"
               class="form-icon"
               icon-name="search"
               :size="18"
            />
            <BaseIcon
               v-else
               v-button="t('general.clear')"
               class="form-icon c-hand"
               icon-name="x"
               :size="18"
               @click="emit('update:search', '')"
            />
         </div>
         <div
            class="diff-statuses"
            role="group"
            :aria-label="t('database.comparison.show')"
         >
            <WorkspaceTabSchemaDiffCheck
               v-if="states?.size"
               :state="allState"
               :label="t('database.comparison.allShown')"
               :title="t('database.comparison.allShown')"
               @toggle="emit('toggle', shownKeys, $event)"
            />
            <button
               v-for="status of DIFF_STATUSES"
               :key="status"
               class="btn btn-sm btn-link diff-status p-vcentered"
               :class="{ 'active': statuses.includes(status) }"
               :title="`${t(`database.comparison.statuses.${status}`)}: ${counts[status]}`"
               :aria-label="`${t(`database.comparison.statuses.${status}`)}: ${counts[status]}`"
               :aria-pressed="statuses.includes(status)"
               @click="toggle(status)"
            >
               <BaseIcon
                  :class="`diff-icon-${status}`"
                  :icon-name="STATUS_ICONS[status]"
                  :size="16"
               />
               <span class="ml-1" aria-hidden="true">{{ counts[status] }}</span>
            </button>
         </div>
      </div>
      <div
         ref="listRef"
         class="diff-rows"
         role="listbox"
         tabindex="0"
         :aria-label="t('database.comparison.title')"
         :aria-activedescendant="activeId"
         @keydown="onKeydown"
      >
         <BaseVirtualScroll
            v-if="listRef"
            ref="scrollRef"
            :items="rows"
            :item-height="rowHeight"
            :visible-height="listRef.clientHeight || height"
            :scroll-element="listRef"
         >
            <template #default="{ items }">
               <template v-for="row of items as ComparisonRow[]" :key="row.key">
                  <div
                     v-if="row.kind === 'group'"
                     class="diff-row diff-group"
                     role="presentation"
                  >
                     <span class="cut-text">{{ typeLabel(row.type) }}</span>
                     <span>({{ row.count }})</span>
                  </div>
                  <div
                     v-else
                     :id="rowId(row.key)"
                     class="diff-row side-item c-hand"
                     :class="{ 'active': row.key === selected }"
                     role="option"
                     :aria-selected="row.key === selected"
                     :aria-checked="ariaChecked(row.key)"
                     :aria-label="rowLabel(row)"
                     :title="rowLabel(row)"
                     @click="emit('update:selected', row.key)"
                  >
                     <template v-if="row.kind === 'summary'">
                        <BaseIcon icon-name="info" :size="16" />
                        <span class="cut-text">{{ t('database.summary') }}</span>
                     </template>
                     <template v-else>
                        <WorkspaceTabSchemaDiffCheck
                           v-if="states?.has(row.key)"
                           :state="states.get(row.key)"
                           is-in-option
                           @toggle="emit('toggle', [row.key], $event)"
                        />
                        <span v-else-if="states" class="diff-no-check" />
                        <BaseIcon
                           :class="`diff-icon-${row.object.status}`"
                           :icon-name="STATUS_ICONS[row.object.status]"
                           :size="16"
                        />
                        <span class="cut-text">{{ objectLabel(row.object) }}</span>
                        <BaseIcon
                           v-if="RISK_ICONS[riskOf(row.key)]"
                           class="diff-row-risk"
                           :class="`diff-risk-${riskOf(row.key)}`"
                           :icon-name="RISK_ICONS[riskOf(row.key)]"
                           :size="16"
                        />
                     </template>
                  </div>
               </template>
            </template>
         </BaseVirtualScroll>
         <p v-if="rows.length === 1 && diff.objects.length" class="diff-no-rows">
            {{ t(search ? 'database.comparison.noMatches' : 'database.comparison.same') }}
         </p>
      </div>
   </div>
</template>

<script setup lang="ts">
import { Customizations } from 'common/interfaces/customizations';
import { DiffStatus, SchemaDiff } from 'common/interfaces/schemaDiff';
import { uidGen } from 'common/libs/uidGen';
import { computed, nextTick, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import WorkspaceTabSchemaDiffCheck from '@/components/WorkspaceTabSchemaDiffCheck.vue';
import { onTextSizeChange } from '@/composables/onTextSizeChange';
import { RISK_ICONS, RiskState } from '@/libs/rowChecks';
import { ComparisonRow, comparisonRows, countStatuses, DIFF_STATUSES, nextRow, objectLabel, objectTypeKey, STATUS_ICONS } from '@/libs/schemaComparison';
import { SelectionState } from '@/libs/schemaMigration';

const props = defineProps({
   diff: { type: Object as PropType<SchemaDiff>, required: true },
   height: { type: Number, required: true },
   customizations: { type: Object as PropType<Customizations>, required: true },
   /** Key of the selected row */
   selected: { type: String, required: true },
   statuses: { type: Array as PropType<DiffStatus[]>, required: true },
   search: { type: String, default: '' },
   /** What is in the migration script, by key of the object */
   states: { type: Map as PropType<Map<string, SelectionState>>, default: null },
   /** By key of the object, the safe ones can be left out */
   risks: { type: Map as PropType<Map<string, RiskState>>, required: true }
});
const emit = defineEmits(['update:selected', 'update:statuses', 'update:search', 'toggle']);
const { t } = useI18n();

const listRef = ref<HTMLDivElement>(null);
const scrollRef = ref<InstanceType<typeof BaseVirtualScroll>>(null);
const listId = uidGen('L');

const counts = computed(() => countStatuses(props.diff.objects));
const rows = computed(() => comparisonRows(props.diff.objects, { statuses: props.statuses, search: props.search }));
const typeLabel = (type: Parameters<typeof objectTypeKey>[0]) => t(objectTypeKey(type, props.customizations), 2);

const indexes = computed(() => new Map(rows.value.map(({ key }, i) => [key, i])));
const rowId = (key: string) => `${listId}-${indexes.value.get(key)}`;
const activeId = computed(() => indexes.value.has(props.selected) ? rowId(props.selected) : undefined);
const riskOf = (key: string) => props.risks.get(key) ?? 'safe';
const rowLabel = (row: ComparisonRow) => {
   if (row.kind !== 'object') return t('database.summary');
   const { status } = row.object;
   const risk = riskOf(row.key);
   return [
      objectLabel(row.object), t(`database.comparison.statuses.${status}`), risk === 'safe' ? '' : t(`database.comparison.risks.${risk}`)
   ].filter(Boolean).join(' · ');
};

/** The ones the filters show: with them a kind of difference is taken in or left out at once */
const shownKeys = computed(() => rows.value.map(({ key }) => key).filter(key => props.states?.has(key)));
const allState = computed((): SelectionState => {
   const shown = shownKeys.value.map(key => props.states.get(key));
   const of = (state: SelectionState['state']) => shown.every(item => item.state === state);
   return { state: !shown.length || of('none') ? 'none' : of('all') ? 'all' : 'some', isLocked: shown.every(({ isLocked }) => isLocked) };
});
const ariaChecked = (key: string) => {
   const state = props.states?.get(key)?.state;
   return state ? ({ all: 'true', some: 'mixed', none: 'false' } as const)[state] : undefined;
};

const toggle = (status: DiffStatus) => emit('update:statuses', props.statuses.includes(status)
   ? props.statuses.filter(shown => shown !== status)
   : [...props.statuses, status]);

// The rows are as high as the text size of the interface wants
const measuredHeight = () => 1.4 * parseFloat(getComputedStyle(document.documentElement).fontSize);
const rowHeight = ref(measuredHeight());
onTextSizeChange(() => {
   rowHeight.value = measuredHeight();
});

watch([rows, rowHeight, () => props.height], async () => {
   await nextTick();
   scrollRef.value?.updateWindow();
});

const reveal = (key: string) => {
   const top = indexes.value.get(key) * rowHeight.value;
   const list = listRef.value;
   if (top < list.scrollTop) list.scrollTop = top;
   else if (top + rowHeight.value > list.scrollTop + list.clientHeight) list.scrollTop = top + rowHeight.value - list.clientHeight;
};

const onKeydown = (event: KeyboardEvent) => {
   if (event.ctrlKey || event.metaKey || event.altKey) return;
   const state = props.states?.get(props.selected);
   if (event.key === ' ' && state) {
      event.preventDefault();
      if (!state.isLocked) emit('toggle', [props.selected], state.state !== 'all');
      return;
   }
   const row = nextRow(rows.value, props.selected, event.key);
   if (!row) return;
   event.preventDefault();
   emit('update:selected', row.key);
   reveal(row.key);
};
</script>

<style lang="scss" scoped>
.diff-list {
  display: flex;
  flex-direction: column;
  flex: 0 0 min(16rem, 38%);
  min-width: 0;
  border-right: var(--border-width) solid var(--separator);
}

.diff-list-filters {
  padding: 0.4rem;
}

.diff-statuses {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem;
  margin-top: 0.4rem;

  .diff-check {
    margin-left: 0.4rem;
  }

  .diff-status {
    padding: 0 0.3rem;
    color: inherit;
    opacity: 0.5;

    &.active {
      background: var(--bg-hover-strong);
      opacity: 1;
    }
  }
}

.diff-rows {
  flex: 1;
  min-height: 0;
  padding: 0 0.4rem 0.4rem;
  overflow: auto;
}

.diff-row {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  height: 1.4rem;
  padding: 0 0.4rem;

  > .antares-icon {
    flex: none;
  }
}

.diff-no-check {
  flex: none;
  width: 0.8rem;
}

.diff-group {
  font-size: 0.7rem;
  color: var(--text-muted);
}

.diff-row-risk {
  margin-left: auto;
}

.diff-no-rows {
  margin: 0.4rem;
  color: var(--text-muted);
}
</style>
