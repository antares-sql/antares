<template>
   <details
      ref="schemaAccordion"
      class="accordion workspace-explorebar-database"
      @mouseover="titleCutName"
   >
      <summary
         tabindex="-1"
         class="accordion-header database-name"
         :class="{'text-bold': breadcrumbs.schema === database.name, 'search-pending': isSearchPending}"
         :title="isSearchPending ? t('database.schemaNotLoadedForSearch') : undefined"
         @click="selectSchema(database.name)"
         @contextmenu.prevent="showSchemaContext($event, database.name)"
      >
         <div v-if="isLoading" class="icon loading" />
         <BaseIcon
            v-else
            class="icon"
            icon-name="chevron-right"
            :size="18"
         />
         <BaseIcon
            class="database-icon mr-1"
            icon-name="database"
            :size="18"
         />
         <div class="schema-label" :class="{'has-size': database.size}">
            <div class="schema-name">
               <span
                  v-if="nameParts.database"
                  class="schema-database"
                  v-html="highlightSchema(nameParts.database)"
               />
               <span v-html="highlightSchema(nameParts.schema)" />
            </div>
            <span
               v-if="database.attached"
               class="attached-icon"
               :title="attachedLabel"
            >
               <BaseIcon icon-name="link" :size="14" />
               <span class="text-assistive">{{ attachedLabel }}</span>
            </span>
            <!-- In use by a background task (also on a closed schema): a still icon, a long export would make a spinner tiring -->
            <span
               v-if="schemaTask"
               v-tooltip="{ content: taskTooltip(schemaTask), placement: 'right' }"
               class="busy-icon"
               @mousedown.stop
               @click.stop.prevent="openTask(schemaTask)"
            >
               <BaseIcon icon-name="hourglass" :size="14" />
               <span class="text-assistive">{{ taskTooltip(schemaTask) }}</span>
            </span>
            <div
               v-if="database.size"
               class="schema-size tooltip tooltip-left mr-1"
               :data-tooltip="formatBytes(database.size)"
            >
               <BaseIcon icon-name="info" :size="18" />
            </div>
         </div>
      </summary>
      <div class="accordion-body">
         <div class="database-tables">
            <ul class="menu menu-nav pt-0">
               <li
                  v-for="table of filteredTables"
                  :key="table.name"
                  class="menu-item"
                  tabindex="-1"
                  data-tree-item
                  :class="{'selected': breadcrumbs.schema === database.name && [breadcrumbs.table, breadcrumbs.view].includes(table.name)}"
                  :title="hintOfTable(table, t)"
                  @mousedown.left="selectTable({schema: database.name, table})"
                  @dblclick="openDataTab({schema: database.name, table})"
                  @contextmenu.prevent="showTableContext($event, table)"
               >
                  <a class="table-name" :class="{ 'ai-hidden': isHiddenFromAi(table.name) }">
                     <div v-if="checkLoadingStatus(table.name, 'table')" class="icon loading mr-1" />
                     <BaseIcon
                        v-else
                        class="table-icon mr-1"
                        :icon-name="iconOfTable(table)"
                        :size="18"
                        :style="`min-width: 18px`"
                     />
                     <span v-html="highlightElement(table.name)" />
                     <template v-if="isHiddenFromAi(table.name)">
                        <span class="ai-hidden-icon" :title="t('ai.hiddenFromAgent')">
                           <BaseIcon icon-name="chat+off" :size="14" />
                        </span>
                        <span class="text-assistive">{{ t('ai.hiddenFromAgent') }}</span>
                     </template>
                     <span
                        v-if="tableTask(table.name)"
                        v-tooltip="{ content: taskTooltip(tableTask(table.name)), placement: 'right' }"
                        class="busy-icon"
                        @mousedown.stop
                        @dblclick.stop
                        @click.stop.prevent="openTask(tableTask(table.name))"
                     >
                        <BaseIcon icon-name="hourglass" :size="14" />
                        <span class="text-assistive">{{ taskTooltip(tableTask(table.name)) }}</span>
                     </span>
                  </a>
                  <div
                     v-if="table.type === 'table' && table.size !== false && !isNaN(table.size)"
                     class="table-size  tooltip tooltip-left mr-1"
                     :data-tooltip="formatBytes(table.size)"
                  >
                     <div class="pie" :style="piePercentage(table.size)" />
                  </div>
               </li>
            </ul>
         </div>

         <div v-if="filteredViews.length" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.view}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'view')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+eye"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.view', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="view of filteredViews"
                           :key="view.name"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': breadcrumbs.schema === database.name && breadcrumbs.view === view.name}"
                           @mousedown.left="selectTable({schema: database.name, table: view})"
                           @dblclick="openDataTab({schema: database.name, table: view})"
                           @contextmenu.prevent="showTableContext($event, view)"
                        >
                           <a class="table-name" :class="{ 'ai-hidden': isHiddenFromAi(view.name) }">
                              <div v-if="checkLoadingStatus(view.name, 'table')" class="icon loading mr-1" />
                              <BaseIcon
                                 v-else
                                 class="table-icon mr-1"
                                 icon-name="view"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span v-html="highlightElement(view.name)" />
                              <template v-if="isHiddenFromAi(view.name)">
                                 <span class="ai-hidden-icon" :title="t('ai.hiddenFromAgent')">
                                    <BaseIcon icon-name="chat+off" :size="14" />
                                 </span>
                                 <span class="text-assistive">{{ t('ai.hiddenFromAgent') }}</span>
                              </template>
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredMatViews.length && customizations.materializedViews" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.materializedView}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'materializedView')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+eye"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.materializedView', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="view of filteredMatViews"
                           :key="view.name"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': breadcrumbs.schema === database.name && breadcrumbs.materializedView === view.name}"
                           @mousedown.left="selectTable({schema: database.name, table: view})"
                           @dblclick="openDataTab({schema: database.name, table: view})"
                           @contextmenu.prevent="showTableContext($event, view)"
                        >
                           <a class="table-name" :class="{ 'ai-hidden': isHiddenFromAi(view.name) }">
                              <div v-if="checkLoadingStatus(view.name, 'table')" class="icon loading mr-1" />
                              <BaseIcon
                                 v-else
                                 class="table-icon mr-1"
                                 icon-name="view"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span v-html="highlightElement(view.name)" />
                              <template v-if="isHiddenFromAi(view.name)">
                                 <span class="ai-hidden-icon" :title="t('ai.hiddenFromAgent')">
                                    <BaseIcon icon-name="chat+off" :size="14" />
                                 </span>
                                 <span class="text-assistive">{{ t('ai.hiddenFromAgent') }}</span>
                              </template>
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredTriggers.length && customizations.triggers" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.trigger}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'trigger')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+bolt"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.trigger', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="trigger of filteredTriggers"
                           :key="trigger.name"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': breadcrumbs.schema === database.name && breadcrumbs.trigger === trigger.name}"
                           @mousedown.left="selectMisc({schema: database.name, misc: trigger, type: 'trigger'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: trigger, type: 'trigger'})"
                           @contextmenu.prevent="showMiscContext($event, {...trigger, type: 'trigger'})"
                        >
                           <a class="table-name">
                              <div v-if="checkLoadingStatus(trigger.name, 'trigger')" class="icon loading mr-1" />
                              <BaseIcon
                                 v-else
                                 class="table-icon mr-1"
                                 icon-name="trigger-function"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span v-html="highlightElement(trigger.name)" />
                           </a>
                           <div
                              v-if="trigger.enabled === false"
                              class="tooltip tooltip-left disabled-indicator"
                              :data-tooltip="t('general.disabled')"
                           >
                              <BaseIcon
                                 class="table-icon mr-1"
                                 icon-name="pause"
                                 :size="18"
                              />
                           </div>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredProcedures.length && customizations.routines" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.routine}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'routine')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+sync"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.storedRoutine', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="(routine, i) of filteredProcedures"
                           :key="`${routine.name}-${i}`"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': isSelectedRoutine('routine', routine)}"
                           @mousedown.left="selectMisc({schema: database.name, misc: routine, type: 'routine'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: routine, type: 'routine'})"
                           @contextmenu.prevent="showMiscContext($event, {...routine, type: 'routine'})"
                        >
                           <a class="table-name">
                              <BaseIcon
                                 class="table-icon mr-1"
                                 icon-name="routine"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span><span v-html="highlightElement(routine.name)" /><span v-if="routine.overload !== undefined" class="routine-overload">({{ routine.overload }})</span></span>
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredTriggerFunctions.length && customizations.triggerFunctions" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.triggerFunction}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'triggerFunction')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+arrow"
                     :size="18"
                     :style="`min-width: 18px`"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.triggerFunction', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="(func, i) of filteredTriggerFunctions"
                           :key="`${func.name}-${i}`"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': isSelectedRoutine('triggerFunction', func)}"
                           @mousedown.left="selectMisc({schema: database.name, misc: func, type: 'triggerFunction'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: func, type: 'triggerFunction'})"
                           @contextmenu.prevent="showMiscContext($event, {...func, type: 'triggerFunction'})"
                        >
                           <a class="table-name">
                              <BaseIcon
                                 class="misc-icon mr-1"
                                 icon-name="function+bolt"
                                 :size="18"
                              />
                              <span><span v-html="highlightElement(func.name)" /><span v-if="func.overload !== undefined" class="routine-overload">({{ func.overload }})</span></span>
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredFunctions.length && customizations.functions" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.function}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'function')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+arrow"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t(functionTermKey('database.function', customizations), 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="(func, i) of filteredFunctions"
                           :key="`${func.name}-${i}`"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': isSelectedRoutine('function', func)}"
                           @mousedown.left="selectMisc({schema: database.name, misc: func, type: 'function'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: func, type: 'function'})"
                           @contextmenu.prevent="showMiscContext($event, {...func, type: 'function'})"
                        >
                           <a class="table-name">
                              <BaseIcon
                                 class="misc-icon mr-1"
                                 icon-name="function"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span><span v-html="highlightElement(func.name)" /><span v-if="func.overload !== undefined" class="routine-overload">({{ func.overload }})</span></span>
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredUserTypes.length && customizations.userTypes" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.userType}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'userType')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+code"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.userType', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="userType of filteredUserTypes"
                           :key="userType.name"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': breadcrumbs.schema === database.name && breadcrumbs.userType === userType.name}"
                           :title="userType.kind.toUpperCase()"
                           @mousedown.left="selectMisc({schema: database.name, misc: userType, type: 'userType'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: userType, type: 'userType'})"
                           @contextmenu.prevent="showMiscContext($event, {...userType, type: 'userType'})"
                        >
                           <a class="table-name">
                              <BaseIcon
                                 class="misc-icon mr-1"
                                 :icon-name="userTypeIcons[userType.kind]"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span v-html="highlightElement(userType.name)" />
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredSequences.length && customizations.sequences" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.sequence}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'sequence')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+number"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.sequence', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="sequence of filteredSequences"
                           :key="sequence.name"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': breadcrumbs.schema === database.name && breadcrumbs.sequence === sequence.name}"
                           @mousedown.left="selectMisc({schema: database.name, misc: sequence, type: 'sequence'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: sequence, type: 'sequence'})"
                           @contextmenu.prevent="showMiscContext($event, {...sequence, type: 'sequence'})"
                        >
                           <a class="table-name">
                              <BaseIcon
                                 class="misc-icon mr-1"
                                 icon-name="number"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span v-html="highlightElement(sequence.name)" />
                           </a>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>

         <div v-if="filteredSchedulers.length && customizations.schedulers" class="database-misc">
            <details class="accordion">
               <summary
                  tabindex="-1"
                  class="accordion-header misc-name"
                  :class="{'text-bold': breadcrumbs.schema === database.name && breadcrumbs.scheduler}"
                  @contextmenu.prevent="showMiscFolderContext($event, 'scheduler')"
               >
                  <BaseIcon
                     class="misc-icon mr-1"
                     icon-name="folder+clock"
                     :size="18"
                  />
                  <BaseIcon
                     class="misc-icon open-folder mr-1"
                     icon-name="folder-open"
                     :size="18"
                  />
                  <span>{{ t('database.scheduler', 2) }}</span>
               </summary>
               <div class="accordion-body">
                  <div>
                     <ul class="menu menu-nav pt-0">
                        <li
                           v-for="scheduler of filteredSchedulers"
                           :key="scheduler.name"
                           class="menu-item"
                           tabindex="-1"
                           data-tree-item
                           :class="{'selected': breadcrumbs.schema === database.name && breadcrumbs.scheduler === scheduler.name}"
                           @mousedown.left="selectMisc({schema: database.name, misc: scheduler, type: 'scheduler'})"
                           @dblclick="openMiscPermanentTab({schema: database.name, misc: scheduler, type: 'scheduler'})"
                           @contextmenu.prevent="showMiscContext($event, {...scheduler, type: 'scheduler'})"
                        >
                           <a class="table-name">
                              <div v-if="checkLoadingStatus(scheduler.name, 'scheduler')" class="icon loading mr-1" />
                              <BaseIcon
                                 class="misc-icon mr-1"
                                 icon-name="scheduler"
                                 :size="18"
                                 :style="`min-width: 18px`"
                              />
                              <span v-html="highlightElement(scheduler.name)" />
                           </a>
                           <div
                              v-if="scheduler.enabled === false"
                              class="tooltip tooltip-left disabled-indicator"
                              :data-tooltip="t('general.disabled')"
                           >
                              <BaseIcon
                                 class="misc-icon mr-1"
                                 icon-name="pause"
                                 :size="18"
                              />
                           </div>
                        </li>
                     </ul>
                  </div>
               </div>
            </details>
         </div>
      </div>
   </details>
</template>

<script setup lang="ts">
import { EventInfos, FunctionInfos, RoutineInfos, SequenceInfos, TableInfos, TriggerFunctionInfos, TriggerInfos, UserTypeInfos, UserTypeKind } from 'common/interfaces/antares';
import { TaskInfo } from 'common/interfaces/tasks';
import { isTableExcluded, resolveAiPolicy } from 'common/libs/aiPolicy';
import { formatBytes } from 'common/libs/formatBytes';
import { storeToRefs } from 'pinia';
import { computed, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useBusyElements } from '@/composables/useBusyElements';
import { isAiAllowed } from '@/libs/ai/agentSettings';
import { elementMatches, highlightElementName, highlightSchemaName, isWholeSchemaShown, schemaNameMatches } from '@/libs/explorebarSearch';
import { functionTermKey } from '@/libs/functionTerm';
import { hintOfTable, iconOfTable } from '@/libs/tabLabel';
import { taskLabel } from '@/libs/tasks';
import { useConnectionsStore } from '@/stores/connections';
import { useSettingsStore } from '@/stores/settings';
import { useTasksStore } from '@/stores/tasks';
import { Breadcrumb, useWorkspacesStore, WorkspaceStructure } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   database: Object as Prop<WorkspaceStructure>,
   connection: Object
});

