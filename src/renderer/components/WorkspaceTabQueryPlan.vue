<template>
   <div class="query-plan">
      <div class="query-plan__toolbar">
         <span class="query-plan__summary">
            <BaseIcon
               :icon-name="shown.analyzed ? 'timer' : 'list+search'"
               :size="18"
               class="mr-1"
            />
            {{ summary }}
         </span>
         <button
            v-if="costliest.length"
            class="btn btn-link btn-sm d-flex"
            @click="focusNode(costliest[0], true)"
         >
            <BaseIcon
               icon-name="target"
               :size="16"
               class="mr-1"
            />
            {{ t('database.goToCostliestStep') }}
         </button>
         <template v-if="comparison">
            <button
               class="btn btn-link btn-sm d-flex"
               :class="{ 'active': showingPrevious }"
               :aria-pressed="showingPrevious ? 'true' : 'false'"
               :title="t('database.previousPlanHint')"
               @click="showingPrevious = !showingPrevious"
            >
               <BaseIcon
                  icon-name="history"
                  :size="16"
                  class="mr-1"
               />
               {{ t('database.previousPlan') }}
            </button>
            <span class="query-plan__compare" :title="comparisonText">{{ comparisonText }}</span>
         </template>
         <span class="query-plan__spacer" />
         <button
            v-if="canAskAgent !== null"
            v-tooltip="{ content: askAgentBlocked, disabled: !askAgentBlocked }"
            class="btn btn-link btn-sm d-flex"
            :class="{ 'is-busy': !!askAgentBlocked }"
            :aria-disabled="askAgentBlocked ? 'true' : undefined"
            @click="!askAgentBlocked && emit('ask-agent')"
         >
            <BaseIcon
               icon-name="chat+spark"
               :size="16"
               class="mr-1"
            />
            {{ t('database.askAgent') }}
         </button>
         <button
            v-if="canAnalyze !== null"
            v-tooltip="{ content: analyzeBlocked, disabled: !analyzeBlocked }"
            class="btn btn-dark btn-sm d-flex"
            :class="{ 'loading': isMeasuring, 'is-busy': !!analyzeBlocked }"
            :aria-disabled="analyzeBlocked ? 'true' : undefined"
            @click="!analyzeBlocked && emit('analyze')"
         >
            <BaseIcon
               icon-name="timer"
               :size="16"
               class="mr-1"
            />
            {{ plan.analyzed ? t('database.measureAgain') : t('database.measureRealTimings') }}
         </button>
      </div>
      <div
         ref="bodyEl"
         class="query-plan__body"
         :style="{ height: `${bodyHeight}px` }"
      >
         <ul
            ref="treeEl"
            class="query-plan__tree"
            role="tree"
            :aria-label="t('database.queryPlan')"
            @keydown="onKeydown"
         >
            <li
               v-for="row in visibleRows"
               :key="row.id"
               role="treeitem"
               class="query-plan__row"
               :class="{ 'is-selected': row.id === selectedId, 'is-costly': rankOf(row.node) > 0, 'is-removed': markOf(row.node) === 'removed' }"
               :aria-label="rowLabel(row.node)"
               :aria-level="row.depth + 1"
               :aria-expanded="row.node.children.length ? !collapsed.has(row.id) : undefined"
               :aria-selected="row.id === selectedId"
               :tabindex="row.id === selectedId ? 0 : -1"
               :data-plan-node="row.id"
               @click="select(row.id)"
            >
               <span class="query-plan__name" :style="{ paddingLeft: `${row.depth * 1.1}rem` }">
                  <span
                     v-if="row.node.children.length"
                     class="query-plan__toggle"
                     aria-hidden="true"
                     @click.stop="toggle(row.id)"
                  >
                     <BaseIcon :icon-name="collapsed.has(row.id) ? 'chevron-right' : 'chevron-down'" :size="16" />
                  </span>
                  <span v-else class="query-plan__toggle" />
                  <span class="query-plan__operation">{{ row.node.operation }}</span>
                  <span
                     v-if="row.node.object && !mentions(row.node.operation, row.node.object)"
                     class="query-plan__object"
                     :title="row.node.object"
                  >{{ row.node.object }}</span>
                  <span
                     v-if="row.node.index && !mentions(row.node.operation, row.node.index)"
                     class="query-plan__index"
                     :title="row.node.index"
                  >{{ row.node.index }}</span>
                  <span
                     v-if="rankOf(row.node)"
                     class="query-plan__costly"
                     :title="t('database.costliestStep', { n: rankOf(row.node) })"
                  >
                     <BaseIcon icon-name="target" :size="14" />
                     {{ t('database.costliestStepShort', { n: rankOf(row.node) }) }}
                  </span>
                  <span
                     v-if="markOf(row.node)"
                     class="query-plan__change"
                     :title="markHint(row.node)"
                  >{{ markLabel(row.node) }}</span>
               </span>
               <span class="query-plan__rows" :title="rowsTitle(row.node)">{{ rowsText(row.node) }}</span>
               <span v-if="hasShares" class="query-plan__share">
                  <span class="query-plan__bar"><span :style="{ width: `${Math.round(shareOf(row.node) * 100)}%` }" /></span>
                  <span class="query-plan__percent">{{ percentText(row.node) }}</span>
               </span>
            </li>
         </ul>
         <div
            v-if="selectedNode"
            class="query-plan__details"
            role="region"
            :aria-label="t('database.stepDetails')"
         >
            <p class="query-plan__details-title">
               {{ selectedNode.operation }}
            </p>
            <button
               v-if="selectedTable"
               class="btn btn-dark btn-sm d-flex mb-2"
               :title="t('database.openTableIndexesHint')"
               @click="emit('open-indexes', selectedTable)"
            >
               <BaseIcon
                  icon-name="key"
                  :size="16"
                  class="mr-1"
               />
               <span class="text-ellipsis">{{ t('database.openTableIndexes', { table: selectedTable.name }) }}</span>
            </button>
            <dl>
               <template v-for="item in facts(selectedNode)" :key="item.label">
                  <dt>{{ item.label }}</dt>
                  <dd>{{ item.value }}</dd>
               </template>
            </dl>
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { PlanDetail, PlanNode, QueryPlan } from 'common/interfaces/explain';
import { computed, nextTick, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useFillHeight } from '@/composables/useFillHeight';
import { useFilters } from '@/composables/useFilters';
import { comparePlans, costliestNodes, mentions, planNodes, PlanTable, selfShare } from '@/libs/explain';

