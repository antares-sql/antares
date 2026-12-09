<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container history-modal p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="history"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('general.history') }}: {{ connectionName }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div v-if="history.length" class="modal-body p-0 history-body">
               <div class="form-group has-icon-right p-2 m-0">
                  <input
                     v-model="searchTerm"
                     class="form-input"
                     type="text"
                     role="combobox"
                     aria-autocomplete="list"
                     aria-expanded="true"
                     :aria-controls="listId"
                     :aria-activedescendant="selectedRow ? optionId(selectedRow.key) : undefined"
                     :aria-label="t('database.searchForQueries')"
                     :placeholder="t('database.searchForQueries')"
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
               <div class="history-panes">
                  <div
                     :id="listId"
                     ref="listWrapper"
                     class="history-list"
                     role="listbox"
                     :aria-label="t('general.history')"
                  >
                     <BaseVirtualScroll
                        v-if="rows.length"
                        ref="virtualScroll"
                        :items="rows"
                        :item-height="rowHeight"
                        :visible-height="listHeight"
                        :scroll-element="listWrapper"
                     >
                        <template #default="{ items }">
                           <template v-for="row in items" :key="row.key">
                              <div
                                 v-if="row.kind === 'day'"
                                 class="history-day"
                                 role="presentation"
                              >
                                 {{ row.label }}
                              </div>
                              <div
                                 v-else
                                 :id="optionId(row.key)"
                                 class="history-row"
                                 :class="{ selected: selectedRow?.key === row.key }"
                                 role="option"
                                 :aria-selected="selectedRow?.key === row.key"
                                 @mousedown.prevent
                                 @click="selectKey(row.key)"
                                 @dblclick="insertQuery"
                              >
                                 <span class="history-sql cut-text" v-html="highlightSql(oneLine(row.record.sql), sqlDialect)" />
                                 <span class="history-time">{{ formatTime(row.record.date) }}</span>
                              </div>
                           </template>
                        </template>
                     </BaseVirtualScroll>
                     <div v-else class="history-no-match">
                        {{ t('database.noMatchingQueries') }}
                     </div>
                  </div>
                  <div class="history-preview">
                     <template v-if="selectedRecord">
                        <div class="history-preview-meta">
                           <span v-if="selectedRecord.schema">{{ selectedRecord.schema }} · </span>{{ formatDate(selectedRecord.date) }}
                        </div>
                        <div class="history-preview-sql history-sql">
                           <div
                              v-for="(line, i) in previewLines"
                              :key="i"
                              class="history-preview-line"
                           >
                              <span class="history-line-number" aria-hidden="true">{{ i + 1 }}</span>
                              <span class="history-line-code" v-html="line || '<br>'" />
                           </div>
                        </div>
                        <div class="history-actions">
                           <button class="btn btn-primary btn-sm" @click="insertQuery">
                              <BaseIcon
                                 icon-name="open-external"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ t('general.insert') }}
                           </button>
                           <button class="btn btn-dark btn-sm" @click="copyQuery">
                              <BaseIcon
                                 icon-name="copy"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ t('general.copy') }}
                           </button>
                           <button
                              class="btn btn-dark btn-sm"
                              :disabled="savedUids.has(selectedRecord.uid)"
                              :title="t('application.saveAsNote')"
                              @click="saveQuery"
                           >
                              <BaseIcon
                                 :icon-name="savedUids.has(selectedRecord.uid) ? 'check' : 'heart+plus'"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ savedUids.has(selectedRecord.uid) ? t('general.saved') : t('general.save') }}
                           </button>
                           <button
                              class="btn btn-dark btn-sm history-delete"
                              :title="t('general.delete')"
                              @click="deleteSelected"
                           >
                              <BaseIcon
                                 icon-name="trash+x"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ t('general.delete') }}
                           </button>
                        </div>
                     </template>
                  </div>
               </div>
               <div class="history-hints" aria-hidden="true">
                  <span class="history-hint" v-html="parseKeys(['↑↓'])" />
                  <span class="history-hint"><span v-html="parseKeys(['Enter'])" />{{ t('general.insert') }}</span>
                  <span class="history-hint"><span v-html="parseKeys(['Shift+Delete'])" />{{ t('general.delete') }}</span>
               </div>
            </div>
            <div v-else class="modal-body empty">
               <div class="empty-icon">
                  <BaseIcon icon-name="history" :size="48" />
               </div>
               <p class="empty-title h5">
                  {{ t('database.thereAreNoQueriesYet') }}
               </p>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { formatDateTime } from 'common/libs/dates';
