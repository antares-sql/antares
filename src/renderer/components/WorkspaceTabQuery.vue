<template>
   <div
      v-show="isVisible"
      class="workspace-query-tab column col-12 columns col-gapless no-outline p-0"
      :class="{ 'toolbar-top': queryToolbarPosition === 'top' }"
      tabindex="0"
   >
      <div class="workspace-query-runner column col-12">
         <!-- Setting "Query toolbar" above the editor: the toolbar below moves here, also in the keyboard order.
            Above the AI banner, which stays next to the editor it refers to -->
         <div :data-query-toolbar="tab.uid" />
         <div
            v-if="aiState?.access"
            class="ai-tab-banner"
            :class="{ 'ai-tab-proposal': aiState.reason }"
            role="status"
         >
            <BaseIcon
               icon-name="chat+spark"
               :size="16"
               class="mr-1"
            />
            <span v-if="aiState.reason">
               <strong>{{ t('ai.proposedChange') }}</strong>: {{ aiState.reason }}
            </span>
            <span v-else>{{ t('ai.agentHasAccess') }}</span>
            <div class="ai-tab-banner-actions">
               <button
                  v-if="aiState.previewSql"
                  type="button"
                  class="btn btn-sm"
                  @click="openPreview"
               >
                  {{ t('ai.openPreview') }}
               </button>
               <button
                  type="button"
                  class="btn btn-link btn-sm"
                  @click="revokeAccess"
               >
                  {{ t('ai.revokeAccess') }}
               </button>
            </div>
         </div>
         <QueryEditor
            v-show="isVisible"
            id="query-editor"
            ref="queryEditor"
            v-model="query"
            :original="filePath ? lastSavedQuery : null"
            :auto-focus="true"
            :workspace="workspace"
            :schema="breadcrumbsSchema"
            :height="editorHeight"
            editor-classes="editor-query"
            formattable
         >
            <template #actions>
               <button
                  type="button"
                  class="cm-editor-action"
                  :disabled="!query || isQuering"
                  :title="t('general.clear')"
                  :aria-label="t('general.clear')"
                  @click="clear()"
               >
                  <BaseIcon icon-name="eraser" :size="18" />
               </button>
            </template>
         </QueryEditor>
         <div ref="resizer" class="query-area-resizer" />
         <Teleport
            :to="toolbarTarget"
            :disabled="queryToolbarPosition !== 'top'"
            defer
         >
            <BaseToolbar
               ref="queryAreaFooter"
               class="workspace-query-runner-footer"
               :class="{'manual-commit': !autocommit}"
            >
               <div class="workspace-query-buttons">
                  <div
                     class="run-button"
                     @mouseenter="setCancelButtonVisibility(true)"
                     @mouseleave="setCancelButtonVisibility(false)"
                  >
                     <button
                        v-if="showCancel && isQuering"
                        class="btn btn-primary btn-sm cancellable"
                        :disabled="!query"
                        :title="t('general.cancel')"
                        @click="killTabQuery()"
                     >
                        <BaseIcon icon-name="x" :size="24" />
                        <span class="d-invisible pr-1">{{ t('general.run') }}</span>
                     </button>
                     <button
                        v-else
                        class="btn btn-primary btn-sm"
                        :class="{'loading':isQuering}"
                        :disabled="!query"
                        :title="t('general.run')"
                        @click="runQuery(query)"
                     >
                        <BaseIcon
                           class="mr-1"
                           icon-name="play"
                           :size="24"
                        />
                        <span>{{ t('general.run') }}</span>
                     </button>
                  </div>
                  <!-- Always in its place, disabled while running: the same items as the context menu of the editor -->
                  <div class="dropdown run-menu">
                     <button
                        class="btn btn-primary btn-sm dropdown-toggle run-menu-toggle"
                        :disabled="isQuering || !query"
                        :title="t('database.moreRunOptions')"
                        :aria-label="t('database.moreRunOptions')"
                        tabindex="0"
                        @focus="refreshRunMenu"
                     >
                        <BaseIcon icon-name="caret-down" :size="20" />
                     </button>
                     <ul class="menu text-left">
                        <template v-for="item in runItems" :key="item.action">
                           <li
                              v-if="item.separated"
                              class="divider"
                              role="separator"
                           />
                           <li class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand"
                                 :class="{ 'disabled': !isQueryRunItemEnabled(item, runMenuState) }"
                                 :aria-disabled="!isQueryRunItemEnabled(item, runMenuState) || undefined"
                                 @click="isQueryRunItemEnabled(item, runMenuState) && runAction(item.action)"
                              >
                                 <BaseIcon
                                    :icon-name="item.icon"
                                    :size="18"
                                    class="mr-1"
                                 />
                                 {{ t(item.i18n) }}
                              </a>
                           </li>
                        </template>
                     </ul>
                  </div>
                  <div class="commit-group">
                     <button
                        v-if="!autocommit"
                        class="btn btn-dark btn-sm commit-action mr-0"
                        :class="{'loading':isQuering}"
                        :disabled="!hasTransaction"
                        :title="t('database.commit')"
                        @click="commitTab()"
                     >
                        <BaseIcon
                           class="mr-1"
                           icon-name="box+arrow"
                           :size="24"
                        />
                        <span>{{ t('database.commit') }}</span>
                     </button>
                     <button
                        v-if="!autocommit"
                        class="btn btn-dark btn-sm commit-action mr-0"
                        :class="{'loading':isQuering}"
                        :disabled="!hasTransaction"
                        :title="t('database.rollback')"
                        @click="rollbackTab()"
                     >
                        <BaseIcon
                           class="mr-1"
                           icon-name="undo"
                           :size="24"
                        />
                        <span>{{ t('database.rollback') }}</span>
                     </button>
                     <div class="dropdown">
                        <button
                           class="btn btn-dark btn-sm dropdown-toggle commit-mode mr-0"
                           :title="`${t('database.commitMode')}: ${autocommit ? t('database.autoCommit') : t('database.manualCommit')}`"
                           tabindex="0"
                        >
                           <BaseIcon
                              class="mr-1"
                              icon-name="commit"
                              :size="24"
                           />
                           <span>{{ autocommit ? t('database.autoCommit') : t('database.manualCommit') }}</span>
                           <BaseIcon icon-name="caret-down" :size="20" />
                        </button>
                        <ul class="menu text-left">
                           <li class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand"
                                 :class="{'disabled': isQuering}"
                                 :aria-disabled="isQuering"
                                 @click="chooseAutocommit(true)"
                              >
                                 <BaseIcon
                                    icon-name="check"
                                    :class="{'d-invisible': !autocommit}"
                                    :size="18"
                                 />
                                 {{ t('database.autoCommit') }}
                              </a>
                           </li>
                           <li class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand"
                                 :class="{'disabled': isQuering}"
                                 :aria-disabled="isQuering"
                                 @click="chooseAutocommit(false)"
                              >
                                 <BaseIcon
                                    icon-name="check"
                                    :class="{'d-invisible': autocommit}"
                                    :size="18"
                                 />
                                 {{ t('database.manualCommit') }}
                              </a>
                           </li>
                        </ul>
                     </div>
                  </div>

                  <div class="divider-vert py-3" />

                  <BaseToolbarOverflow>
                     <div class="dropdown">
                        <div class="btn-group">
                           <button
                              v-if="filePath"
                              class="btn btn-dark btn-sm mr-0"
                              :disabled="!isChanged"
                              :title="t('application.saveFile')"
                              @click="saveFile()"
                           >
                              <BaseIcon icon-name="save+check" :size="24" />
                           </button>
                           <button
                              v-else
                              class="btn btn-dark btn-sm mr-0"
                              :disabled="!query"
                              :title="t('application.saveFileAs')"
                              @click="saveFileAs()"
                           >
                              <BaseIcon icon-name="save+plus" :size="24" />
                           </button>
                           <button
                              class="btn btn-dark btn-sm dropdown-toggle px-0"
                              :title="t('application.fileOptions')"
                              tabindex="0"
                           >
                              <BaseIcon icon-name="caret-down" :size="20" />
                           </button>
                           <ul class="menu text-left">
                              <li v-if="filePath" class="menu-item">
                                 <a
                                    v-button
                                    role="menuitem"
                                    tabindex="-1"
                                    class="c-hand"
                                    @click="saveFileAs()"
                                 >
                                    <BaseIcon icon-name="save+plus" :size="18" />
                                    {{ t('application.saveFileAs') }}
                                 </a>
                              </li>
                              <li class="menu-item">
                                 <a
                                    v-button
                                    role="menuitem"
                                    tabindex="-1"
                                    class="c-hand"
                                    @click="openFile()"
                                 >
                                    <BaseIcon icon-name="folder-open" :size="18" />
                                    {{ t('application.openFile') }}
                                 </a>
                              </li>
                           </ul>
                        </div>
                     </div>
                     <div class="dropdown">
                        <div class="btn-group">
                           <button
                              class="btn btn-dark btn-sm mr-0"
                              :disabled="isQuering"
                              :title="t('database.savedQueries')"
                              @click="openSavedModal()"
                           >
                              <BaseIcon icon-name="notebook+heart" :size="24" />
                           </button>
                           <button
                              class="btn btn-dark btn-sm dropdown-toggle px-0"
                              :title="t('application.noteOptions')"
                              tabindex="0"
                           >
                              <BaseIcon icon-name="caret-down" :size="20" />
                           </button>
                           <ul class="menu text-left">
                              <li class="menu-item">
                                 <a
                                    v-button
                                    role="menuitem"
                                    tabindex="-1"
                                    class="c-hand"
                                    :class="{'disabled': isQuering || isQuerySaved || query.length < 5}"
                                    :aria-disabled="isQuering || isQuerySaved || query.length < 5"
                                    @click="openSaveNoteModal()"
                                 >
                                    <BaseIcon icon-name="heart+plus" :size="18" />
                                    {{ t('application.saveQuery') }}
                                 </a>
                              </li>
                           </ul>
                        </div>
                     </div>
                     <button
                        class="btn btn-dark btn-sm"
                        :disabled="isQuering"
                        :title="t('general.history')"
                        @click="openHistoryModal()"
                     >
                        <BaseIcon icon-name="history" :size="24" />
                     </button>
                     <template #menu>
                        <li v-if="filePath" class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              :class="{'disabled': !isChanged}"
                              :aria-disabled="!isChanged"
                              @click="saveFile()"
                           >
                              <BaseIcon icon-name="save+check" :size="18" />
                              {{ t('application.saveFile') }}
                           </a>
                        </li>
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              :class="{'disabled': !query}"
                              :aria-disabled="!query"
                              @click="saveFileAs()"
                           >
                              <BaseIcon icon-name="save+plus" :size="18" />
                              {{ t('application.saveFileAs') }}
                           </a>
                        </li>
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              @click="openFile()"
                           >
                              <BaseIcon icon-name="folder-open" :size="18" />
                              {{ t('application.openFile') }}
                           </a>
                        </li>
                        <li class="divider" />
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              :class="{'disabled': isQuering}"
                              :aria-disabled="isQuering"
                              @click="openSavedModal()"
                           >
                              <BaseIcon icon-name="notebook+heart" :size="18" />
                              {{ t('database.savedQueries') }}
                           </a>
                        </li>
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              :class="{'disabled': isQuering || isQuerySaved || query.length < 5}"
                              :aria-disabled="isQuering || isQuerySaved || query.length < 5"
                              @click="openSaveNoteModal()"
                           >
                              <BaseIcon icon-name="heart+plus" :size="18" />
                              {{ t('application.saveQuery') }}
                           </a>
                        </li>
                        <li class="divider" />
                        <li class="menu-item">
                           <a
                              v-button
                              role="menuitem"
                              tabindex="-1"
                              class="c-hand"
                              :class="{'disabled': isQuering}"
                              :aria-disabled="isQuering"
                              @click="openHistoryModal()"
                           >
                              <BaseIcon icon-name="history" :size="18" />
                              {{ t('general.history') }}
                           </a>
                        </li>
                     </template>
                  </BaseToolbarOverflow>
               </div>
               <div class="workspace-query-info">
                  <div class="input-group" :title="t('database.schema')">
                     <BaseIcon
                        class="input-group-addon addon-sm p-0 px-1"
                        icon-name="database"
                        :size="28"
                     />

                     <BaseSelect
                        v-model="selectedSchema"
                        :options="[{value: null, label: t('database.noSchema')}, ...databaseSchemas.map(el => ({label: el, value: el}))]"
                        class="form-select select-sm text-bold"
                     />
                  </div>
               </div>
            </BaseToolbar>
         </Teleport>
      </div>
      <WorkspaceTabQueryEmptyState v-if="!results.length && !plan && !queryError && !isQuering" :customizations="workspace.customizations" />
      <div class="workspace-query-results p-relative column col-12">
         <BaseLoader v-if="isQuering" />
         <WorkspaceTabQueryError
            v-if="queryError && !isQuering"
            :message="queryError"
            :statement-index="scriptError?.statementIndex"
            :statement-count="scriptError?.statementCount"
            :statement="scriptError?.statement"
            :error-range="scriptError?.errorRange"
            :can-locate="!!failedRange"
            @locate="showFailedStatement"
         />
         <WorkspaceTabResultsBar
            v-if="results.length && (!isQuering || isSorting)"
            :disabled="!hasResults || isQuering"
            :parquet="!!workspace.customizations.parquetExport && resultsWithRows.length > 0"
            :exporting="isExporting"
            :summary="!!workspace.customizations.dataSummary && resultsWithRows.length > 0"
            @copy="copyTable"
            @export="downloadTable"
            @export-parquet="downloadTable('parquet')"
            @cancel-export="askCancelExport"
            @summary="showSummary"
         >
            <div class="d-flex" :title="t('database.queryDuration')">
               <BaseIcon
                  class="mr-1"
                  icon-name="hourglass"
                  :size="16"
               /> <b>{{ durationsCount / 1000 }}s</b>
            </div>
            <!-- Written out, as in the data tab -->
            <div v-if="resultsCount || resultSets.length">
               {{ t('general.results') }}: <b>{{ localeString(resultsCount) }}</b>
            </div>
            <div
               v-if="isTruncated"
               class="d-flex text-warning"
               :title="t('application.queryResultsTruncated', { rows: localeString(queryResultsLimit) })"
            >
               <BaseIcon
                  class="mr-1"
                  icon-name="alert-triangle"
                  :size="16"
               /> {{ t('application.queryResultsLimited', { rows: localeString(queryResultsLimit) }) }}
            </div>
            <div v-if="hasAffected">
               {{ t('database.affectedRows') }}: <b>{{ localeString(affectedCount) }}</b>
            </div>
            <template v-if="resultsWithRows.length" #actions>
               <!-- Same segmented control as the notes filter: one tab stop, arrows, no focus ring after a click -->
               <div v-radiogroup="t('chart.resultView')" class="btn-group result-view">
                  <div
                     class="btn btn-sm"
                     :class="showChart || showPlan ? 'btn-dark' : 'btn-primary'"
                     role="radio"
                     :aria-checked="!showChart && !showPlan"
                     :title="t('chart.grid')"
                     @click="setResultView('grid')"
                  >
                     <BaseIcon icon-name="table" :size="20" />
                     <span>{{ t('chart.grid') }}</span>
                  </div>
                  <div
                     v-if="plan"
                     class="btn btn-sm"
                     :class="showPlan ? 'btn-primary' : 'btn-dark'"
                     role="radio"
                     :aria-checked="showPlan"
                     :title="t('database.plan')"
                     @click="setResultView('plan')"
                  >
                     <BaseIcon icon-name="list+search" :size="20" />
                     <span>{{ t('database.plan') }}</span>
                  </div>
                  <div
                     v-else
                     class="btn btn-sm"
                     :class="[showChart ? 'btn-primary' : 'btn-dark', { disabled: !chartToShow }]"
                     role="radio"
                     :aria-checked="showChart"
                     :aria-disabled="!chartToShow"
                     :title="chartToShow ? t('chart.chart') : t('chart.noChart')"
                     @click="chartToShow && setResultView('chart')"
                  >
                     <BaseIcon icon-name="chart" :size="20" />
                     <span>{{ t('chart.chart') }}</span>
                  </div>
               </div>
            </template>
            <template v-if="showChart" #copy-items>
               <li class="divider" role="separator" />
               <li class="menu-item">
                  <a
                     v-button
                     role="menuitem"
                     tabindex="-1"
                     class="c-hand"
                     @click="queryChart?.copyImage()"
                  >{{ t('chart.image') }}</a>
               </li>
            </template>
            <template v-if="showChart" #export-items>
               <li class="divider" role="separator" />
               <li class="menu-item">
                  <a
                     v-button
                     role="menuitem"
                     tabindex="-1"
                     class="c-hand"
                     @click="queryChart?.saveImage('png')"
                  >{{ t('chart.pngImage') }}</a>
               </li>
               <li class="menu-item">
                  <a
                     v-button
                     role="menuitem"
                     tabindex="-1"
                     class="c-hand"
                     @click="queryChart?.saveImage('svg')"
                  >{{ t('chart.svgImage') }}</a>
               </li>
            </template>
         </WorkspaceTabResultsBar>
         <WorkspaceTabQueryChart
            v-if="showChart"
            ref="queryChart"
            :results="resultsWithRows"
            :chart="tab.chart"
            @update:chart="updateTabChart({ uid: connection.uid, tab: tab.uid, chart: $event })"
         />
         <WorkspaceTabQueryPlan
            v-if="showPlan"
            ref="queryPlan"
            :plan="plan"
            :previous="comparedPlan"
            :can-analyze="canAnalyze"
            :can-ask-agent="canAskAgent"
            :table-of="planStepTable"
            @analyze="measurePlan"
            @ask-agent="askAgentAboutPlan"
            @open-indexes="openPlanIndexes"
         />
         <WorkspaceTabQueryTable
            v-if="results"
            v-show="(!isQuering || isSorting) && !showChart && !showPlan"
            ref="queryTable"
            :is-quering="isQuering"
            :results="results"
            :tab-uid="tab.uid"
            :conn-uid="connection.uid"
            :is-visible="isVisible"
            :is-active="isActive"
            :is-sortable-query="isSortableQuery"
            :rows-name="rowsName"
            mode="query"
            @hard-sort="sortResults"
            @update-field="updateField"
            @update-rows="updateRows"
            @edits-change="onEditsChange"
            @delete-selected="deleteSelected"
            @export-all="exportAllRows"
         />
      </div>
      <ModalDataSummary
         v-if="summaryParams"
         :uid="connection.uid"
         :params="summaryParams"
         @close="closeSummary"
      />
      <ConfirmModal
         v-if="isCancelExportAsked && isExporting"
         :confirm-text="t('database.cancelExport')"
         :cancel-text="t('database.keepExporting')"
         @confirm="cancelExport"
         @hide="isCancelExportAsked = false"
      >
         <template #header>
            {{ t('database.cancelExport') }}
         </template>
         <template #body>
            {{ t('database.cancelExportRollback') }}
         </template>
      </ConfirmModal>
      <ConfirmModal
         v-if="isMeasureConfirm"
         :confirm-text="t('database.runAndMeasure')"
         :disable-autofocus="true"
         @confirm="explainQuery({ analyze: true, query: explainedQuery, confirmed: true })"
         @hide="isMeasureConfirm = false"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning"
                  :size="24"
               /> {{ t('database.measureRealTimings') }}
            </div>
         </template>
         <template #body>
            <p>{{ t('database.measureChangesData') }}</p>
            <pre class="measure-query">{{ explainedQuery }}</pre>
         </template>
      </ConfirmModal>
      <ConfirmModal
         v-if="busyConfirm"
         :confirm-text="t('tasks.runAnyway')"
         :disable-autofocus="true"
         @confirm="settleBusyConfirm(true)"
         @hide="settleBusyConfirm(false)"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="alert-triangle"
                  class="mr-1 text-warning"
                  :size="24"
               /> {{ t('tasks.runAnyway') }}
            </div>
         </template>
         <template #body>
            <p>{{ busyConfirm.message }}</p>
         </template>
      </ConfirmModal>
      <ModalAiRunConfirm
         v-if="aiConfirm"
         :sql="aiConfirm.sql"
         :client="workspace.client"
         @confirm="settleAiConfirm(true)"
         @close="settleAiConfirm(false)"
      />
      <ModalHistory
         v-if="isHistoryOpen"
         :connection="connection"
         @select-query="selectQuery"
         @close="isHistoryOpen = false"
      />
      <ModalSaveQueryNote
         v-if="isSaveNoteOpen"
         :default-name="suggestedNoteName"
         @confirm="saveQuery"
         @hide="isSaveNoteOpen = false"
      />
      <WorkspaceTabQueryEditorContext
         v-if="editorContext"
         :context-event="editorContext.event"
         :target="editorContext.target"
         :has-selection="editorContext.hasSelection"
         :has-query-at-cursor="editorContext.hasQueryAtCursor"
         :can-explain="!!workspace.customizations.explain"
         :has-file="!!filePath"
         :is-changed="!!isChanged"
         :is-empty="!query"
         @run="runQuery(query, { exact: true })"
         @run-selection="runQuery(queryEditor.getSelectedText(), { exact: true })"
         @run-at-cursor="runQueryAtCursor({ exact: true })"
         @explain="explainQuery()"
         @clear="clear"
         @save-file="saveFile"
         @save-file-as="saveFileAs"
         @open-file="openFile"
         @close-context="editorContext = null"
      />
   </div>