const emit = defineEmits([
   'show-schema-context',
   'show-table-context',
   'show-misc-context',
   'show-misc-folder-context'
]);

const workspacesStore = useWorkspacesStore();

const {
   getLoadedSchemas,
   getWorkspace,
   getExplorebarSearch,
   changeBreadcrumbs,
   addLoadedSchema,
   newTab,
   refreshSchema
} = workspacesStore;

const { aiEnabled } = storeToRefs(useSettingsStore());
const { getConnectionByUid } = useConnectionsStore();

// Elements in use by a background task: a mark with the task and its progress, a click opens it
const { taskUsing } = useBusyElements();
const tasksStore = useTasksStore();
const schemaTask = computed(() => taskUsing({ uid: props.connection.uid, schema: props.database.name }));
const tableTask = (table: string) => taskUsing({ uid: props.connection.uid, schema: props.database.name, table });
const taskTooltip = (task: TaskInfo) => {
   const percentage = task.progress.percentage;
   return `${taskLabel(task, t)}${typeof percentage === 'number' ? ` · ${percentage}%` : ''}`;
};
const openTask = (task: TaskInfo) => {
   if (!tasksStore.restoreTaskDialog(task.id)) tasksStore.showTasksModal();
};

// Tables hidden from the AI agent are marked only while the agent can see this connection
const aiPolicy = computed(() => {
   const ai = getConnectionByUid(props.connection.uid)?.ai;
   return aiEnabled.value && isAiAllowed(ai) ? resolveAiPolicy(ai) : null;
});

