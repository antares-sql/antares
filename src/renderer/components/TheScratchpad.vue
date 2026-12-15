<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="hideScratchpad"
         />
         <div ref="trapRef" class="modal-container notes-modal p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="notebook"
                        class="mr-1"
                        :size="24"
                     />
                     <span>{{ t('application.note', 2) }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="hideScratchpad"
               />
            </div>
            <div class="modal-body p-0 notes-body">
               <div class="notes-filters px-2 pt-2">
                  <BaseSelect
                     v-model="localConnection"
                     class="form-select notes-connection"
                     :aria-label="t('connection.connection')"
                     :options="connectionOptions"
                     option-track-by="code"
                     option-label="name"
                     @change="null"
                  />
                  <div v-radiogroup="t('general.filter')" class="btn-group text-uppercase">
                     <div
                        v-for="tag in [{ code: 'all', name: t('general.all') }, ...noteTags]"
                        :key="tag.code"
                        class="btn btn-sm"
                        :class="[selectedTag === tag.code ? 'btn-primary': 'btn-dark']"
                        role="radio"
                        :aria-checked="selectedTag === tag.code"
                        @click="setTag(tag.code)"
                     >
                        {{ tag.name }}
                     </div>
                  </div>
                  <button
                     class="btn btn-sm tooltip tooltip-bottom"
                     :class="[showArchived ? 'btn-primary' : 'btn-dark']"
                     :aria-pressed="showArchived"
                     :aria-label="showArchived ? t('application.hideArchivedNotes') : t('application.showArchivedNotes')"
                     :data-tooltip="showArchived ? t('application.hideArchivedNotes') : t('application.showArchivedNotes')"
                     @click="showArchived = !showArchived"
                  >
                     <BaseIcon
                        :icon-name="showArchived ? 'archive+ban' : 'archive+eye'"
                        :size="18"
                     />
                  </button>
                  <button class="btn btn-primary btn-sm notes-add" @click="isAddModal = true">
                     <BaseIcon
                        icon-name="plus"
                        class="mr-1"
                        :size="18"
                     />
                     {{ t('application.addNote') }}
                  </button>
               </div>
               <div class="form-group has-icon-right p-2 m-0">
                  <input
                     ref="searchInput"
                     v-model="searchTerm"
                     class="form-input"
                     type="text"
                     role="combobox"
                     aria-autocomplete="list"
                     aria-expanded="true"
                     :aria-controls="listId"
                     :aria-activedescendant="selectedRow ? optionId(selectedRow.key) : undefined"
                     :aria-label="t('general.search')"
                     :placeholder="t('general.search')"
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
               <div v-if="filteredNotes.length" class="notes-panes">
                  <div
                     :id="listId"
                     ref="listWrapper"
                     class="notes-list"
                     role="listbox"
                     :aria-label="t('application.note', 2)"
                  >
                     <BaseVirtualScroll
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
                                 class="notes-day"
                                 role="presentation"
                              >
                                 {{ row.label }}
                              </div>
                              <div
                                 v-else
                                 :id="optionId(row.key)"
                                 class="notes-row"
                                 :class="{ selected: selectedRow?.key === row.key, archived: row.record.isArchived }"
                                 role="option"
                                 :aria-selected="selectedRow?.key === row.key"
                                 @mousedown.prevent
                                 @click="selectedUid = row.key"
                                 @dblclick="runPrimaryAction"
                              >
                                 <BaseIcon
                                    class="notes-row-icon"
                                    :icon-name="noteIcon(row.record)"
                                    :size="16"
                                 />
                                 <span class="notes-row-title cut-text">{{ noteTitle(row.record) }}</span>
                                 <span
                                    v-if="row.record.type === 'query' && row.record.chart"
                                    class="notes-row-chart"
                                    :title="t('chart.hasChart')"
                                 >
                                    <BaseIcon icon-name="chart" :size="16" />
                                    <span class="text-assistive">{{ t('chart.hasChart') }}</span>
                                 </span>
                                 <span class="notes-row-time">{{ formatTime(row.record.date) }}</span>
                              </div>
                           </template>
                        </template>
                     </BaseVirtualScroll>
                  </div>
                  <div class="notes-preview">
                     <template v-if="selectedNote">
                        <div class="notes-preview-meta">
                           {{ getConnectionName(selectedNote.cUid) || t('general.all') }}
                           · {{ tagName(selectedNote.type) }}
                           · {{ formatDate(selectedNote.date) }}
                        </div>
                        <div v-if="queryName" class="notes-preview-title cut-text">
                           {{ queryName }}
                        </div>
                        <BaseCodePreview
                           v-if="selectedNote.type === 'query'"
                           class="notes-preview-content"
                           :code="selectedNote.note"
                           :dialect="noteDialect(selectedNote)"
                        />
                        <div
                           v-else
                           class="code-frame notes-preview-content notes-markdown"
                           v-html="renderNoteMarkdown(selectedNote.note, localSearchTerm)"
                        />
                        <div class="notes-actions">
                           <template v-if="selectedNote.type === 'query'">
                              <button
                                 class="btn btn-primary btn-sm"
                                 :disabled="!canInsertQuery"
                                 @click="selectQuery(selectedNote.note, selectedNote.chart)"
                              >
                                 <BaseIcon
                                    icon-name="open-external"
                                    class="mr-1"
                                    :size="16"
                                 />
                                 {{ t('general.insert') }}
                              </button>
                              <button class="btn btn-dark btn-sm" @click="copyText(selectedNote.note)">
                                 <BaseIcon
                                    icon-name="copy"
                                    class="mr-1"
                                    :size="16"
                                 />
                                 {{ t('general.copy') }}
                              </button>
                           </template>
                           <button
                              v-if="!selectedNote.isArchived"
                              class="btn btn-sm"
                              :class="selectedNote.type === 'query' ? 'btn-dark' : 'btn-primary'"
                              @click="startEditNote(selectedNote)"
                           >
                              <BaseIcon
                                 icon-name="pencil"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ t('general.edit') }}
                           </button>
                           <button
                              v-if="selectedNote.type === 'todo' && !selectedNote.isArchived"
                              class="btn btn-dark btn-sm"
                              @click="archiveNote(selectedNote.uid)"
                           >
                              <BaseIcon
                                 icon-name="check"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ t('general.archive') }}
                           </button>
                           <button
                              v-if="selectedNote.type === 'todo' && selectedNote.isArchived"
                              class="btn btn-dark btn-sm"
                              @click="restoreNote(selectedNote.uid)"
                           >
                              <BaseIcon
                                 icon-name="restore"
                                 class="mr-1"
                                 :size="16"
                              />
                              {{ t('general.restore') }}
                           </button>
                           <button class="btn btn-dark btn-sm notes-delete" @click="deleteNote(selectedNote.uid)">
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
               <div v-else-if="localSearchTerm" class="notes-empty">
                  {{ t('application.noMatchingNotes') }}
               </div>
               <div v-else class="empty">
                  <div class="empty-icon">
                     <BaseIcon icon-name="note+search" :size="48" />
                  </div>
                  <p class="empty-title h5">
                     {{ t('application.thereAreNoNotesYet') }}
                  </p>
               </div>
               <div class="notes-hints" aria-hidden="true">
                  <span class="notes-hint" v-html="parseKeys(['↑↓'])" />
                  <span class="notes-hint"><span v-html="parseKeys(['Enter'])" />{{ t('general.insert') }} / {{ t('general.edit') }}</span>
                  <span class="notes-hint"><span v-html="parseKeys(['Shift+Delete'])" />{{ t('general.delete') }}</span>
               </div>
            </div>
         </div>
      </div>
   </Teleport>
   <ModalNoteNew v-if="isAddModal" @hide="isAddModal = false" />
   <ModalNoteEdit
      v-if="isEditModal"
      :note="noteToEdit"
      @hide="closeEditModal"
   />
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ChartConfig } from 'common/interfaces/charts';
import { formatDateTime } from 'common/libs/dates';
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import {
   computed,
   ComputedRef,
   nextTick,
   onBeforeUnmount,
   onMounted,
   provide,
   Ref,
   ref,
   watch
} from 'vue';
import { useI18n } from 'vue-i18n';