import { uidGen } from 'common/libs/uidGen';
import {
   computed,
   nextTick,
   onBeforeUnmount,
   onMounted,
   Prop,
   Ref,
   ref,
   watch
} from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { copyText } from '@/libs/copyText';
import { highlightSql } from '@/libs/editor/sql/highlightSql';
import { buildHistoryRows, HistoryRow, moveSelection } from '@/libs/historyList';
import { useConnectionsStore } from '@/stores/connections';
import { HistoryRecord, useHistoryStore } from '@/stores/history';
import { useScratchpadStore } from '@/stores/scratchpad';

const { t, locale } = useI18n();
const { formatDate, parseKeys: formatKeys } = useFilters();

const { getHistoryByWorkspace, deleteQueryFromHistory } = useHistoryStore();
const { getConnectionName } = useConnectionsStore();
const { addNote } = useScratchpadStore();

const { trapRef } = useFocusTrap();

const props = defineProps({
   connection: Object as Prop<ConnectionParams>
});

const emit = defineEmits(['select-query', 'close']);

/** Height of every list row (day headers too), for the virtual scroll */
const rowHeight = 26;
const listId = uidGen('history-list');

const listWrapper = ref<HTMLDivElement>(null);
const virtualScroll: Ref<InstanceType<typeof BaseVirtualScroll>> = ref(null);
const listHeight = ref(400);
const searchTerm = ref('');
const localSearchTerm = ref('');
const selectedIndex = ref(-1);
/** History entries saved to the scratchpad while the modal is open */
const savedUids = ref(new Set<string>());
let searchTimeout: NodeJS.Timeout = null;
let resizeObserver: ResizeObserver = null;

const connectionName = computed(() => getConnectionName(props.connection.uid));
/** SQL dialect of the connection, to tokenize the queries as its code editor does */
const sqlDialect = computed(() => customizations[props.connection.client]?.sqlDialect);
const history = computed<HistoryRecord[]>(() => getHistoryByWorkspace(props.connection.uid) || []);
const filteredHistory = computed(() => {
   const term = localSearchTerm.value.toLowerCase();
   return term ? history.value.filter(q => q.sql.toLowerCase().includes(term)) : history.value;
});
const rows = computed<HistoryRow[]>(() => buildHistoryRows(filteredHistory.value, new Date(), locale.value));
const selectedRow = computed(() => {
   const row = rows.value[selectedIndex.value];
   return row?.kind === 'query' ? row : null;
});
const selectedRecord = computed(() => selectedRow.value?.record ?? null);
/** Highlighted lines of the selected query (highlightSql breaks lines with "\n" outside its spans) */
const previewLines = computed(() => selectedRecord.value
   ? highlightSql(selectedRecord.value.sql.replace(/\s+$/, ''), sqlDialect.value).split('\n')
   : []);

const parseKeys = (keys: string[]) => formatKeys(keys as unknown as Record<number, string>[]);
const optionId = (key: string) => `${listId}-${key}`;
/** Queries are shown on one line in the list */
const oneLine = (sql: string) => sql.replace(/\s+/g, ' ').trim();
const formatTime = (date: Date) => formatDateTime(date, 'HH:mm');