</template>

<script setup lang="ts">
import { AiTabState } from 'common/interfaces/ai';
import { ClientCode, ConnectionParams, QueryResult, ScriptErrorContext } from 'common/interfaces/antares';
import { DataSummaryParams } from 'common/interfaces/dataSummary';
import { PlanNode, QueryPlan } from 'common/interfaces/explain';
import { isAiEnabled, resolveAiPolicy } from 'common/libs/aiPolicy';
import { busyStatement } from 'common/libs/busyElements';
import { extractChartComment, writeChartComment } from 'common/libs/charts/chartComment';
import { chartForResults, validateChartConfig } from 'common/libs/charts/chartConfig';
import { tableNameOf } from 'common/libs/fileDatabases';
import { ResultColumns, resultColumns, sortedQuery, withWrittenColumns } from 'common/libs/sortedQuery';
import { statementOfResult } from 'common/libs/sqlScanner';
import { changesData, onlyReads, summarizeStatements } from 'common/libs/sqlStatementSummary';
import { querySplitter } from 'common/libs/sqlUtils';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { Component, computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, Prop, Ref, ref, shallowRef, toRaw, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import BaseToolbarOverflow from '@/components/BaseToolbarOverflow.vue';
import ModalAiRunConfirm from '@/components/ModalAiRunConfirm.vue';
import ModalDataSummary from '@/components/ModalDataSummary.vue';
import ModalHistory from '@/components/ModalHistory.vue';
import ModalSaveQueryNote from '@/components/ModalSaveQueryNote.vue';
import QueryEditor from '@/components/QueryEditor.vue';
import WorkspaceTabQueryEditorContext from '@/components/WorkspaceTabQueryEditorContext.vue';
import WorkspaceTabQueryEmptyState from '@/components/WorkspaceTabQueryEmptyState.vue';
import WorkspaceTabQueryError from '@/components/WorkspaceTabQueryError.vue';
import WorkspaceTabQueryPlan from '@/components/WorkspaceTabQueryPlan.vue';
import WorkspaceTabQueryTable from '@/components/WorkspaceTabQueryTable.vue';
import WorkspaceTabResultsBar from '@/components/WorkspaceTabResultsBar.vue';
import { useFilters } from '@/composables/useFilters';
import { useResultTables } from '@/composables/useResultTables';
import { RowsExportFormat, RowsExportOptions, useRowsExport } from '@/composables/useRowsExport';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import { announce } from '@/libs/a11y/announce';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { chatDeps } from '@/libs/ai/chatDeps';
import { lineDiff } from '@/libs/ai/lineDiff';
import { planPromptBlock } from '@/libs/ai/promptContext';
import { aiTabState } from '@/libs/ai/tabActionsDeps';
import { chartFields, chartRows } from '@/libs/charts/chartFields';
import { EditorApi } from '@/libs/editorApi';
import { agentPlanOf, comparablePlans, explainTarget, isFullScan, planFromResult, planNodes, PlanTable, schemasOfQuery, tableOfStep } from '@/libs/explain';
import { ExportFormat } from '@/libs/exportRows';
import { requestIndexes } from '@/libs/pendingIndexes';
import { isQueryRunItemEnabled, QueryRunAction, queryRunItems, QueryRunState } from '@/libs/queryRunActions';
import { shownResultSets } from '@/libs/resultSets';
import { statementRange } from '@/libs/statementRange';
import { taskLabel } from '@/libs/tasks';
import { useAiChatStore } from '@/stores/aiChat';
import { useApplicationStore } from '@/stores/application';
import { useConsoleStore } from '@/stores/console';
import { useHistoryStore } from '@/stores/history';
import { useNotificationsStore } from '@/stores/notifications';
import { useScratchpadStore } from '@/stores/scratchpad';
import { useSettingsStore } from '@/stores/settings';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

// ECharts is large: loaded with the first chart shown, not at startup
const WorkspaceTabQueryChart = defineAsyncComponent(() => import(/* webpackChunkName: "WorkspaceTabQueryChart" */'@/components/WorkspaceTabQueryChart.vue'));
const { localeString } = useFilters();

const props = defineProps({
   tabUid: String,
   connection: Object as Prop<ConnectionParams>,
   tab: Object,
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean
});

/** After a change of the rows. A script that does more than reading never runs again by itself: the grid already shows the change */
const reloadTable = () => {
   if (onlyReads(lastQuery.value, workspace.value.client as ClientCode)) runQuery(lastQuery.value, { exact: true });
   else showResults(results.value); // Counts the rows left
};

/** AI side of the tab: the agent may read and write it while it has access */
const aiState = computed(() => aiTabState(props.tab as never));

const revokeAccess = () => {
   workspacesStore.setTabAccess({ uid: props.connection.uid, tab: props.tab.uid, access: false });
};

// Lines changed by the agent flash for a moment (a write of the agent sets lastWriteAt just before the content)
watch(() => props.tab.content, (content: string, previous: string) => {
   const at = aiState.value?.lastWriteAt;
   if (!at || Date.now() - at > 2000) return;
   const diff = lineDiff(previous ?? '', content ?? '', 5000) ?? [];
   const changed: number[] = [];
   let line = 0;
   for (const row of diff) {
      if (row.type === 'del') continue;
      line++;
      if (row.type === 'add') changed.push(line);
   }
   nextTick(() => queryEditor.value?.flashLines?.(changed));
});

/** The preview of a proposed change opens in a new tab: the user runs it */
const openPreview = () => {
   workspacesStore.newTab({ uid: props.connection.uid, type: 'query', content: aiState.value.previewSql, schema: breadcrumbsSchema.value });
};

/** Pending confirmation of a run of agent SQL */
const aiConfirm = ref<{ sql: string; resolve:(ok: boolean) => void } | null>(null);

const askAiConfirm = (sql: string) => new Promise<boolean>(resolve => {
   aiConfirm.value = { sql, resolve };
});

const settleAiConfirm = (ok: boolean) => {
   aiConfirm.value?.resolve(ok);
   aiConfirm.value = null;
};

/**
 * SQL (by hand or by the agent) that changes the structure of an element in use by a background task: not blocked,
 * the database decides, but the user confirms it first
 */
const tasksStore = useTasksStore();
const busyConfirm = ref<{ message: string; resolve:(ok: boolean) => void } | null>(null);

const confirmBusyStatements = (sql: string) => {
   const found = busyStatement(
      summarizeStatements(sql, workspace.value.client as ClientCode),
      tasksStore.tasks,
      props.connection.uid,
      selectedSchema.value || breadcrumbsSchema.value
   );
   if (!found) return Promise.resolve(true);
   return new Promise<boolean>(resolve => {
      busyConfirm.value = { message: t('tasks.statementOnBusy', { object: found.object, task: taskLabel(found.task, t) }), resolve };
   });
};

const settleBusyConfirm = (ok: boolean) => {
   busyConfirm.value?.resolve(ok);
   busyConfirm.value = null;
};

/** Outcome of a run of a tab the agent has access to, read with get_tab_result (never the rows) */
const recordAiRun = (lastRun: AiTabState['lastRun']) => {
   if (!aiState.value?.access) return;
   workspacesStore.setTabAi({ uid: props.connection.uid, tab: props.tab.uid, ai: { lastRun } });
};

const {
   queryTable,
   isQuering,
   updateField,
   updateRows,
   guardEdits,
   deleteSelected
} = useResultTables(props.connection.uid, reloadTable);

const { saveHistory } = useHistoryStore();
const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { showScratchpad } = useApplicationStore();
const { addNote } = useScratchpadStore();

const { consoleHeight } = storeToRefs(useConsoleStore());
const { executeSelected, queryResultsLimit, defaultAutocommit, queryToolbarPosition, aiEnabled } = storeToRefs(useSettingsStore());
const { changeAiPanelOpen } = useSettingsStore();
const aiChat = useAiChatStore();

/** Column of the result (1-based position) to sort a query by */
interface QuerySort {
   position: number;
   dir: 'asc' | 'desc';
}

const {
   getWorkspace,
   changeBreadcrumbs,
   updateTabContent,
   updateTabChart,
   setUnsavedChanges,
   newTab
} = workspacesStore;

const queryEditor: Ref<Component & EditorApi & { $el: HTMLElement }> = ref(null);
const queryAreaFooter: Ref<InstanceType<typeof BaseToolbar>> = ref(null);
/** The chart view: its image is copied and saved from the results bar menus */
const queryChart: Ref<{ copyImage: () => Promise<void>; saveImage: (format: 'png' | 'svg') => Promise<void> }> = ref(null);
/** Menu of the query editor: its actions plus cut/copy/paste */
const editorContext: Ref<{ event: MouseEvent; target: HTMLElement; hasSelection: boolean; hasQueryAtCursor: boolean }> = ref(null);
const resizer: Ref<HTMLDivElement> = ref(null);
const queryName = ref('');
const query = ref('');
const filePath = ref('');
const lastQuery = ref('');
/** Order the results were asked in, from their headers */
const lastSort = ref<QuerySort>(null);
/** Columns of the last query as written, without a sort */
const lastColumns = shallowRef<ResultColumns>(null);
/** The last query is running again for another sort: its rows stay in sight, and the headers can be clicked again */
const isSorting = ref(false);
/** Sort chosen while the previous one was running, read as soon as it ends (`sort` null: as the query is written) */
let nextSort: { sort: QuerySort | null } | null = null;
const lastSavedQuery = ref('');
/** Chart written in the file with the query (its JSON, '' without one): changing only the chart changes the file */
const lastSavedChart = ref('');
const isCancelling = ref(false);
const showCancel = ref(false);
const autocommit = ref(defaultAutocommit.value);
const results = ref([]);
const selectedSchema = ref(null);
const resultsCount = ref(0);
const durationsCount = ref(0);
const affectedCount = ref(null);
const queryError = ref<string>(null);
/** Where the last script stopped, with the text that was run and the cursor then, to find the statement in the editor */
const scriptError = ref<ScriptErrorContext & { executed: string; cursor: number }>(null);
const editorHeight = ref(200);
/** Text last saved as a note from this tab: saving it again is disabled until the query changes */
const savedNoteQuery = ref<string>(null);
const isQuerySaved = computed(() => savedNoteQuery.value === query.value);
/** Placeholder above the editor that receives the toolbar when the "Query toolbar" setting puts it there */
const toolbarTarget = computed(() => `[data-query-toolbar="${CSS.escape(props.tab.uid)}"]`);
const isHistoryOpen = ref(false);
const isSaveNoteOpen = ref(false);
/** Name suggested when saving as note: the file of the tab, without the extension */
const suggestedNoteName = computed(() => (queryName.value || '').replace(/\.sql$/i, ''));
const debounceTimeout = ref(null);

const workspace = computed(() => getWorkspace(props.connection.uid));
const breadcrumbsSchema = computed(() => workspace.value.breadcrumbs.schema || null);
const databaseSchemas = computed(() => {
   return workspace.value.structure.reduce((acc, curr) => {
      acc.push(curr.name);
      return acc;
   }, []);
});
const hasResults = computed(() => results.value.length && results.value[0].rows);
const hasAffected = computed(() => affectedCount.value || (!resultSets.value.length && affectedCount.value !== null));
const chartKey = computed(() => props.tab.chart ? JSON.stringify(props.tab.chart) : '');
const isChanged = computed(() => {
   return filePath.value && (lastSavedQuery.value !== query.value || lastSavedChart.value !== chartKey.value);
});

const getCurrentQueryAtCursor = () => {
   if (!queryEditor.value) return '';

   const cursorIndex = queryEditor.value.getCursorIndex();
   const allQueries = querySplitter(query.value, workspace.value.client as ClientCode);

   if (!allQueries.length) return '';

   let currentStart = 0;
   for (const localQuery of allQueries) {
      const localIndex = query.value.indexOf(localQuery, currentStart);
      if (localIndex === -1) continue;

      const localEnd = localIndex + localQuery.length;
      const isInsideQuery = cursorIndex >= localIndex && cursorIndex <= localEnd;
      if (isInsideQuery)
         return localQuery;

      currentStart = localEnd;
   }

   return '';
};

watch(query, (val) => {
   clearTimeout(debounceTimeout.value);

   debounceTimeout.value = setTimeout(() => {
      updateTabContent({
         elementName: queryName.value,
         filePath: filePath.value,
         uid: props.connection.uid,
         tab: props.tab.uid,
         type: 'query',
         schema: selectedSchema.value,
         content: val
      });
   }, 200);
});

watch(queryName, (val) => {
   clearTimeout(debounceTimeout.value);

   debounceTimeout.value = setTimeout(() => {
      updateTabContent({
         elementName: val,
         filePath: filePath.value,
         uid: props.connection.uid,
         tab: props.tab.uid,
         type: 'query',
         schema: selectedSchema.value,
         content: query.value
      });
   }, 200);
});

watch(() => props.isActive, (val) => {
   if (val) {
      changeBreadcrumbs({ schema: selectedSchema.value, query: aiState.value?.title || `Query #${props.tab.index}` });
      setTimeout(() => {
         if (queryEditor.value)
            queryEditor.value.focus();
      }, 0);
   }
});

watch(selectedSchema, () => {
   changeBreadcrumbs({ schema: selectedSchema.value, query: aiState.value?.title || `Query #${props.tab.index}` });

   // Not a choice of the user: the structure is gone (e.g. a disconnection), the saved tab keeps its schema
   if (!selectedSchema.value && !databaseSchemas.value.length) return;
   updateTabContent({
      elementName: queryName.value,
      filePath: filePath.value,
      uid: props.connection.uid,
      tab: props.tab.uid,
      type: 'query',
      schema: selectedSchema.value,
      content: query.value
   });
});

watch(databaseSchemas, () => {
   if (!databaseSchemas.value.includes(selectedSchema.value))
      selectedSchema.value = null;
}, { deep: true });

watch(() => props.tab.content, () => {
   query.value = props.tab.content;
   const editorValue = queryEditor.value.getValue();

   if (editorValue !== query.value)// If change not rendered in editor
      queryEditor.value.setValue(query.value);
});

watch(isChanged, (val) => {
   changedBesideEdits = val;
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val || editsCount.value > 0 });
});