const props = defineProps({
   plan: { type: Object as PropType<QueryPlan>, required: true },
   /** The previous plan of the tab, measured the same way: the shown one is compared with it */
   previous: { type: Object as PropType<QueryPlan>, default: null },
   /** The table of a step whose indexes can be opened (a full scan), else null */
   tableOf: { type: Function as PropType<(node: PlanNode) => PlanTable | null>, default: null },
   /** null: the engine can't measure; a string: why it can't now */
   canAnalyze: { type: [Boolean, String] as PropType<boolean | string | null>, default: null },
   /** null: no AI agent on the connection; a string: why it can't be asked now */
   canAskAgent: { type: [Boolean, String] as PropType<boolean | string | null>, default: null },
   isMeasuring: Boolean
});

const emit = defineEmits(['analyze', 'open-indexes', 'ask-agent']);

const { t } = useI18n();
const { localeString } = useFilters();

interface Row { id: string; depth: number; node: PlanNode; parent: string | null }

const treeEl = ref<HTMLElement>(null);
/** Tree and details scroll inside the room left down to the bottom of the tab, as the grid does */
const bodyEl = ref<HTMLElement>(null);
const bodyHeight = ref(0);
useFillHeight(bodyEl, height => {
   bodyHeight.value = height;
}, { min: 80 });
const collapsed = ref(new Set<string>());
/** The previous plan in place of the new one, its steps no longer there marked */
const showingPrevious = ref(false);
const shown = computed(() => showingPrevious.value && props.previous ? props.previous : props.plan);
const selectedId = ref('0');