import BaseCodePreview from '@/components/BaseCodePreview.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import ModalNoteEdit from '@/components/ModalNoteEdit.vue';
import ModalNoteNew from '@/components/ModalNoteNew.vue';
import { useFilters } from '@/composables/useFilters';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { copyText } from '@/libs/copyText';
import { buildDayRows, DayRow, moveSelection } from '@/libs/dayRows';
import { noteTitle, queryTargetTab, renderNoteMarkdown } from '@/libs/notes';
import { useApplicationStore } from '@/stores/application';
import { useConnectionsStore } from '@/stores/connections';
import { ConnectionNote, TagCode, useScratchpadStore } from '@/stores/scratchpad';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t, locale } = useI18n();
const { formatDate, parseKeys: formatKeys } = useFilters();
// No autofocus for mouse users: this dialog had none before getting the focus trap (keyboard users get the search)
const { trapRef } = useFocusTrap({ disableAutofocus: true });

const applicationStore = useApplicationStore();
const scratchpadStore = useScratchpadStore();
const workspacesStore = useWorkspacesStore();

const { connectionNotes, selectedTag } = storeToRefs(scratchpadStore);
const { changeNotes } = scratchpadStore;
const { hideScratchpad } = applicationStore;
const { getConnectionName, getConnectionByUid } = useConnectionsStore();
const { connections } = storeToRefs(useConnectionsStore());
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);
const { getWorkspaceTab, getWorkspace, newTab, updateTabContent } = workspacesStore;