const isHiddenFromAi = (name: string) =>
   !!aiPolicy.value && isTableExcluded(aiPolicy.value, props.database.name, name);

const schemaAccordion: Ref<HTMLDetailsElement> = ref(null);
const isLoading = ref(false);

const search = computed(() => getExplorebarSearch(props.connection.uid));

const isWholeShown = computed(() => isWholeSchemaShown(search.value, props.database as WorkspaceStructure));

const matchesSearch = (name: string) => isWholeShown.value || elementMatches(search.value, props.database.name, name);

// Schema not loaded yet during a search that doesn't match its name: its elements are unknown
const isSearchPending = computed(() =>
   !!search.value.term && !loadedSchemas.value.has(props.database.name) && !schemaNameMatches(search.value, props.database.name));

const filteredTables = computed(() =>
   props.database.tables.filter(table => table.type === 'table' && matchesSearch(table.name)));

const filteredViews = computed(() =>
   props.database.tables.filter(table => table.type === 'view' && matchesSearch(table.name)));

const filteredMatViews = computed(() =>
   props.database.tables.filter(table => table.type === 'materializedView' && matchesSearch(table.name)));

const filteredTriggers = computed(() => props.database.triggers.filter(trigger => matchesSearch(trigger.name)));

const filteredProcedures = computed(() => props.database.procedures.filter(procedure => matchesSearch(procedure.name)));