/** Every node with a path id ("0", "0.1"...), depth first */
const allRows = computed(() => {
   const rows: Row[] = [];
   const walk = (node: PlanNode, id: string, depth: number, parent: string | null) => {
      rows.push({ id, depth, node, parent });
      node.children.forEach((child, i) => walk(child, `${id}.${i}`, depth + 1, id));
   };
   walk(shown.value.root, '0', 0, null);
   return rows;
});

const visibleRows = computed(() => allRows.value.filter(row => {
   for (let parent = row.parent; parent; parent = allRows.value.find(r => r.id === parent)?.parent)
      if (collapsed.value.has(parent)) return false;
   return true;
}));

const costliest = computed(() => costliestNodes(shown.value));
const rankOf = (node: PlanNode) => costliest.value.indexOf(node) + 1;
const shareOf = (node: PlanNode) => selfShare(shown.value, node);
/** Bars only when the engine measures the steps (SQLite gives the steps alone) */
const hasShares = computed(() => planNodes(shown.value.root).some(node => shareOf(node) > 0));
const selectedNode = computed(() => allRows.value.find(row => row.id === selectedId.value)?.node);
const selectedTable = computed(() => selectedNode.value && props.tableOf ? props.tableOf(selectedNode.value) : null);

const number = (n: number) => localeString(Math.round(n * 100) / 100);
const ms = (n: number) => `${number(n)} ms`;

const summary = computed(() => {
   if (!shown.value.analyzed) return t('database.estimatedPlan');
   const time = shown.value.executionTime ?? shown.value.root.actualTime;
   return time !== undefined ? t('database.realTimingsTotal', { time: ms(time) }) : t('database.realTimings');
});

const comparison = computed(() => props.previous ? comparePlans(props.previous, props.plan) : null);

/** Totals in the toolbar: decimals only for small values */
const wholeNumber = (n: number) => n >= 100 ? localeString(Math.round(n)) : number(n);

/** "−80%", "+12%", "±0%" */
const change = (before: number, after: number) => {
   if (!before) return '';
   const percent = Math.round((after - before) / before * 100);
   return percent > 0 ? `+${percent}%` : percent < 0 ? `−${-percent}%` : '±0%';
};

/** Totals before and after, measured the same way, and how many steps changed */
const comparisonText = computed(() => {
   const { cost, time, added, removed } = comparison.value;
   return [
      time ? t('database.planTimeChange', { before: ms(time.before), after: ms(time.after), change: change(time.before, time.after) }) : null,
      cost ? t('database.planCostChange', { before: wholeNumber(cost.before), after: wholeNumber(cost.after), change: change(cost.before, cost.after) }) : null,
      added.size || removed.size ? t('database.planStepsChanged', { added: added.size, removed: removed.size }) : t('database.planSameSteps')
   ].filter(Boolean).join(' · ');
});

/** Steps new in the plan, or no longer in it when the previous one is shown */
const markOf = (node: PlanNode): 'added' | 'removed' | null => {
   if (!comparison.value) return null;
   if (showingPrevious.value) return comparison.value.removed.has(node) ? 'removed' : null;
   return comparison.value.added.has(node) ? 'added' : null;
};
const markLabel = (node: PlanNode) => markOf(node) === 'added' ? t('database.planStepNew') : t('database.planStepRemoved');
const markHint = (node: PlanNode) => markOf(node) === 'added' ? t('database.planStepNewHint') : t('database.planStepRemovedHint');

const askAgentBlocked = computed(() => typeof props.canAskAgent === 'string' ? props.canAskAgent : '');

const analyzeBlocked = computed(() => typeof props.canAnalyze === 'string' ? props.canAnalyze : '');

const rowsText = (node: PlanNode) => {
   if (node.actualRows !== undefined) return localeString(Math.round(node.actualRows));
   return node.estimatedRows !== undefined ? `≈ ${localeString(Math.round(node.estimatedRows))}` : '';
};

const rowsTitle = (node: PlanNode) => node.actualRows !== undefined && node.estimatedRows !== undefined
   ? t('database.rowsRealOfEstimated', { real: localeString(Math.round(node.actualRows)), estimated: localeString(Math.round(node.estimatedRows)) })
   : t('database.rows');