/** Height of every list row (day headers too), for the virtual scroll */
const rowHeight = 26;
const listId = uidGen('notes-list');

const localConnection = ref(null);
const listWrapper: Ref<HTMLDivElement> = ref(null);
const virtualScroll: Ref<InstanceType<typeof BaseVirtualScroll>> = ref(null);
const searchInput: Ref<HTMLInputElement> = ref(null);
const listHeight = ref(400);
const searchTerm = ref('');
const localSearchTerm = ref('');
const showArchived = ref(false);
const isAddModal = ref(false);
const isEditModal = ref(false);
const noteToEdit: Ref<ConnectionNote> = ref(null);
const selectedUid: Ref<string> = ref(null);
let searchTimeout: NodeJS.Timeout = null;
let resizeObserver: ResizeObserver = null;

const noteTags: ComputedRef<{code: TagCode; name: string}[]> = computed(() => [
   { code: 'note', name: t('application.note') },
   { code: 'todo', name: 'TODO' },
   { code: 'query', name: 'Query' }
]);
const filteredNotes = computed(() => connectionNotes.value.filter(n => (
   (n.type === selectedTag.value || selectedTag.value === 'all') &&
   (n.cUid === localConnection.value || localConnection.value === null) &&
   (!n.isArchived || showArchived.value) &&
   (n.note.toLowerCase().includes(localSearchTerm.value.toLowerCase()) ||
      (n.title || '').toLowerCase().includes(localSearchTerm.value.toLowerCase()))
)));
const connectionOptions = computed(() => {
   return [
      { code: null, name: t('general.all') },
      ...connections.value.map(c => ({ code: c.uid, name: getConnectionName(c.uid) }))
   ];
});
const rows = computed<DayRow<ConnectionNote>[]>(() => buildDayRows(filteredNotes.value, new Date(), locale.value));
const selectedIndex = computed(() => rows.value.findIndex(r => r.kind === 'record' && r.key === selectedUid.value));
const selectedRow = computed(() => {
   const row = rows.value[selectedIndex.value];
   return row?.kind === 'record' ? row : null;
});
const selectedNote = computed(() => selectedRow.value?.record ?? null);
/** Name of a saved query, if it was given one */
const queryName = computed(() => selectedNote.value?.type === 'query' && noteTitle(selectedNote.value) === selectedNote.value.title
   ? selectedNote.value.title
   : '');
/** A saved query can be inserted only into a connected workspace */
const canInsertQuery = computed(() => getWorkspace(selectedWorkspace.value)?.connectionStatus === 'connected');

provide('noteTags', noteTags);
provide('connectionOptions', connectionOptions);
provide('selectedConnection', localConnection);
provide('selectedTag', selectedTag);

const parseKeys = (keys: string[]) => formatKeys(keys as unknown as Record<number, string>[]);
const optionId = (key: string) => `${listId}-${key}`;
const formatTime = (date: Date) => formatDateTime(date, 'HH:mm');
const tagName = (type: TagCode) => noteTags.value.find(tag => tag.code === type)?.name ?? type;
/** SQL dialect of the note's connection (generic SQL for notes of all connections) */
const noteDialect = (note: ConnectionNote) => customizations[getConnectionByUid(note.cUid)?.client]?.sqlDialect;
const noteIcon = (note: ConnectionNote) => note.type === 'query'
   ? 'heart'
   : note.type === 'todo'
      ? note.isArchived ? 'checkbox-checked' : 'checkbox'
      : 'note+pencil';

