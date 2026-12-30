<template>
   <div
      ref="rootRef"
      class="diff-detail"
      tabindex="0"
      role="region"
      :aria-label="object ? objectLabel(object) : t('database.summary')"
   >
      <template v-if="!object">
         <p v-if="!differences" class="diff-same p-vcentered">
            <BaseIcon
               class="mr-1 diff-icon-create"
               icon-name="circle-check"
               :size="24"
            />
            <span>{{ t(diff.objects.length ? 'database.comparison.same' : 'database.comparison.empty') }}</span>
         </p>
         <ul class="diff-counts">
            <li
               v-for="status of DIFF_STATUSES"
               :key="status"
               class="p-vcentered"
            >
               <BaseIcon
                  class="mr-1"
                  :class="`diff-icon-${status}`"
                  :icon-name="STATUS_ICONS[status]"
                  :size="18"
               />
               <span>{{ t(`database.comparison.statuses.${status}`) }}: <b>{{ counts[status] }}</b></span>
            </li>
         </ul>
         <template v-if="problems || canCheck">
            <h6>{{ t('database.comparison.checkedRows') }}</h6>
            <p v-if="!problems">
               {{ t('database.comparison.checkRowsHint') }}
            </p>
            <p v-else-if="!problems.length" class="p-vcentered">
               <BaseIcon
                  class="mr-1 diff-risk-passed"
                  :icon-name="RISK_ICONS.passed"
                  :size="18"
               />
               <span>{{ t('database.comparison.rowsFine') }}</span>
            </p>
            <ul v-else class="diff-problems">
               <li v-for="problem of problems" :key="problem.key">
                  <BaseIcon
                     class="mr-1"
                     :class="`diff-risk-${problem.state}`"
                     :icon-name="RISK_ICONS[problem.state]"
                     :size="16"
                  />
                  <span>
                     <button class="btn btn-link btn-sm" @click="showProblem(problem)">{{ problem.label }}</button>
                     {{ problem.parts.map(partText).join('; ') }}
                  </span>
               </li>
            </ul>
            <div>
               <button
                  class="btn btn-dark btn-sm"
                  :class="{ 'loading': isChecking }"
                  @click="emit('check')"
               >
                  {{ t('database.comparison.checkRows') }}
               </button>
            </div>
         </template>
         <template v-if="shownOptions.length">
            <h6>{{ t('database.comparison.options') }}</h6>
            <label
               v-for="option of shownOptions"
               :key="option"
               class="form-checkbox"
               @click.prevent="toggleOption(option)"
            >
               <input type="checkbox" :checked="options[option]">
               <i class="form-icon" /> {{ t(`database.comparison.ignored.${option}`) }}
               <small v-if="!options[option]">{{ t('database.comparison.notShown', { n: diff.ignored[option] }, diff.ignored[option]) }}</small>
            </label>
         </template>
         <template v-if="renames.length">
            <h6>{{ t('database.comparison.renames') }}</h6>
            <p>{{ t('database.comparison.renamesHint') }}</p>
            <div
               v-for="rename of renames"
               :key="`${rename.kind}-${rename.table}-${rename.to}`"
               class="diff-rename-row"
            >
               <b class="cut-text" :title="renameLabel(rename)">{{ renameLabel(rename) }}</b>
               <WorkspaceTabSchemaDiffRename :rename="rename" @change="emit('rename', rename, $event)" />
            </div>
         </template>
         <template v-if="notices.length">
            <h6>{{ t('database.comparison.notCompared') }}</h6>
            <ul class="diff-notices">
               <li v-for="notice of notices" :key="`${notice.side}-${notice.code}`">
                  <b>{{ t(`database.comparison.notices.${notice.code}`) }}</b>
                  <template v-if="notice.side">
                     ({{ names[notice.side] }})
                  </template>: {{ notice.names.join(', ') }}
               </li>
            </ul>
         </template>
      </template>
      <template v-else>
         <header>
            <div class="h6 cut-text" :title="objectLabel(object)">
               {{ objectLabel(object) }}
            </div>
            <div class="p-vcentered">
               <BaseIcon
                  class="mr-1"
                  :class="`diff-icon-${object.status}`"
                  :icon-name="STATUS_ICONS[object.status]"
                  :size="18"
               />
               <span>{{ t(`database.comparison.statuses.${object.status}`) }}</span>
               <span v-if="object.targetName && !isTable" class="ml-1">({{ object.targetName }})</span>
               <WorkspaceTabSchemaDiffCheck
                  v-if="items.length"
                  class="ml-2"
                  :state="objectState"
                  @toggle="emit('toggle', items.map(({ key }) => key), $event)"
               >
                  <span>{{ t('database.comparison.inScript') }}</span>
               </WorkspaceTabSchemaDiffCheck>
            </div>
            <div v-if="ownItem?.obstacle" class="diff-obstacle">
               {{ t(`database.comparison.obstacles.${ownItem.obstacle}`) }}
            </div>
            <WorkspaceTabSchemaDiffRename
               v-if="tableRename"
               :rename="tableRename"
               @change="emit('rename', tableRename, $event)"
            />
            <WorkspaceTabSchemaDiffRisk
               v-if="object.risk !== 'safe' && !object.changes.length"
               :risk="object.risk"
               :reasons="object.reasons"
               :checks="checks?.[objectKey(object)]"
            />
         </header>
         <table v-if="sections.length || shownProperties.length" class="diff-table">
            <thead>
               <tr>
                  <th>{{ t('general.name') }}</th>
                  <th
                     v-for="side of shownSides"
                     :key="side"
                     class="cut-text"
                  >
                     {{ t(`database.comparison.${side}`) }}
                  </th>
               </tr>
            </thead>
            <tbody v-if="shownProperties.length">
               <WorkspaceTabSchemaDiffProperty
                  v-for="property of shownProperties"
                  :key="property.name"
                  :property="property"
               />
            </tbody>
            <tbody v-for="section of sections" :key="section.kind">
               <tr v-if="section.kind !== 'table'" class="diff-section">
                  <th :colspan="shownSides.length + 1" scope="rowgroup">
                     {{ t(SECTION_KEYS[section.kind], 2) }}
                  </th>
               </tr>
               <template v-for="change of section.changes" :key="`${change.status}-${change.name}`">
                  <tr v-if="section.kind !== 'table' || itemOf(change)" :class="{ 'diff-joined': isRisky(change) || change.properties.length || hasMore(change) }">
                     <th scope="row" class="diff-name">
                        <span class="p-vcentered">
                           <WorkspaceTabSchemaDiffCheck
                              v-if="itemOf(change)"
                              :state="selectionState([itemOf(change)], selected)"
                              :label="`${changeName(change)}: ${t('database.comparison.inScript')}`"
                              :title="t('database.comparison.inScript')"
                              @toggle="emit('toggle', [itemOf(change).key], $event)"
                           />
                           <BaseIcon
                              v-if="object.status === 'change'"
                              class="mr-1"
                              :class="`diff-icon-${change.status}`"
                              :icon-name="STATUS_ICONS[change.status]"
                              :title="t(`database.comparison.statuses.${change.status}`)"
                              :size="16"
                           />
                           <span>{{ changeName(change) }}</span>
                        </span>
                     </th>
                     <template v-if="change.status !== 'change'">
                        <td v-for="side of shownSides" :key="side">
                           <code v-if="change[side]">{{ itemText(section.kind as Exclude<typeof section.kind, 'table'>, change[side]) }}</code>
                           <span v-else class="diff-none">{{ t('database.comparison.missing') }}</span>
                        </td>
                     </template>
                     <td v-else :colspan="shownSides.length" />
                  </tr>
                  <tr v-if="hasMore(change)" :class="{ 'diff-joined': isRisky(change) || change.properties.length }">
                     <td :colspan="shownSides.length + 1" class="diff-more">
                        <div v-if="itemOf(change)?.obstacle" class="diff-obstacle">
                           {{ t(`database.comparison.obstacles.${itemOf(change).obstacle}`) }}
                           <button
                              v-if="itemOf(change).obstacle === 'notScriptable'"
                              class="btn btn-link btn-sm"
                              @click="emit('open-table', object.targetName ?? object.target.name)"
                           >
                              {{ t('database.comparison.openTable') }}
                           </button>
                        </div>
                        <WorkspaceTabSchemaDiffRename
                           v-if="renameOf(change)"
                           :rename="renameOf(change)"
                           @change="emit('rename', renameOf(change), $event)"
                        />
                        <WorkspaceTabSchemaDiffFill
                           v-if="needsFill(change)"
                           :name="change.name"
                           :fill="fills[itemOf(change).key]"
                           @change="emit('fill', itemOf(change).key, $event)"
                        />
                     </td>
                  </tr>
                  <tr v-if="isRisky(change)" :class="{ 'diff-joined': change.properties.length }">
                     <td :colspan="shownSides.length + 1">
                        <WorkspaceTabSchemaDiffRisk
                           :risk="change.risk as Exclude<DiffRisk, 'safe'>"
                           :reasons="change.reasons"
                           :checks="checksOf(change)"
                        />
                     </td>
                  </tr>
                  <WorkspaceTabSchemaDiffProperty
                     v-for="property of change.properties"
                     :key="property.name"
                     :property="property"
                     :is-nested="section.kind !== 'table' || !!itemOf(change)"
                  />
               </template>
            </tbody>
         </table>
         <p v-else-if="isTable">
            {{ t('database.comparison.sameObject') }}
         </p>
         <WorkspaceTabSchemaDiffText
            v-if="!isTable"
            :source="definition('source')"
            :target="object.status === 'equal' ? null : definition('target')"
            :schemas="{ source: diff.source.schema, target: diff.target.schema }"
            :mode="customizations.sqlDialect"
         />
      </template>
   </div>