watch(searchTerm, () => {
   clearTimeout(searchTimeout);
   searchTimeout = setTimeout(() => {
      localSearchTerm.value = searchTerm.value;
   }, 200);
});

// A new search starts from its first result
watch(localSearchTerm, () => {
   selectedIndex.value = moveSelection(rows.value, -1, 0);
   if (listWrapper.value) listWrapper.value.scrollTop = 0;
});

/** Scrolls the list so that the selected row is visible */
const revealSelected = () => {
   const el = listWrapper.value;
   if (!el || selectedIndex.value < 0) return;

   const top = selectedIndex.value * rowHeight;
   // The day row before the first query of the list stays visible
   const wantedTop = moveSelection(rows.value, -1, 0) === selectedIndex.value ? 0 : top;

   if (wantedTop < el.scrollTop)
      el.scrollTop = wantedTop;
   else if (top + rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = top + rowHeight - el.clientHeight;
};

const select = (index: number) => {
   selectedIndex.value = index;
   nextTick(revealSelected);
};

const selectKey = (key: string) => {
   select(rows.value.findIndex(r => r.key === key));
};

const insertQuery = () => {
   if (selectedRecord.value) emit('select-query', selectedRecord.value.sql);
};

const copyQuery = () => {
   if (selectedRecord.value) copyText(selectedRecord.value.sql);
};

const saveQuery = () => {
   const record = selectedRecord.value;
   if (!record || savedUids.value.has(record.uid)) return;

   addNote({
      uid: uidGen('N'),
      cUid: props.connection.uid,
      type: 'query',
      date: new Date(),
      note: record.sql,
      isArchived: false
   });
   savedUids.value = new Set(savedUids.value).add(record.uid);
};

const deleteSelected = () => {
   const record = selectedRecord.value;
   if (!record) return;

   const queryRows = rows.value.filter(r => r.kind === 'query');
   const position = queryRows.findIndex(r => r.key === record.uid);
   // The next query takes its place (the previous one if it was the last)
   const next = queryRows[position + 1] ?? queryRows[position - 1];

   deleteQueryFromHistory({ workspace: props.connection.uid, uid: record.uid });

   nextTick(() => {
      if (next) selectKey(next.key);
      else selectedIndex.value = -1;
   });
};

const closeModal = () => emit('close');

const pageSize = () => Math.max(1, Math.floor(listHeight.value / rowHeight) - 1);

/**
 * Captured on window, so the tab behind (e.g. Ctrl+C of its results table) doesn't get the keys;
 * Tab goes on to the focus trap
 */
const onKey = (e: KeyboardEvent) => {
   if (e.key === 'Tab') return;
   e.stopPropagation();

   if (e.key === 'Escape') {
      closeModal();
      return;
   }

   if (!history.value.length) return;

   // Enter on a button of the dialog presses that button
   const onControl = !!(e.target as HTMLElement).closest?.('button, a, [role="button"]');
   const isCmdOrCtrl = e.ctrlKey || e.metaKey;
   let handled = true;

   if (e.key === 'ArrowDown') select(moveSelection(rows.value, selectedIndex.value, 1));
   else if (e.key === 'ArrowUp') select(moveSelection(rows.value, selectedIndex.value, -1));
   else if (e.key === 'PageDown') select(moveSelection(rows.value, selectedIndex.value, pageSize()));
   else if (e.key === 'PageUp') select(moveSelection(rows.value, selectedIndex.value, -pageSize()));
   else if (e.key === 'Home' && isCmdOrCtrl) select(moveSelection(rows.value, selectedIndex.value, -rows.value.length));
   else if (e.key === 'End' && isCmdOrCtrl) select(moveSelection(rows.value, selectedIndex.value, rows.value.length));
   else if (e.key === 'Enter' && !onControl) insertQuery();
   else if (e.key === 'Delete' && e.shiftKey) deleteSelected();
   else handled = false;

   if (handled) e.preventDefault();
};

window.addEventListener('keydown', onKey, { capture: true });

const updateListHeight = () => {
   if (!listWrapper.value) return;
   listHeight.value = listWrapper.value.clientHeight;
   virtualScroll.value?.updateWindow();
};

watch(listWrapper, (el, oldEl) => {
   if (oldEl) resizeObserver?.unobserve(oldEl);
   if (el) {
      resizeObserver?.observe(el);
      updateListHeight();
   }
});

watch(rows, () => nextTick(() => virtualScroll.value?.updateWindow()));

onMounted(() => {
   resizeObserver = new ResizeObserver(updateListHeight);
   if (listWrapper.value) resizeObserver.observe(listWrapper.value);
   select(moveSelection(rows.value, -1, 0));
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey, { capture: true });
   resizeObserver?.disconnect();
   clearTimeout(searchTimeout);
});
</script>