/** Scrolls the list so that the selected row is visible */
const revealSelected = () => {
   const el = listWrapper.value;
   if (!el || selectedIndex.value < 0) return;

   const top = selectedIndex.value * rowHeight;
   // The day row before the first note of the list stays visible
   const wantedTop = moveSelection(rows.value, -1, 0) === selectedIndex.value ? 0 : top;

   if (wantedTop < el.scrollTop)
      el.scrollTop = wantedTop;
   else if (top + rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = top + rowHeight - el.clientHeight;
};

const selectIndex = (index: number) => {
   const row = rows.value[index];
   selectedUid.value = row?.kind === 'record' ? row.key : null;
   nextTick(revealSelected);
};

/** The note that takes the place of the selected one when it leaves the list */
const nextUid = () => {
   const records = rows.value.filter(r => r.kind === 'record');
   const position = records.findIndex(r => r.key === selectedUid.value);
   return (records[position + 1] ?? records[position - 1])?.key ?? null;
};

// The selection stays on a visible note: the first one when the selected one is filtered out
watch(rows, () => {
   if (selectedIndex.value === -1) selectIndex(moveSelection(rows.value, -1, 0));
   nextTick(() => virtualScroll.value?.updateWindow());
}, { immediate: true });

const setTag = (tag: string) => {
   selectedTag.value = tag;
};

const startEditNote = (note: ConnectionNote) => {
   isEditModal.value = true;
   noteToEdit.value = note;
};

/** Changes a note; if it leaves the list (e.g. archived while archived notes are hidden) the next one is selected */
const updateNotes = (notes: ConnectionNote[]) => {
   const next = nextUid();
   const current = selectedUid.value;
   changeNotes(notes);
   nextTick(() => {
      if (!rows.value.some(r => r.key === current)) {
         selectedUid.value = next;
         nextTick(revealSelected);
      }
   });
};

const archiveNote = (uid: string) => {
   updateNotes(connectionNotes.value.map(n => {
      if (n.uid === uid)
         n.isArchived = true;
      return n;
   }));
};

const restoreNote = (uid: string) => {
   updateNotes(connectionNotes.value.map(n => {
      if (n.uid === uid)
         n.isArchived = false;
      return n;
   }));
};

const deleteNote = (uid: string) => {
   updateNotes(connectionNotes.value.filter(n => n.uid !== uid));
};

const selectQuery = (query: string, chart?: ChartConfig) => {
   if (!canInsertQuery.value) return;
   const workspace = getWorkspace(selectedWorkspace.value);

   // No selected tab when the connection has none open
   const targetTab = queryTargetTab(getWorkspaceTab(workspace.selectedTab));

   if (targetTab) {
      updateTabContent({
         tab: targetTab,
         uid: selectedWorkspace.value,
         type: 'query',
         content: query,
         schema: workspace.breadcrumbs.schema,
         // The chart of another query would not fit this one
         chart: chart ?? null
      });
   }
   else {
      newTab({
         uid: selectedWorkspace.value,
         type: 'query',
         content: query,
         autorun: false,
         schema: workspace.breadcrumbs.schema,
         chart
      });
   }

   hideScratchpad();
};

/** Enter and double click: a query goes into the editor, other notes are edited */
const runPrimaryAction = () => {
   const note = selectedNote.value;
   if (!note) return;

   if (note.type === 'query') selectQuery(note.note, note.chart);
   else if (!note.isArchived) startEditNote(note);
};

const closeEditModal = () => {
   isEditModal.value = false;
   noteToEdit.value = null;
};

const pageSize = () => Math.max(1, Math.floor(listHeight.value / rowHeight) - 1);

const onKey = (e: KeyboardEvent) => {
   // The new/edit note dialogs opened over this one handle their own keys
   if (isAddModal.value || isEditModal.value) return;

   if (e.key === 'Escape') {
      hideScratchpad();
      return;
   }

   // List keys come from the search field (or from nowhere): the filters keep their own arrows and Enter
   const target = e.target as HTMLElement;
   if (target !== searchInput.value && target !== document.body && target !== trapRef.value) return;

   const isCmdOrCtrl = e.ctrlKey || e.metaKey;
   let handled = true;

   if (e.key === 'ArrowDown') selectIndex(moveSelection(rows.value, selectedIndex.value, 1));
   else if (e.key === 'ArrowUp') selectIndex(moveSelection(rows.value, selectedIndex.value, -1));
   else if (e.key === 'PageDown') selectIndex(moveSelection(rows.value, selectedIndex.value, pageSize()));
   else if (e.key === 'PageUp') selectIndex(moveSelection(rows.value, selectedIndex.value, -pageSize()));
   else if (e.key === 'Home' && isCmdOrCtrl) selectIndex(moveSelection(rows.value, selectedIndex.value, -rows.value.length));
   else if (e.key === 'End' && isCmdOrCtrl) selectIndex(moveSelection(rows.value, selectedIndex.value, rows.value.length));
   else if (e.key === 'Enter') runPrimaryAction();
   else if (e.key === 'Delete' && e.shiftKey && selectedNote.value) deleteNote(selectedNote.value.uid);
   else handled = false;

   if (handled) e.preventDefault();
};

watch(searchTerm, () => {
   clearTimeout(searchTimeout);

   searchTimeout = setTimeout(() => {
      localSearchTerm.value = searchTerm.value;
   }, 200);
});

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

onMounted(() => {
   resizeObserver = new ResizeObserver(updateListHeight);
   if (listWrapper.value) resizeObserver.observe(listWrapper.value);
   window.addEventListener('keydown', onKey);

   if (selectedWorkspace.value && selectedWorkspace.value !== 'NEW')
      localConnection.value = selectedWorkspace.value;

   if (isKeyboardModality()) searchInput.value?.focus();
});

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
   resizeObserver?.disconnect();
   clearTimeout(searchTimeout);
});
</script>