</template>

<script setup lang="ts">
import { Customizations } from 'common/interfaces/customizations';
import { ColumnFill, DataChecks, DiffChange, DiffObject, DiffOptions, DiffRisk, SchemaDiff, SnapshotObject } from 'common/interfaces/schemaDiff';
import { changeKey, MigrationItem, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { computed, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import WorkspaceTabSchemaDiffCheck from '@/components/WorkspaceTabSchemaDiffCheck.vue';
import WorkspaceTabSchemaDiffFill from '@/components/WorkspaceTabSchemaDiffFill.vue';
import WorkspaceTabSchemaDiffProperty from '@/components/WorkspaceTabSchemaDiffProperty.vue';
import WorkspaceTabSchemaDiffRename from '@/components/WorkspaceTabSchemaDiffRename.vue';
import WorkspaceTabSchemaDiffRisk from '@/components/WorkspaceTabSchemaDiffRisk.vue';
import WorkspaceTabSchemaDiffText from '@/components/WorkspaceTabSchemaDiffText.vue';
import { useRiskText } from '@/composables/useRiskText';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { RISK_ICONS, RowProblem } from '@/libs/rowChecks';
import { comparedNotices, ComparisonSide, countStatuses, DIFF_STATUSES, itemText, objectLabel, STATUS_ICONS, tableSections } from '@/libs/schemaComparison';
import { RenameChoice, selectionState } from '@/libs/schemaMigration';

/** The selected object of a comparison, or its summary */
const props = defineProps({
   diff: { type: Object as PropType<SchemaDiff>, required: true },
   object: { type: Object as PropType<DiffObject>, default: null },
   /** What is on each side, to tell them apart */
   names: { type: Object as PropType<Record<ComparisonSide, string>>, required: true },
   options: { type: Object as PropType<DiffOptions>, required: true },
   customizations: { type: Object as PropType<Customizations>, required: true },
   /** Of the object, what can be in the migration script. Nothing where there is no script */
   items: { type: Array as PropType<MigrationItem[]>, default: (): MigrationItem[] => [] },
   /** Keys of what is in it */
   selected: { type: Set as PropType<Set<string>>, required: true },
   fills: { type: Object as PropType<Record<string, ColumnFill>>, required: true },
   renames: { type: Array as PropType<RenameChoice[]>, required: true },
   /** Rows of the destination, once they are counted */
   checks: { type: Object as PropType<DataChecks>, default: null },
   /** What they would stop */
   problems: { type: Array as PropType<RowProblem[]>, default: null },
   /** Its rows can be counted */
   canCheck: Boolean,
   isChecking: Boolean
});
const emit = defineEmits(['update:options', 'toggle', 'rename', 'fill', 'open-table', 'select', 'check']);
const { t } = useI18n();
const { partText } = useRiskText();

const SIDES: ComparisonSide[] = ['source', 'target'];
const SECTION_KEYS: Record<Exclude<DiffChange['kind'], 'table'>, string> = {
   column: 'database.columns', index: 'database.indexes', foreign: 'database.foreignKeys', check: 'database.tableChecks'
};

const rootRef = ref<HTMLDivElement>(null);
watch(() => props.object && objectKey(props.object), () => {
   if (rootRef.value) rootRef.value.scrollTop = 0;
});

// Summary

const counts = computed(() => countStatuses(props.diff.objects));
const differences = computed(() => props.diff.objects.length - counts.value.equal);
/** With something to show, or already chosen */
const shownOptions = computed(() => (Object.keys(props.diff.ignored) as (keyof DiffOptions)[])
   .filter(option => props.options[option] || props.diff.ignored[option]));
const toggleOption = (option: keyof DiffOptions) => emit('update:options', { ...props.options, [option]: !props.options[option] });
const notices = computed(() => comparedNotices(props.diff));

const showProblem = ({ objectKey: key }: RowProblem) => {
   emit('select', key);
   if (isKeyboardModality()) rootRef.value.focus(); // The button goes away
};

// Object

const isTable = computed(() => props.object?.type === 'table');
const sections = computed(() => isTable.value ? tableSections(props.object) : []);
const shownProperties = computed(() => props.object?.properties.filter(({ name }) => name !== 'definition') ?? []);
const shownSides = computed(() => props.object?.status === 'create' ? ['source' as const] : props.object?.status === 'drop' ? ['target' as const] : SIDES);

// Migration script

const objectState = computed(() => selectionState(props.items, props.selected));
/** Of an object that is all in the script or not */
const ownItem = computed(() => props.items.find(({ change }) => !change));
const itemsByChange = computed(() => new Map(props.items.map(item => [item.change, item])));
const itemOf = (change: DiffChange) => itemsByChange.value.get(change);
const changeName = ({ kind, name }: DiffChange) => kind === 'table' ? t('database.table') : name || '—';

const tableRename = computed(() => isTable.value ? props.renames.find(({ kind, to }) => kind === 'table' && to === props.object.name) : undefined);
const renameOf = ({ kind, name }: DiffChange) => kind === 'column' ? props.renames.find(({ table, to }) => table === props.object.name && to === name) : undefined;
const renameLabel = ({ table, to }: RenameChoice) => [table, to].filter(Boolean).join('.');
const needsFill = (change: DiffChange) => !!itemOf(change)?.needsFill && props.selected.has(itemOf(change).key);
/** The rows already there have a value now */
const isFilled = (change: DiffChange) => needsFill(change) && !!props.fills[itemOf(change).key] && change.reasons.length === 1;
const isRisky = (change: DiffChange) => change.risk !== 'safe' && !isFilled(change);
/** Something to tell or to choose under its name */
const hasMore = (change: DiffChange) => !!itemOf(change)?.obstacle || !!renameOf(change) || needsFill(change);

const checksOf = (change: DiffChange) => props.checks?.[changeKey(objectKey(props.object), change)];

const definition = (side: ComparisonSide) => (props.object[side] as SnapshotObject | undefined)?.definition ?? null;
</script>

<style lang="scss" scoped>
.diff-detail {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  flex: 1;
  min-width: 0;
  padding: 0.6rem;
  overflow: auto;

  > * {
    flex: none;
    margin: 0;
  }

  h6 {
    margin-top: 0.6rem;
  }

  small {
    margin-left: 0.3rem;
    color: var(--text-muted);
  }

  header .h6 {
    margin: 0;
  }
}

.diff-counts,
.diff-notices {
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    margin: 0 0 0.3rem;
  }
}

.diff-problems {
  margin: 0;
  padding: 0;
  list-style: none;

  li {
    display: flex;
    align-items: center;
    margin: 0 0 0.3rem;
  }

  .antares-icon {
    flex: none;
  }

  .btn {
    height: auto;
    padding: 0;
    border: 0;
    vertical-align: baseline;
    font-size: inherit;
    font-weight: bold;
    white-space: normal;
    text-align: left;
  }
}

.diff-rename-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.2rem 0.4rem;

  > * {
    flex: 1 1 8rem;
    min-width: 0;
    max-width: 16rem;
  }
}

.diff-obstacle {
  color: var(--text-muted);
}

.diff-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;

  :deep(th),
  :deep(td) {
    padding: 0.2rem 0.4rem;
    border-bottom: var(--border-width) solid var(--border-subtle);
    font-weight: normal;
    text-align: left;
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  thead th {
    font-size: 0.7rem;
    color: var(--text-muted);

    &:first-child {
      width: 32%;
    }
  }

  // The rows of the same column, index...
  .diff-joined > :deep(*) {
    padding-bottom: 0;
    border-bottom: none;
  }

  .diff-section th {
    padding-top: 0.6rem;
    font-weight: bold;
  }

  :deep(code) {
    padding: 0;
    background: transparent;
    border: none;
    color: inherit;
    white-space: pre-wrap;
  }

  :deep(.diff-none) {
    color: var(--text-muted);
  }
}
</style>

<style lang="scss">
.diff-icon-create,
.diff-risk-passed {
  color: var(--success);
}

.diff-icon-change,
.diff-risk-mayFail {
  color: var(--warning);
}

.diff-icon-drop,
.diff-risk-losesData,
.diff-risk-willFail {
  color: var(--error);
}

.diff-icon-equal {
  color: var(--text-muted);
}
</style>