const percentText = (node: PlanNode) => {
   const share = shareOf(node);
   if (!share) return '';
   return share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`;
};

/** What a screen reader says for a step: the columns of the row, separated */
const rowLabel = (node: PlanNode) => [
   node.operation,
   node.object && !mentions(node.operation, node.object) ? node.object : null,
   node.index && !mentions(node.operation, node.index) ? `${t('database.planIndex')} ${node.index}` : null,
   rowsText(node) ? `${rowsText(node)} ${t('database.rows').toLocaleLowerCase()}` : null,
   percentText(node) || null,
   rankOf(node) ? t('database.costliestStep', { n: rankOf(node) }) : null,
   markOf(node) ? markHint(node) : null
].filter(Boolean).join(', ');

/** What the details panel lists: the numbers, then the facts of the engine */
const facts = (node: PlanNode): PlanDetail[] => [
   ...(node.object ? [{ label: t('database.planObject'), value: node.object }] : []),
   ...(node.index ? [{ label: t('database.planIndex'), value: node.index }] : []),
   ...(node.estimatedRows !== undefined ? [{ label: t('database.planEstimatedRows'), value: number(node.estimatedRows) }] : []),
   ...(node.actualRows !== undefined ? [{ label: t('database.planActualRows'), value: number(node.actualRows) }] : []),
   ...(node.loops !== undefined ? [{ label: t('database.planLoops'), value: number(node.loops) }] : []),
   ...(node.cost !== undefined ? [{ label: t('database.planCost'), value: number(node.cost) }] : []),
   ...(node.actualTime !== undefined ? [{ label: t('database.planTime'), value: ms(node.actualTime) }] : []),
   ...node.details
];

const select = (id: string) => {
   selectedId.value = id;
};

const toggle = (id: string) => {
   const next = new Set(collapsed.value);
   if (next.has(id)) next.delete(id);
   else next.add(id);
   collapsed.value = next;
};

/** Selects a node, opening its parents; `focus` moves the keyboard to it */
const focusNode = async (node: PlanNode, focus = false) => {
   const row = allRows.value.find(r => r.node === node);
   if (!row) return;
   const next = new Set(collapsed.value);
   for (let parent = row.parent; parent; parent = allRows.value.find(r => r.id === parent)?.parent) next.delete(parent);
   collapsed.value = next;
   selectedId.value = row.id;
   await nextTick();
   const el = treeEl.value?.querySelector<HTMLElement>(`[data-plan-node="${row.id}"]`);
   el?.scrollIntoView({ block: 'nearest' });
   if (focus) el?.focus();
};

const moveTo = (row: Row) => {
   selectedId.value = row.id;
   nextTick(() => {
      const el = treeEl.value?.querySelector<HTMLElement>(`[data-plan-node="${row.id}"]`);
      el?.focus();
      el?.scrollIntoView({ block: 'nearest' });
   });
};

const onKeydown = (event: KeyboardEvent) => {
   const rows = visibleRows.value;
   const index = rows.findIndex(row => row.id === selectedId.value);
   const row = rows[index];
   if (!row) return;
   const rtl = document.documentElement.dir === 'rtl';
   const key = rtl && event.key === 'ArrowLeft' ? 'ArrowRight' : rtl && event.key === 'ArrowRight' ? 'ArrowLeft' : event.key;
   const hasChildren = row.node.children.length > 0;

   switch (key) {
      case 'ArrowDown':
         if (rows[index + 1]) moveTo(rows[index + 1]);
         break;
      case 'ArrowUp':
         if (rows[index - 1]) moveTo(rows[index - 1]);
         break;
      case 'Home':
         moveTo(rows[0]);
         break;
      case 'End':
         moveTo(rows[rows.length - 1]);
         break;
      case 'ArrowRight':
         if (hasChildren && collapsed.value.has(row.id)) toggle(row.id);
         else if (hasChildren) moveTo(rows[index + 1]);
         break;
      case 'ArrowLeft':
         if (hasChildren && !collapsed.value.has(row.id)) toggle(row.id);
         else if (row.parent) moveTo(rows.find(r => r.id === row.parent));
         break;
      case 'Enter':
      case ' ':
         if (hasChildren) toggle(row.id);
         break;
      default:
         return;
   }
   event.preventDefault();
};

/** A new plan, or the previous one: everything open, the costliest step selected */
watch(() => props.plan, () => {
   showingPrevious.value = false;
});

watch(shown, () => {
   collapsed.value = new Set();
   selectedId.value = '0';
   if (costliest.value.length) focusNode(costliest.value[0]);
}, { immediate: true });

defineExpose({
   /** Moves the keyboard to the costliest step (or the first one) */
   focusCostliest: () => costliest.value.length ? focusNode(costliest.value[0], true) : moveTo(allRows.value[0])
});
</script>

<style lang="scss" scoped>
.query-plan {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;

  &__toolbar {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.2rem 0.4rem;
    border-bottom: 1px solid var(--divider);
  }

  &__summary {
    display: flex;
    align-items: center;
    color: var(--text-muted);
  }

  &__spacer {
    flex: 1;
  }

  &__body {
    display: flex;
  }

  &__tree {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 0.2rem 0;
    list-style: none;
    overflow: auto;
  }

  &__row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin: 0;
    padding: 0.1rem 0.4rem;
    cursor: pointer;
    border-radius: var(--radius);

    &:hover {
      background: var(--bg-hover);
    }

    &.is-selected {
      background: var(--bg-hover-strong);
    }
  }

  &__name {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex: 1;
    min-width: 0;
    white-space: nowrap;
  }

  &__toggle {
    display: flex;
    flex-shrink: 0;
    width: 16px;
  }

  // The operation keeps its room: object and index are cut first
  // The operation whole, the object and the index cut first (the details show them)
  &__operation {
    flex: 0 0 auto;
    max-width: 70%;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  &__object {
    flex: 0 1 auto;
    min-width: 1.5rem;
  }

  &__index {
    flex: 0 1000 auto;
    min-width: 0;
  }

  &__object,
  &__index {
    overflow: hidden;
    text-overflow: ellipsis;
    font-family: var(--editor-font-family);
    color: var(--text-muted);
  }

  &__index::before {
    content: "· ";
  }

  &__costly {
    display: flex;
    align-items: center;
    gap: 0.1rem;
    flex-shrink: 0;
    padding: 0 0.3rem;
    border: 1px solid var(--warning);
    border-radius: var(--radius);
    color: var(--warning);
    font-size: 0.6rem;
    line-height: 0.9rem;
  }

  // Pressed: a background, not the border of the active buttons (it would look like a focus ring)
  &__toolbar .btn-link.active {
    border-color: transparent;
    background: var(--bg-hover-strong);
  }

  &__compare {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  &__change {
    flex-shrink: 0;
    padding: 0 0.3rem;
    border: 1px solid var(--primary-color);
    border-radius: var(--radius);
    color: var(--primary-color);
    font-size: 0.6rem;
    line-height: 0.9rem;
  }

  &__row.is-removed &__operation {
    text-decoration: line-through;
  }

  &__row.is-removed &__change {
    border-color: var(--text-muted);
    color: var(--text-muted);
  }

  &__rows {
    flex-shrink: 0;
    width: 4.5rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }

  &__share {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    flex-shrink: 0;
    width: 5.5rem;
  }

  &__bar {
    flex: 1;
    height: 6px;
    border-radius: 3px;
    background: var(--bg-hover-strong);
    overflow: hidden;

    > span {
      display: block;
      height: 100%;
      background: var(--text-muted);
    }
  }

  &__row.is-costly &__bar > span {
    background: var(--warning);
  }

  &__percent {
    width: 2.2rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  &__details {
    flex-shrink: 0;
    width: 28%;
    min-width: 10rem;
    max-width: 20rem;
    padding: 0.4rem 0.6rem;
    border-left: 1px solid var(--divider);
    overflow: auto;
    user-select: text;

    dl {
      margin: 0;
    }

    dt {
      font-size: 0.6rem;
      text-transform: uppercase;
      color: var(--text-muted);
    }

    dd {
      margin: 0 0 0.4rem;
      font-family: var(--editor-font-family);
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
  }

  &__details-title {
    margin: 0 0 0.4rem;
    font-weight: 700;
  }
}
</style>