/** Cells of the results changed and not saved yet: reading the rows again would lose them */
const editsCount = ref(0);
/** The tab has other unsaved changes: its file, or a transaction to commit */
let changedBesideEdits = false;

const onEditsChange = (count: number) => {
   if (count && !editsCount.value) changedBesideEdits = !!props.tab.isChanged;
   if (!!count !== !!editsCount.value)
      setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: !!count || changedBesideEdits });
   editsCount.value = count;
};

/** Manual commit because of a script with autocommit that left its transaction open: until it ends */
let isScriptTransaction = false;

/** The connection of the tab, with manual commit, has a transaction to end. When the server can't tell, it might have one */
const hasTransaction = ref(false);

const checkTransaction = async () => {
   if (autocommit.value) {
      hasTransaction.value = false;
      return;
   }
   const { status, response } = await Schema.isTabInTransaction({ uid: props.connection.uid, tabUid: props.tab.uid });
   hasTransaction.value = status !== 'success' || !!response;
};

/** The commit mode after a query, with the transaction that the scripts started or ended */
const followTransaction = (isOpen: boolean) => {
   if (isOpen && autocommit.value) {
      autocommit.value = false;
      isScriptTransaction = true;
      addNotification({ status: 'warning', message: t('database.scriptTransactionOpen') });
   }
   else if (!isOpen && isScriptTransaction)
      transactionEnded();
};