const filteredFunctions = computed(() => props.database.functions.filter(func => matchesSearch(func.name)));

const filteredTriggerFunctions = computed(() =>
   (props.database.triggerFunctions || []).filter(func => matchesSearch(func.name)));

const filteredSchedulers = computed(() => props.database.schedulers.filter(scheduler => matchesSearch(scheduler.name)));

const filteredUserTypes = computed(() => (props.database.userTypes || []).filter(userType => matchesSearch(userType.name)));

const filteredSequences = computed(() => (props.database.sequences || []).filter(sequence => matchesSearch(sequence.name)));

const userTypeIcons: Record<UserTypeKind, string> = {
   enum: 'list-bullets',
   composite: 'braces',
   domain: 'shield+check',
   range: 'arrows-horizontal'
};

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const breadcrumbs = computed(() => {
   return workspace.value.breadcrumbs;
});

const customizations = computed(() => {
   return workspace.value.customizations;
});

const isSelectedRoutine = (type: 'routine' | 'function' | 'triggerFunction', { name, overload }: { name: string; overload?: string }) =>
   breadcrumbs.value.schema === props.database.name && breadcrumbs.value[type] === name && (breadcrumbs.value.overload ?? undefined) === overload;

const attachedLabel = computed(() => t(customizations.value.editAttached ? 'database.attachedDatabaseEditable' : 'database.attachedDatabase'));