<style lang="scss" scoped>
.notes-modal {
  max-width: 960px;
  height: 75vh;
}

.notes-body {
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.notes-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;

  .notes-connection {
    flex: 1;
    min-width: 10rem;
  }

  .btn {
    display: inline-flex;
    align-items: center;
  }
}

.notes-panes {
  display: flex;
  flex: 1;
  min-height: 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
}

.notes-list {
  width: 45%;
  flex-shrink: 0;
  overflow: auto;
  overflow-anchor: none;
  border-right: 1px solid var(--border);
}

.notes-day,
.notes-row {
  height: 26px;
  line-height: 26px;
  padding: 0 0.6rem;
}

.notes-day {
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
}

.notes-row {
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

  &.archived .notes-row-title {
    color: var(--text-muted);
    text-decoration: line-through;
  }

  .notes-row-icon {
    flex-shrink: 0;
    color: var(--text-muted);
  }

  .notes-row-title {
    flex: 1;
    min-width: 0;
    font-size: 0.7rem;
  }

  .notes-row-chart {
    display: flex;
    flex-shrink: 0;
    opacity: 0.7;
  }

  .notes-row-time {
    flex-shrink: 0;
    font-size: 0.6rem;
    color: var(--text-muted);
  }
}

.notes-empty {
  flex: 1;
  padding: 1rem;
  text-align: center;
  color: var(--text-muted);
}

.empty {
  flex: 1;
}

.notes-preview {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  padding: 0.6rem;
  gap: 0.5rem;
}

.notes-preview-meta {
  font-size: 0.65rem;
  color: var(--text-muted);
}

.notes-preview-title {
  font-weight: 600;
}

.notes-preview-content {
  flex: 1;
  min-height: 0;
}

// Notes and TODOs: their markdown, in the frame of the code previews; selectable
.notes-markdown {
  overflow: auto;
  padding: 0.5rem 0.7rem;
  font-size: 0.75rem;
  word-break: break-word;
  user-select: text;

  :deep(h1),
  :deep(h2),
  :deep(h3),
  :deep(h4),
  :deep(h5),
  :deep(h6),
  :deep(p),
  :deep(ul),
  :deep(ol) {
    margin: 0 0 0.4rem;
  }

  :deep(li) {
    margin: 0;
  }

  // Headings stay in scale with a small panel
  :deep(h1) { font-size: 1rem; }
  :deep(h2) { font-size: 0.9rem; }
  :deep(h3),
  :deep(h4),
  :deep(h5),
  :deep(h6) { font-size: 0.8rem; }
}

.notes-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;

  .btn {
    display: inline-flex;
    align-items: center;
  }

  .notes-delete {
    margin-left: auto;
  }
}

.notes-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
  padding: 0.3rem 0.6rem;
  font-size: 0.6rem;
  line-height: 1;
  color: var(--text-muted);

  .notes-hint {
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
  .notes-panes {
    flex-direction: column;
  }

  .notes-list {
    width: 100%;
    height: 45%;
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
}
</style>