/**
 * Back to auto commit only without a transaction open, also one that just read: the queries would go on another connection,
 * and its changes would be lost with the one of the tab. How to end it is up to the user, never done without a word
 */
const chooseAutocommit = async (value: boolean) => {
   if (isQuering.value || value === autocommit.value) return;
   if (!value) {
      autocommit.value = false;
      return;
   }
   if (warnTabConnectionBusy()) return;

   isQuering.value = true;
   await checkTransaction();
   if (hasTransaction.value) addNotification({ status: 'warning', message: t('database.endTransactionFirst') });
   else {
      await Schema.destroyConnectionToCommit({ uid: props.connection.uid, tabUid: props.tab.uid });
      transactionEnded();
      autocommit.value = true;
   }
   isQuering.value = false;
};

/** After a commit or a rollback */
const transactionEnded = () => {
   if (isScriptTransaction) {
      isScriptTransaction = false;
      autocommit.value = true;
   }
   changedBesideEdits = !!isChanged.value; // The file of the tab
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: changedBesideEdits || editsCount.value > 0 });
};

/**
 * Runs a query of the editor, or (`rerun`) the last one again sorted by a column of its result: the result
 * can be limited to the first rows, so it's sorted by the database (not saved in the history).
 * `exact`: runs `query` even when the "execute selected query" setting would run the selection instead
 * (the editor menu has an entry for each of them)
 */