const loadedSchemas = computed(() => {
   return getLoadedSchemas(props.connection.uid);
});

const maxSize = computed(() => {
   return props.database.tables.reduce((acc: number, curr) => {
      if (curr.size && curr.size > acc) acc = curr.size;
      return acc;
   }, 0);
});

watch(breadcrumbs, (newVal, oldVal) => {
   if (JSON.stringify(newVal) !== JSON.stringify(oldVal)) {
      setTimeout(() => {
         // A favorite is both at the top and in its schema: one of them in view is enough
         const elements = [...document.querySelectorAll<HTMLElement>('.workspace-explorebar-database .selected')]
            .filter(element => element.getClientRects().length);
         const element = elements[elements.length - 1];

         if (element) {
            const isVisible = elements.some(element => {
               const { top, bottom } = element.getBoundingClientRect();
               return top >= 0 && bottom <= window.innerHeight;
            });

            if (!isVisible) {
               element.setAttribute('tabindex', '-1');
               element.focus();
               element.removeAttribute('tabindex');
            }
         }
      }, 100);
   }
});

const selectSchema = async (schema: string) => {
   if (!loadedSchemas.value.has(schema) && !isLoading.value) {
      isLoading.value = true;
      setBreadcrumbs({ schema });
      await refreshSchema({ uid: props.connection.uid, schema });
      addLoadedSchema(schema);
      isLoading.value = false;
   }
};

const selectTable = ({ schema, table }: { schema: string; table: TableInfos }) => {
   newTab({
      uid: props.connection.uid,
      elementName: table.name,
      schema: props.database.name,
      type: 'temp-data',
      elementType: table.type
   });

   setBreadcrumbs({ schema, [table.type]: table.name });
};

type MiscType = 'trigger' | 'triggerFunction' | 'function' | 'routine' | 'scheduler' | 'userType' | 'sequence';