<style lang="scss" scoped>
.history-modal {
  max-width: 960px;
  height: 75vh;
}

.history-body {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.history-panes {
  display: flex;
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.history-list {
  width: 45%;
  flex-shrink: 0;
  overflow: auto;
  overflow-anchor: none;
  border-right: 1px solid var(--border);
}

.history-day,
.history-row {
  height: 26px;
  line-height: 26px;
  padding: 0 0.6rem;
}

.history-day {
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.history-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;

  &:hover {
    background: var(--bg-hover);
  }

  &.selected {
    background: var(--bg-hover-strong);
    box-shadow: inset 3px 0 0 var(--primary-color);
  }

  .history-sql {
    flex: 1;
    min-width: 0;
  }

  .history-time {
    flex-shrink: 0;
    font-size: 0.6rem;
    color: var(--text-muted);
  }
}

.history-no-match {
  padding: 1rem;
  text-align: center;
  color: var(--text-muted);
}

.history-preview {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  padding: 0.6rem;
  gap: 0.5rem;
}

.history-preview-meta {
  font-size: 0.65rem;
  color: var(--text-muted);
}

// The selected query as in the code editor: its colors, a gutter with the line numbers
.history-preview-sql {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0.3rem 0;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: linear-gradient(
    to right,
    var(--syntax-gutter-background, var(--bg-panel)) 2.6rem,
    var(--syntax-background, var(--bg-surface)) 2.6rem
  );
  line-height: 1.6;
}

.history-preview-line {
  display: flex;
}

.history-line-number {
  flex-shrink: 0;
  width: 2.6rem;
  padding-right: 0.6rem;
  text-align: right;
  color: var(--syntax-gutter-foreground, var(--text-muted));
  user-select: none;
}

// The query can be selected and copied (the app disables text selection globally); line numbers can't
.history-line-code {
  flex: 1;
  min-width: 0;
  min-height: 1.6em;
  user-select: text;
  padding: 0 0.6rem;
  white-space: pre-wrap;
  word-break: break-word;
}

.history-sql {
  font-family: monospace;
  font-size: 0.7rem;
  color: var(--syntax-foreground, var(--text));
}

.history-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;

  .btn {
    display: inline-flex;
    align-items: center;
  }

  .history-delete {
    margin-left: auto;
  }
}

.history-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
  padding: 0.3rem 0.6rem;
  font-size: 0.6rem;
  line-height: 1;
  color: var(--text-muted);

  .history-hint {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  // Key caps from parseKeys: centered on the text, not on its baseline
  :deep(span[dir="ltr"]) {
    display: inline-flex;
    align-items: center;
    gap: 0.1rem;
  }

  :deep(code) {
    display: inline-block;
    line-height: 1.3;
    vertical-align: middle;
  }
}

// Narrow windows: the preview goes under the list
@container (max-width: 640px) {
  .history-panes {
    flex-direction: column;
  }

  .history-list {
    width: 100%;
    height: 45%;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
}
</style>