const runQuery = async (query: string, { rerun = false, sort, exact = false }: { rerun?: boolean; sort?: QuerySort; exact?: boolean } = {}) => {
   if (!query || isQuering.value || aiConfirm.value || busyConfirm.value) return;
   if (warnTabConnectionBusy()) return;
   if (queryTable.value?.editsCount) {
      guardEdits(() => runQuery(query, { rerun, sort, exact }));
      return;
   }

   if (executeSelected.value && !rerun && !exact) {
      const selectedQuery = queryEditor.value.getSelectedText();
      if (selectedQuery) query = selectedQuery;
   }

   // SQL written by the AI agent runs only after the user saw what it does (the tab is not busy meanwhile)
   if (aiState.value?.access && !rerun && !(await askAiConfirm(query))) return;
   if (!rerun && !(await confirmBusyStatements(query))) return;

   isQuering.value = true;
   isSorting.value = rerun;
   nextSort = null;

   if (!rerun) {
      clearTabData();
      queryTable.value.resetSort();
   }

   try { // Query Data
      const getParams = () => ({
         uid: props.connection.uid,
         schema: selectedSchema.value,
         tabUid: props.tab.uid,
         autocommit: autocommit.value,
         query: sort ? sortBy(query, sort) : query,
         maxRows: queryResultsLimit.value || undefined
      });

      const cursor = queryEditor.value?.getCursorIndex() ?? 0;
      let params = getParams();
      let result = await Schema.rawQuery(params);
      // The rows in an order no longer wanted are not shown
      while (nextSort && result.status === 'success') {
         sort = nextSort.sort;
         nextSort = null;
         params = getParams();
         result = await Schema.rawQuery(params);
      }
      const { status, response, script } = result;
      followTransaction(!!result.openTransaction);
      if (rerun) clearTabData();

      if (status === 'success') {
         const list: QueryResult[] = Array.isArray(response) ? response : [response];
         if (!rerun) lastColumns.value = list[0] ? resultColumns(list[0]) : null;
         showResults(sort && lastColumns.value ? list.map(result => withWrittenColumns(result, lastColumns.value)) : list);
         refreshChart();
         showWrittenPlan(query);

         recordAiRun({
            status: 'success',
            affectedRows: affectedCount.value,
            rows: resultsCount.value,
            sql: params.query,
            at: Date.now(),
            // Names only, for set_chart: the agent never gets the rows
            columns: resultsWithRows.value.map(result => chartFields(result).map(field => field.name))
         });

         announce(affectedCount.value !== null && !resultSets.value.length
            ? t('application.queryDoneAffected', { affected: affectedCount.value, duration: durationsCount.value / 1000 })
            : t('application.queryDone', { rows: resultsCount.value, duration: durationsCount.value / 1000 }));

         if (!autocommit.value)
            setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: true });

         if (!rerun) {
            saveHistory(params);
            queryEditor.value.focus();
         }
      }
      else {
         recordAiRun({ status: 'error', affectedRows: null, rows: 0, error: String(response), sql: params.query, at: Date.now() });
         queryError.value = String(response);
         if (script) {
            scriptError.value = { ...script, executed: query, cursor };
            // The statements before the failed one ran: their results stay in sight under the error
            if (script.results.length) showResults(script.results);
         }
         // The panel shows it; a toast only when the tab is not in sight (it failed while the user was elsewhere)
         if (!props.isVisible) addNotification({ status: 'error', message: queryError.value });
      }
   }
   catch (err) {
      if (rerun) clearTabData();
      queryError.value = err.stack;
      if (!props.isVisible) addNotification({ status: 'error', message: queryError.value });
   }

   await checkTransaction();
   isQuering.value = false;
   isSorting.value = false;
   lastSort.value = sort ?? null;
   if (!rerun) lastQuery.value = query;
};

const showResults = (list: QueryResult[]) => {
   results.value = list;
   resultsCount.value = list.reduce((acc, curr) => acc + (curr.rows ? curr.rows.length : 0), 0);
   durationsCount.value = list.reduce((acc, curr) => acc + curr.duration, 0);
   affectedCount.value = list
      .filter(result => result.report !== null)
      .reduce<number | null>((acc, curr) => {
         if (acc === null) acc = 0;
         return acc + (curr.report ? curr.report.affectedRows : 0);
      }, null);
};

/** The failed statement of the last script in the editor: null once that text is edited away */
const failedRange = computed(() => {
   // A single statement is worth finding only when the engine tells where in it the error is
   if (!scriptError.value || (scriptError.value.statementCount < 2 && !scriptError.value.errorRange)) return null;
   return statementRange({
      doc: query.value,
      executed: scriptError.value.executed,
      index: scriptError.value.statementIndex,
      client: workspace.value.client as ClientCode,
      cursor: scriptError.value.cursor
   });
});

/** Selects the part where the engine says the statement failed, or the whole statement */
const showFailedStatement = () => {
   if (!failedRange.value) return;
   const { from, to, start } = failedRange.value;
   const error = scriptError.value.errorRange;
   if (error)
      queryEditor.value.selectRange?.(start + error.from, start + error.to);
   else
      queryEditor.value.selectRange?.(from, to);
};

/** Sort of a column header: the last query runs again sorted by that column, or as written when the sort is removed */
const sortResults = ({ position, dir, field }: QuerySort & { field: string }) => {
   const sort = field ? { position, dir } : null;
   if (isSorting.value) nextSort = { sort };
   else runQuery(lastQuery.value, { rerun: true, sort });
};

/** The last query sorted by a column of its result */
const sortBy = (query: string, { position, dir }: QuerySort) => sortedQuery(query, workspace.value.client as ClientCode, position, dir, lastColumns.value
   ? { columns: lastColumns.value.fields, version: workspace.value.version?.number }
   : undefined);

/** A single SELECT can be sorted by the database (sortedQuery): other statements, or scripts, are not sorted */
const isSortableQuery = computed(() => {
   const client = workspace.value.client as ClientCode;
   return !!lastQuery.value &&
      querySplitter(lastQuery.value, client).length === 1 &&
      sortedQuery(lastQuery.value, client, 1, 'asc') !== null;
});

const isTruncated = computed(() => results.value.some(result => result.truncated));

/** Result sets of the grid, in the same order */
const resultSets = computed(() => shownResultSets(results.value));
/** Result sets the chart can draw */
const resultsWithRows = computed(() => (results.value as QueryResult[]).filter(result => result.rows?.length));
const chartResults = computed(() => resultsWithRows.value.map(result => {
   const fields = chartFields(result);
   return { fields, rows: chartRows(result, fields) };
}));
const isChartValid = computed(() => !!props.tab.chart && validateChartConfig(props.tab.chart, chartResults.value).ok);
/** The chart the Chart button shows: the tab's own, or the one Antares proposes for this result */
const chartToShow = computed(() => chartForResults(props.tab.chart, chartResults.value));
const showChart = computed(() => props.tab.resultView === 'chart' && !isQuering.value && isChartValid.value);