const selectMisc = ({ schema, misc, type }: { schema: string; misc: { name: string; overload?: string }; type: MiscType }) => {
   const miscTempTabs = {
      userType: 'temp-user-type-props',
      sequence: 'temp-sequence-props',
      trigger: 'temp-trigger-props',
      triggerFunction: 'temp-trigger-function-props',
      function: 'temp-function-props',
      routine: 'temp-routine-props',
      scheduler: 'temp-scheduler-props'
   };

   newTab({
      uid: props.connection.uid,
      elementName: misc.name,
      overload: misc.overload,
      schema: props.database.name,
      type: miscTempTabs[type],
      elementType: type
   });

   setBreadcrumbs({ schema, [type]: misc.name, overload: misc.overload ?? null });
};

const openDataTab = ({ schema, table }: { schema: string; table: TableInfos }) => {
   newTab({
      uid: props.connection.uid,
      elementName: table.name,
      schema: props.database.name,
      type: 'data',
      elementType: table.type
   });
   setBreadcrumbs({ schema, [table.type]: table.name });
};

const openMiscPermanentTab = ({ schema, misc, type }: { schema: string; misc: { name: string; overload?: string }; type: MiscType }) => {
   const miscTabs = {
      userType: 'user-type-props',
      sequence: 'sequence-props',
      trigger: 'trigger-props',
      triggerFunction: 'trigger-function-props',
      function: 'function-props',
      routine: 'routine-props',
      scheduler: 'scheduler-props'
   };

   newTab({
      uid: props.connection.uid,
      elementName: misc.name,
      overload: misc.overload,
      schema: props.database.name,
      type: miscTabs[type],
      elementType: type
   });
   setBreadcrumbs({ schema, [type]: misc.name, overload: misc.overload ?? null });
};

const showSchemaContext = (event: MouseEvent, schema: string) => {
   emit('show-schema-context', { event, schema });
};

const showTableContext = (event: MouseEvent, table: TableInfos) => {
   emit('show-table-context', { event, schema: props.database.name, table });
};

const showMiscContext = (event: MouseEvent, misc: TriggerInfos | TriggerFunctionInfos | RoutineInfos | FunctionInfos | EventInfos | UserTypeInfos | SequenceInfos) => {
   emit('show-misc-context', { event, schema: props.database.name, misc });
};

const showMiscFolderContext = (event: MouseEvent, type: string) => {
   if (workspacesStore.isReadOnlySchema(props.connection.uid, props.database.name)) return; // Nothing can be added
   emit('show-misc-folder-context', { event, schema: props.database.name, type });
};

const piePercentage = (val: number) => {
   const perc = val / maxSize.value * 100;
   return { background: `conic-gradient(var(--size-chart-fill) ${perc}%, var(--size-chart-track) 0)` };
};

const setBreadcrumbs = (payload: Breadcrumb) => {
   const nextBreadcrumbs: Breadcrumb = {
      function: null,
      routine: null,
      query: null,
      scheduler: null,
      schema: null,
      table: null,
      trigger: null,
      triggerFunction: null,
      materializedView: null,
      userType: null,
      sequence: null,
      view: null,
      overload: null,
      ...payload
   };
   if ((Object.keys(nextBreadcrumbs) as (keyof Breadcrumb)[]).every(key => breadcrumbs.value[key] === nextBreadcrumbs[key]))
      return;

   changeBreadcrumbs(payload);
};

const highlightSchema = (name: string) => highlightSchemaName(search.value, name);

/** `database.schema` of an attached database: when there isn't room for both, it's the database that is cut */
const nameParts = computed(() => {
   const { name, attached } = props.database;
   return attached && name.startsWith(`${attached.name}.`)
      ? { database: attached.name, schema: name.slice(attached.name.length) }
      : { database: '', schema: name };
});

/** A name that doesn't fit is shown whole by its tooltip */
const titleCutName = (event: MouseEvent) => {
   const label = (event.target as HTMLElement).closest<HTMLElement>('.schema-name, .table-name > span:not([class]), .misc-name > span');
   if (!label) return;
   const isCut = [label, ...label.children].some(el => el.scrollWidth > el.clientWidth && el.clientWidth > 0);
   if (isCut) label.title = label.textContent;
   else label.removeAttribute('title');
};

const highlightElement = (name: string) => highlightElementName(search.value, props.database.name, name);

const checkLoadingStatus = (name: string, type: string) => {
   return workspace.value.loadingElements.some(el =>
      el.name === name &&
      el.type === type &&
      el.schema === props.database.name);
};

defineExpose({ selectSchema, schemaAccordion });
</script>