/** Switching view never runs the query again: the chart draws the rows already loaded */
const setResultView = (view: 'grid' | 'chart' | 'plan') => {
   if (view === 'chart' && !isChartValid.value) {
      // A chart whose columns are gone is replaced only when the user asks for the chart view
      if (!chartToShow.value) return;
      updateTabChart({ uid: props.connection.uid, tab: props.tab.uid, chart: chartToShow.value, resultView: 'chart' });
      return;
   }
   updateTabChart({ uid: props.connection.uid, tab: props.tab.uid, resultView: view });
};

/**
 * After a run the chart view stays: a chart whose columns are no longer in the result is replaced
 * by the one proposed for the new result, the grid shows when nothing can be drawn
 */
const refreshChart = () => {
   if (props.tab.resultView !== 'chart' || !resultsWithRows.value.length || isChartValid.value) return;
   const chart = chartToShow.value;
   updateTabChart({ uid: props.connection.uid, tab: props.tab.uid, ...(chart ? { chart } : {}), resultView: chart ? 'chart' : 'grid' });
};

/** Plan of the last explained query (or of an EXPLAIN written by hand), shown in place of grid and chart */
const plan = ref<QueryPlan>(null);
/** The query of the plan, to measure it: null for an EXPLAIN written by hand */
const explainedQuery = ref<string>(null);
const queryPlan = ref<InstanceType<typeof WorkspaceTabQueryPlan>>(null);
const isMeasureConfirm = ref(false);
/** The last plan of each kind in the tab (estimated, measured): the next one of the same kind is compared with it */
const lastPlans: { estimated: QueryPlan | null; analyzed: QueryPlan | null } = { estimated: null, analyzed: null };
/** The previous plan the shown one is compared with: null when there is none of the same kind on a same table */
const comparedPlan = ref<QueryPlan>(null);

/** Shows a new plan, compared with the previous one of the same kind */
const showNewPlan = (next: QueryPlan) => {
   const kind = next.analyzed ? 'analyzed' : 'estimated';
   comparedPlan.value = comparablePlans(lastPlans[kind], next) ? lastPlans[kind] : null;
   lastPlans[kind] = next;
   plan.value = next;
   loadScannedSchemas(next);
};

/** The indexes of a read-only schema can't be opened */
const isEditableSchema = ({ name }: { name: string }) => !workspacesStore.isReadOnlySchema(props.connection.uid, name);

/**
 * The explorer loads the tables of a schema only when it is opened: those a full scan may read are loaded, to offer
 * their indexes. The schema of the tab and those written in the query; without a schema in the tab, all of them.
 */
const loadScannedSchemas = (next: QueryPlan) => {
   if (!workspace.value.customizations.indexes || !planNodes(next.root).some(isFullScan)) return;
   const tabSchema = selectedSchema.value || breadcrumbsSchema.value;
   const schemas = (workspace.value.structure ?? []).filter(isEditableSchema).map(schema => schema.name);
   const written = schemasOfQuery(explainedQuery.value ?? '');
   const wanted = tabSchema
      ? [tabSchema, ...schemas.filter(schema => written.has(schema.toLowerCase()))]
      : schemas;
   for (const schema of new Set(wanted)) workspacesStore.ensureSchemaLoaded({ uid: props.connection.uid, schema });
};

/** The table a step of the plan reads, when its indexes can be opened */
const planStepTable = (node: PlanNode) => {
   const { customizations } = workspace.value;
   if (!customizations.indexes || !customizations.tableSettings || !isFullScan(node)) return null;
   const tables = (workspace.value.structure ?? [])
      .filter(isEditableSchema)
      .flatMap(schema => schema.tables.filter(table => table.type === 'table').map(table => ({ schema: schema.name, name: table.name })));
   return tableOfStep(node, explainedQuery.value ?? '', tables, selectedSchema.value || breadcrumbsSchema.value);
};

/** The SQL that gave a plan written by hand (EXPLAIN ... in the tab): its tables are checked for the agent */
const writtenPlanSql = ref<string>(null);

/** The plan as the agent may see it (values removed): null when it reads a table hidden from the agent */
const agentPlan = computed(() => {
   if (!plan.value) return null;
   const tables = (workspace.value.structure ?? []).filter(schema => !schema.attached).flatMap(schema => schema.tables.map(table => table.name));
   const attached = (workspace.value.structure ?? []).filter(schema => schema.attached).map(schema => schema.attached.name);
   return agentPlanOf(plan.value, explainedQuery.value ?? writtenPlanSql.value, resolveAiPolicy(props.connection.ai), tables, attached);
});

/** null: no agent on this connection; a string: why it can't be asked now */
const canAskAgent = computed<boolean | string | null>(() => {
   if (!aiEnabled.value || !isAiEnabled(resolveAiPolicy(props.connection.ai))) return null;
   if (!agentPlan.value) return t('database.askAgentHiddenTables');
   if (aiChat.chat(props.connection.uid).busy) return t('database.askAgentBusy');
   return true;
});

/** Opens the AI panel and asks the agent about the plan shown (without an agent the panel says how to add one) */
const askAgentAboutPlan = () => {
   changeAiPanelOpen(true);
   if (!chatDeps.agent() || canAskAgent.value !== true) return;
   aiChat.send(props.connection.uid, t('database.askAgentAboutPlan'), [planPromptBlock(explainedQuery.value, agentPlan.value)]);
};

const openPlanIndexes = (table: PlanTable) => {
   requestIndexes(props.connection.uid, table.schema, table.name);
   newTab({ uid: props.connection.uid, schema: table.schema, elementName: table.name, type: 'table-props', elementType: 'table' });
   changeBreadcrumbs({ schema: table.schema, table: table.name });
};

const showPlan = computed(() => !!plan.value && !isQuering.value && (props.tab.resultView === 'plan' || !results.value.length));

/** null: the real timings can't be measured; a string: why not now */
const canAnalyze = computed<boolean | string | null>(() => {
   if (!workspace.value.customizations.explainAnalyze || !explainedQuery.value) return null;
   if (props.connection.readonly && changesData(explainedQuery.value, workspace.value.client as ClientCode)) return t('database.measureReadonly');
   return true;
});

/**
 * Plan of the selection, else of the query at the cursor, on the connection of the tab. Not in the history.
 * With `analyze` the query runs: a query that changes data is confirmed first.
 */
const explainQuery = async ({ analyze = false, query: given = null as string, confirmed = false } = {}) => {
   if (isQuering.value || !workspace.value.customizations.explain) return;
   isMeasureConfirm.value = false;
   if (warnTabConnectionBusy()) return;

   let query = given;
   if (!query) {
      const target = explainTarget(queryEditor.value?.getSelectedText() ?? '', getCurrentQueryAtCursor(), sql => querySplitter(sql, workspace.value.client as ClientCode));
      if ('problem' in target) {
         addNotification({ status: 'warning', message: target.problem === 'several' ? t('database.explainOneQuery') : t('database.noQueryToExplain') });
         return;
      }
      query = target.query;
   }

   if (analyze && !confirmed && changesData(query, workspace.value.client as ClientCode)) {
      explainedQuery.value = query;
      isMeasureConfirm.value = true;
      return;
   }

   if (queryTable.value?.editsCount) {
      guardEdits(() => explainQuery({ analyze, confirmed: true, query }));
      return;
   }

   const byKeyboard = isKeyboardModality();
   isQuering.value = true;
   clearTabData();

   const { status, response } = await Schema.explainQuery({
      uid: props.connection.uid,
      schema: selectedSchema.value,
      tabUid: props.tab.uid,
      autocommit: autocommit.value,
      query,
      analyze
   });
   await checkTransaction();
   isQuering.value = false;

   if (status === 'success') {
      explainedQuery.value = query;
      showNewPlan(response);
      setResultView('plan');
      if (analyze && !autocommit.value) setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: true });
      // From the keyboard the next step is the plan: its costliest step gets the focus
      if (byKeyboard) nextTick(() => queryPlan.value?.focusCostliest());
   }
   else {
      queryError.value = String(response);
      if (!props.isVisible) addNotification({ status: 'error', message: queryError.value });
   }
};

const measurePlan = () => {
   if (explainedQuery.value) explainQuery({ analyze: true, query: explainedQuery.value });
};

/** The result of an EXPLAIN written by hand is shown as a tree too, the grid a click away */
const showWrittenPlan = (sql: string) => {
   const [only] = results.value;
   const written = results.value.length === 1 ? planFromResult(only.fields, only.rows) : null;
   if (written) {
      explainedQuery.value = null;
      writtenPlanSql.value = sql;
      showNewPlan(written);
      setResultView('plan');
   }
   else if (props.tab.resultView === 'plan')
      setResultView('grid');
};

/** What the Run menu offers, read when it opens: the editor keeps its selection meanwhile */
const runMenuState = ref<QueryRunState>({ hasSelection: false, hasQueryAtCursor: false, canExplain: false });
const runItems = computed(() => queryRunItems({ ...runMenuState.value, canExplain: !!workspace.value.customizations.explain }));
const refreshRunMenu = () => {
   runMenuState.value = {
      hasSelection: !!queryEditor.value?.getSelectedText(),
      hasQueryAtCursor: !!getCurrentQueryAtCursor(),
      canExplain: !!workspace.value.customizations.explain
   };
};

const runAction = (action: QueryRunAction) => {
   if (action === 'run-selection') runQuery(queryEditor.value.getSelectedText(), { exact: true });
   else if (action === 'run-at-cursor') runQueryAtCursor({ exact: true });
   else explainQuery();
};

const explainListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen) explainQuery();
};

const killTabQuery = async () => {
   if (isCancelling.value) return;

   isCancelling.value = true;
   nextSort = null; // Cancelling stops the sort waiting for its turn too

   try {
      const params = {
         uid: props.connection.uid,
         tabUid: props.tab.uid
      };

      await Schema.killTabQuery(params);
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isCancelling.value = false;
};

const setCancelButtonVisibility = (val: boolean) => {
   if (workspace.value.customizations.cancelQueries)
      showCancel.value = val;
};

const clearTabData = () => {
   plan.value = null;
   results.value = [];
   resultsCount.value = 0;
   durationsCount.value = 0;
   affectedCount.value = null;
   queryError.value = null;
   scriptError.value = null;
};

const resize = (e: MouseEvent) => {
   const el = queryEditor.value.$el;
   const queryFooterHeight = queryAreaFooter.value.$el.clientHeight;
   const bottom = e.pageY || resizer.value.getBoundingClientRect().bottom;
   const maxHeight = window.innerHeight - 100 - queryFooterHeight - consoleHeight.value;
   let localEditorHeight = bottom - el.getBoundingClientRect().top;
   if (localEditorHeight > maxHeight) localEditorHeight = maxHeight;
   if (localEditorHeight < 50) localEditorHeight = 50;
   editorHeight.value = localEditorHeight;
};

const resizeResults = () => queryTable.value.resizeResults();

/** The editor shrinks when the window or the space left by the console gets too small for it */
const onWindowResize = async () => {
   if (!queryEditor.value) return;
   const el = queryEditor.value.$el;
   const queryFooterHeight = queryAreaFooter.value.$el.clientHeight;
   const bottom = resizer.value.getBoundingClientRect().bottom;
   const maxHeight = Math.max(50, window.innerHeight - 100 - queryFooterHeight - consoleHeight.value);
   const localEditorHeight = bottom - el.getBoundingClientRect().top;

   if (localEditorHeight > maxHeight) {
      editorHeight.value = maxHeight;
      // The results start higher now
      await nextTick();
      if (queryTable.value && results.value.length) resizeResults();
   }
};

watch(consoleHeight, onWindowResize);

const stopResize = () => {
   window.removeEventListener('mousemove', resize);
   window.removeEventListener('mouseup', stopResize);
   if (queryTable.value && results.value.length)
      resizeResults();

   if (queryEditor.value)
      queryEditor.value.resize();
};

const beautify = () => queryEditor.value?.format();

const openHistoryModal = () => {
   isHistoryOpen.value = true;
};

const openSaveNoteModal = () => {
   isSaveNoteOpen.value = true;
};

/** `title`: name given in the modal, empty for none (the list then names the query by its text) */
const saveQuery = (title: string) => {
   addNote({
      uid: uidGen('N'),
      cUid: workspace.value.uid,
      type: 'query',
      date: new Date(),
      note: query.value,
      isArchived: false,
      title: title || undefined,
      ...(props.tab.chart ? { chart: toRaw(props.tab.chart) } : {})
   });
   savedNoteQuery.value = query.value;
};

const openSavedModal = () => {
   showScratchpad('query');
};

const selectQuery = (sql: string) => {
   if (queryEditor.value)
      queryEditor.value.setValue(sql);

   isHistoryOpen.value = false;
};

const clear = () => guardEdits(() => {
   if (queryEditor.value)
      queryEditor.value.setValue('');
   clearTabData();
});

/** Name of the exported file, and of the table of rows that have none */
const rowsName = computed(() => `${props.tab.type}-${props.tab.index}`);

const downloadTable = (format: RowsExportFormat) => {
   queryTable.value.downloadTable(format, rowsName.value);
};

const { isExporting, exportAll, cancelExport } = useRowsExport(props.connection.uid);

/** The statement of the shown result, to run it again, whole, on the connection of the tab */
const shownStatement = () => {
   const client = workspace.value.client as ClientCode;
   const result = resultSets.value[queryTable.value.resultsetIndex];
   const statement = statementOfResult(lastQuery.value, client, (results.value as QueryResult[]).indexOf(result));
   if (!statement) return null;

   const sort = lastSort.value;
   return {
      statement,
      sorted: (sort && sortBy(statement, sort)) || statement,
      tab: { tabUid: props.tab.uid, schema: selectedSchema.value, autocommit: autocommit.value }
   };
};

/**
 * With manual commit the export runs on the connection of the tab, inside its transaction: until it ends a query,
 * a commit or a rollback would wait without a word. Said instead of leaving the tab stuck
 */
const tabConnectionBusy = ref(false);

const warnTabConnectionBusy = () => {
   if (tabConnectionBusy.value) addNotification({ status: 'warning', message: t('tasks.tabConnectionBusy') });
   return tabConnectionBusy.value;
};

/** The statement of the shown result runs again, whole */
const exportAllRows = async (format: RowsExportFormat, options: RowsExportOptions) => {
   const shown = shownStatement();
   if (!shown) return;

   const name = props.tab.elementName ? tableNameOf(workspace.value.customizations, props.tab.elementName).replace(/_sql$/i, '') : `query-${props.tab.index}`;
   tabConnectionBusy.value = !shown.tab.autocommit;
   const outcome = await exportAll(name, format, { ...shown.tab, source: { type: 'query', query: shown.sorted } }, options);
   tabConnectionBusy.value = false;
   // Where an interrupted query aborts the transaction, the tab can go on only after a rollback
   if (outcome?.cancelled && !shown.tab.autocommit && workspace.value.customizations.cancelAbortsTransaction) rollbackTab();
   else checkTransaction();
};

const isCancelExportAsked = ref(false);

/** With manual commit, where it aborts the transaction, stopping it undoes the changes of the tab not yet committed */
const askCancelExport = () => {
   if (autocommit.value || !workspace.value.customizations.cancelAbortsTransaction) cancelExport();
   else isCancelExportAsked.value = true;
};

const summaryParams = ref<DataSummaryParams>(null);

const showSummary = () => {
   const shown = shownStatement();
   if (shown) summaryParams.value = { ...shown.tab, source: { type: 'query', query: shown.statement } };
};

const closeSummary = () => {
   summaryParams.value = null;
   checkTransaction();
};

const copyTable = (format: ExportFormat) => {
   queryTable.value.copyTable(format);
};

const commitTab = async () => {
   if (warnTabConnectionBusy()) return;
   const byKeyboard = isKeyboardModality();
   isQuering.value = true;
   try {
      const params = {
         uid: props.connection.uid,
         tabUid: props.tab.uid
      };

      const { status, response } = await Schema.commitTab(params);
      if (status === 'error') throw new Error(response);
      transactionEnded();
      addNotification({ status: 'success', message: t('general.actionSuccessful', { action: 'COMMIT' }) });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   await checkTransaction();
   isQuering.value = false;
   // The button that had the focus is disabled now
   if (byKeyboard && !hasTransaction.value) nextTick(() => queryEditor.value?.focus());
};

const rollbackTab = async () => {
   if (warnTabConnectionBusy()) return;
   const byKeyboard = isKeyboardModality();
   isQuering.value = true;
   try {
      const params = {
         uid: props.connection.uid,
         tabUid: props.tab.uid
      };

      const { status, response } = await Schema.rollbackTab(params);
      if (status === 'error') throw new Error(response);
      transactionEnded();
      addNotification({ status: 'success', message: t('general.actionSuccessful', { action: 'ROLLBACK' }) });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   await checkTransaction();
   isQuering.value = false;
   // The button that had the focus is disabled now
   if (byKeyboard && !hasTransaction.value) nextTick(() => queryEditor.value?.focus());
};

defineExpose({ resizeResults });

query.value = props.tab.content as string;
queryName.value = props.tab.elementName as string;
filePath.value = props.tab.filePath as string;
selectedSchema.value = props.tab.schema || breadcrumbsSchema.value;

window.addEventListener('resize', onWindowResize);

const reloadListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      runQuery(query.value);
};

const runQueryAtCursor = ({ exact = false } = {}) => {
   const queryAtCursor = getCurrentQueryAtCursor();
   if (queryAtCursor)
      runQuery(queryAtCursor, { exact });
};

const runQueryAtCursorListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (!props.isActive || hasModalOpen) return;

   runQueryAtCursor();
};

const formatListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      beautify();
};

const killQueryListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      killTabQuery();
};

const clearQueryListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      clear();
};

const historyListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      openHistoryModal();
};

const openFileListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      openFile();
};

const saveFileAsListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen)
      saveFileAs();
};

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   // The changed cells of the results have the same shortcut, unless the focus is in the editor
   if (props.isActive && !hasModalOpen && filePath && !queryTable.value?.canSaveEdits())
      saveFile();
};

const openFile = async () => {
   const result = await Application.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'SQL', extensions: ['sql', 'txt'] }] });
   if (result && !result.canceled) {
      const file = result.filePaths[0];
      const content = await Application.readFile({ filePath: file, encoding: 'utf-8' });
      const fileName = file.split('/').pop().split('\\').pop();
      if (props.tab.filePath && props.tab.filePath !== file) {
         newTab({
            uid: props.connection.uid,
            type: 'query',
            filePath: file,
            content: '',
            schema: selectedSchema.value,
            elementName: fileName
         });
      }
      else {
         filePath.value = file;
         queryName.value = fileName;
         applyFileContent(content, { showChart: true });
      }
   }
};

/** Writes the query to a file and notifies the outcome; true only if the file was actually written */
const writeQueryFile = async (path: string) => {
   const { status, response } = await Application.writeFile(path, writeChartComment(query.value, toRaw(props.tab.chart) ?? null));

   if (status !== 'success') {
      addNotification({ status: 'error', message: response });
      return false;
   }

   addNotification({ status: 'success', message: t('general.actionSuccessful', { action: t('application.saveFile') }) });
   lastSavedQuery.value = toRaw(query.value);
   lastSavedChart.value = chartKey.value;
   return true;
};

const saveFileAs = async () => {
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const result: any = await Application.showSaveDialog({
      filters: [{ name: 'SQL', extensions: ['sql'] }],
      defaultPath: (queryName.value !== undefined && !queryName.value.includes('.sql') ? `${queryName.value}.sql` : queryName.value) || 'query.sql'
   });

   if (result && !result.canceled && await writeQueryFile(result.filePath)) {
      queryName.value = result.filePath.split('/').pop().split('\\').pop();
      filePath.value = result.filePath;
   }
};

const saveFile = async () => {
   if (filePath.value)
      await writeQueryFile(filePath.value);
   else
      saveFileAs();
};

/**
 * Puts a .sql file in the tab: the query in the editor, its trailing `-- antares:chart` comment in the tab's chart.
 * `showChart`: the file was just opened, so its chart is shown at the first run (a restored tab keeps its view)
 */
const applyFileContent = (content: string, { showChart = false } = {}) => {
   const { sql, chart } = extractChartComment(content);
   query.value = sql;
   lastSavedQuery.value = sql;
   lastSavedChart.value = chart ? JSON.stringify(chart) : '';
   updateTabChart({
      uid: props.connection.uid,
      tab: props.tab.uid,
      chart,
      ...(showChart ? { resultView: chart ? 'chart' as const : 'grid' as const } : {})
   });
};

const loadFileContent = async (file: string) => {
   const content: unknown = await Application.readFile({ filePath: file, encoding: 'utf-8' });
   // The file is gone, or can't be read: the text saved with the tab stays
   if (typeof content !== 'string') {
      addNotification({ status: 'warning', message: (content as { response: string }).response });
      return;
   }
   // A tab just opened on the file has no view yet: its chart shows at the first run
   applyFileContent(content, { showChart: props.tab.resultView === undefined });
};

onMounted(() => {
   const localResizer = resizer.value;

   ipcRenderer.on('run-or-reload', reloadListener);
   ipcRenderer.on('run-query-at-cursor', runQueryAtCursorListener);
   ipcRenderer.on('explain-query', explainListener);
   ipcRenderer.on('format-query', formatListener);
   ipcRenderer.on('kill-query', killQueryListener);
   ipcRenderer.on('clear-query', clearQueryListener);
   ipcRenderer.on('query-history', historyListener);
   ipcRenderer.on('open-file', openFileListener);
   ipcRenderer.on('save-file-as', saveFileAsListener);
   ipcRenderer.on('save-content', saveContentListener);

   localResizer.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();

      window.addEventListener('mousemove', resize);
      window.addEventListener('mouseup', stopResize);
   });

   if (props.tab.autorun)
      runQuery(query.value);

   if (props.tab.filePath)
      loadFileContent(props.tab.filePath);

   queryEditor.value.$el.addEventListener('contextmenu', (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('.cm-content');
      if (!target) return; // Gutters and panels: the menu of the app (App.vue) or none

      e.preventDefault();
      e.stopPropagation(); // Not the plain cut/copy/paste menu of App.vue
      editorContext.value = {
         event: e,
         target,
         hasSelection: !!queryEditor.value.getSelectedText(),
         hasQueryAtCursor: !!getCurrentQueryAtCursor()
      };
   });
});

onBeforeUnmount(() => {
   window.removeEventListener('resize', onWindowResize);
   window.removeEventListener('mousemove', resize);
   window.removeEventListener('mouseup', stopResize);
   const params = {
      uid: props.connection.uid,
      tabUid: props.tab.uid
   };
   Schema.destroyConnectionToCommit(params);

   ipcRenderer.removeListener('run-or-reload', reloadListener);
   ipcRenderer.removeListener('run-query-at-cursor', runQueryAtCursorListener);
   ipcRenderer.removeListener('explain-query', explainListener);
   ipcRenderer.removeListener('format-query', formatListener);
   ipcRenderer.removeListener('kill-query', killQueryListener);
   ipcRenderer.removeListener('clear-query', clearQueryListener);
   ipcRenderer.removeListener('query-history', historyListener);
   ipcRenderer.removeListener('open-file', openFileListener);
   ipcRenderer.removeListener('save-file-as', saveFileAsListener);
   ipcRenderer.removeListener('save-content', saveContentListener);
});
</script>

<style lang="scss">
.measure-query {
  max-height: 8rem;
  margin: 0;
  overflow: auto;
  white-space: pre-wrap;
  font-family: var(--editor-font-family);
  user-select: text;
}

// Toolbar above the editor: a border parts it from the editor (some themes give both the same background);
// the results bar touches the editor, whose bottom border is enough
.workspace-query-tab.toolbar-top {
  .workspace-query-runner .workspace-query-runner-footer {
    // Same space above and below: at the bottom the resizer takes part of the one above
    padding-top: 0.35rem;
    padding-bottom: 0.35rem;
    border-bottom: var(--border-width) solid var(--separator);
  }

  .workspace-results-bar {
    border-top: 0;
  }
}

.workspace-tabs {
  align-content: baseline;

  .workspace-query-runner {
    position: relative;

    .query-area-resizer {
      height: 4px;
      margin-top: -2px;
      width: 100%;
      cursor: ns-resize;
      z-index: 99;
      transition: background 0.2s;

      &:hover {
         background: var(--primary-color-dark);
      }
    }

    .workspace-query-runner-footer {
      display: flex;
      flex-wrap: wrap;
      row-gap: 0.4rem;
      justify-content: space-between;
      padding: 0.3rem 0.6rem 0.4rem;
      align-items: center;
      min-height: 42px;

      .workspace-query-buttons,
      .workspace-query-info {
        display: flex;
        align-items: center;

        .btn {
          display: flex;
          align-items: center;
          align-self: center;
          margin-right: 0.4rem;
        }

        // As tall as the buttons (inline-block adds the line box height)
        .dropdown {
          display: flex;
        }
      }

      .workspace-query-info {
        overflow: visible;

        > div + div {
          padding-left: 0.6rem;
        }
      }

      // Run and its menu: one block of color, no gap and no line between them
      .run-button .btn {
        margin-right: 0;
        border-right-width: 0;
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
      }

      .run-menu-toggle {
        padding: 0 0.1rem;
        border-left-width: 0;
        border-top-left-radius: 0;
        border-bottom-left-radius: 0;
      }

      .commit-group {
        display: flex;

        .commit-mode {
          gap: 0.1rem;
          padding-right: 0.1rem;
        }

        .commit-action {
          border-radius: 0;

          &:first-child {
            border-top-left-radius: var(--radius);
            border-bottom-left-radius: var(--radius);
          }
        }
      }

      &.manual-commit .commit-mode {
        border-top-left-radius: 0;
        border-bottom-left-radius: 0;
      }

      .dropdown .menu .menu-item > a {
        display: flex;
        align-items: center;
        gap: 0.3rem;
        white-space: nowrap;

        &.disabled {
          opacity: 0.5;
          pointer-events: none;
        }
      }
    }
  }

  .workspace-query-results {
    min-height: 200px;
  }

  .ai-tab-banner {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.2rem 0.5rem;
    font-size: 0.65rem;
    border-left: 3px solid var(--primary-color);
    background: var(--bg-raised);

    &.ai-tab-proposal {
      border-left-color: var(--warning);
    }

    .ai-tab-banner-actions {
      margin-left: auto;
      display: flex;
      gap: 0.3rem;
    }
  }
}
</style>