<style lang="scss">
.workspace-explorebar-database {
  .selected {
    font-weight: 700;
  }

  .database-name {
    position: sticky;
    top: 0;
    z-index: 2;

    // An even height: with an odd one the icon lands on half a pixel and the label looks raised
    > div {
      line-height: 1rem;
    }

    .schema-label {
      display: flex;
      align-items: center;
      flex: 1;
      min-width: 0;

      &.has-size {
        padding-right: 1.1rem;
      }
    }

    .schema-name {
      display: flex;
      min-width: 0;

      > span {
        flex: 0 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      // Gives its room to the name of the schema, which tells the ones of the same database apart
      > .schema-database {
        flex-shrink: 1000;
        min-width: 1.5rem;
      }
    }

    .schema-size {
      visibility: hidden;
      // As wide as the pie of the tables, for the icon to be centered on their column
      width: 14px;
      justify-content: center;

      > svg {
        flex-shrink: 0;
      }
    }

    &.search-pending {
      color: var(--text-muted);
    }
  }

  .database-name,
  .misc-name,
  a.table-name {
    display: flex;
    align-items: center;
    padding: 0.1rem 0.2rem 0.1rem 0.1rem;
    cursor: pointer;
    font-size: 0.7rem;

    > svg,
    > .loading {
      flex-shrink: 0;
    }

    > span {
      overflow: hidden;
      white-space: nowrap;
      display: block;
      text-overflow: ellipsis;
    }

    .database-icon,
    .table-icon,
    .misc-icon {
      opacity: 0.7;
    }

    .loading {
      height: 18px;
      width: 18px;

      &::after {
        height: 0.6rem;
        width: 0.6rem;
      }
    }
  }

  // Hidden from the AI agent: quieter name, crossed out AI mark after it
  a.table-name.ai-hidden {
    > span:not(.text-assistive, .ai-hidden-icon),
    .table-icon {
      opacity: 0.5;
    }

    .ai-hidden-icon {
      display: flex;
      flex-shrink: 0;
      margin-left: 0.3rem;
      opacity: 0.6;
    }
  }

  // Also inside the table names, whose spans are blocks: centered on the name, not on its baseline
  .busy-icon,
  a.table-name > .busy-icon {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    margin-left: 0.3rem;
    cursor: pointer;
    color: var(--primary-color);
  }

  .attached-icon {
    display: flex;
    flex-shrink: 0;
    margin-left: 0.3rem;
    opacity: 0.6;
  }

  .routine-overload {
    color: var(--text-muted);
    font-weight: 400;
  }

  .misc-name {
    line-height: 1;
    padding: 0.1rem 0.2rem 0.1rem 0.1rem;
    position: relative;

    // Taller than the line, or the overflow would cut the descenders
    > span {
      line-height: 1.2;
    }
  }

  .database-name,
  .misc-name {
    &:hover,
    &[data-context-open] {
      border-radius: $border-radius;

      .schema-size {
        visibility: visible;
      }
    }
  }

  // The minimum width of the menus would push names and marks out of a narrow bar
  // No padding on the right: the hover of tables and elements ends where the one of schemas and folders does
  .menu {
    min-width: 0;
    padding-right: 0;
  }

  .menu-item {
    line-height: 1.2;
    position: relative;

    // Room for the mark on the right, only where there is one
    &:has(> .table-size, > .disabled-indicator) > a.table-name {
      padding-right: 1.1rem;
    }

    &:hover,
    &[data-context-open],
    &.selected {
      border-radius: $border-radius;
    }
  }

  .database-tables {
    margin-left: 1.2rem;
  }

  .database-misc {
    margin-left: 1.6rem;

    .open-folder {
      display: none;
    }

    .accordion[open] .accordion-header {
       > .misc-icon {
          display: none;
          &.open-folder {
             display: initial;
          }
      }
   }

    .accordion-body {
      margin-bottom: 0.2rem;
    }
  }

  .schema-size,
  .table-size,
  .disabled-indicator {
    position: absolute;
    right: 0;
    top: 0;
    cursor: pointer;
    display: flex;
    align-items: center;
    height: 100%;
    opacity: 0.4;
    transition: opacity 0.2s;

    &:hover {
      opacity: 1;
    }

    &::after {
      font-weight: 400;
      font-size: 0.5rem;
      line-height: 1.2; // Not the one of the row, taller for a schema
    }

    .pie {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      display: flex;
      justify-content: center;
      align-items: center;
    }
  }
}
</style>
