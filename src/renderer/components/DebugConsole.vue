<template>
   <div
      ref="wrapper"
      class="console-wrapper"
   >
      <div ref="resizer" class="console-resizer" />
      <div
         id="console"
         ref="queryConsole"
         class="console column col-12"
         :class="{'is-collapsed': isResizing && !localHeight}"
         :style="{height: localHeight || isResizing ? localHeight+'px' : ''}"
      >
         <div class="console-header">
            <ul v-tablist="t('application.console')" class="tab tab-block">
               <li class="tab-item" :class="{'active': selectedTab === 'query'}">
                  <a class="tab-link" @click="selectedTab = 'query'">{{ t('application.executedQueries') }}</a>
               </li>
               <li class="tab-item" :class="{'active': selectedTab === 'debug'}">
                  <a class="tab-link" @click="selectedTab = 'debug'">{{ t('application.debugConsole') }}</a>
               </li>
            </ul>
            <div class="console-toolbar">
               <input
                  v-model="filter"
                  class="form-input input-sm console-filter"
                  type="search"
                  :placeholder="t('general.filter')"
                  :aria-label="t('general.filter')"
               >
               <button
                  type="button"
                  class="console-action"
                  :class="{'active': follow[selectedTab]}"
                  :title="t('application.followNewLogs')"
                  :aria-label="t('application.followNewLogs')"
                  :aria-pressed="follow[selectedTab]"
                  @click="toggleFollow"
               >
                  <BaseIcon icon-name="arrow-down" :size="18" />
               </button>
               <button
                  type="button"
                  class="console-action"
                  :disabled="!visibleLogs.length"
                  :title="t('application.copyAllLogs')"
                  :aria-label="t('application.copyAllLogs')"
                  @click="copyAll"
               >
                  <BaseIcon icon-name="copy" :size="18" />
               </button>
               <button
                  type="button"
                  class="console-action"
                  :disabled="!currentLogs.length"
                  :title="t('general.clear')"
                  :aria-label="t('general.clear')"
                  @click="clearLogs(selectedTab, props.uid)"
               >
                  <BaseIcon icon-name="eraser" :size="18" />
               </button>
               <template v-if="isDevelopment">
                  <span class="console-toolbar-divider" />
                  <button
                     type="button"
                     class="console-action"
                     :title="t('application.openDevTools')"
                     :aria-label="t('application.openDevTools')"
                     @click="openDevTools()"
                  >
                     <BaseIcon icon-name="bug+play" :size="18" />
                  </button>
                  <button
                     type="button"
                     class="console-action"
                     :title="t('application.reload')"
                     :aria-label="t('application.reload')"
                     @click="reload()"
                  >
                     <BaseIcon icon-name="refresh" :size="18" />
                  </button>
               </template>
               <button
                  class="btn btn-clear ml-2 mr-1"
                  :aria-label="t('general.close')"
                  @click="resizeConsole(0)"
               />
            </div>
         </div>
         <div
            v-show="selectedTab === 'query'"
            ref="queryConsoleBody"
            class="console-body"
            role="log"
            aria-live="off"
            :aria-label="t('application.executedQueries')"
            tabindex="0"
            @scroll="onScroll('query')"
            @keydown="onKeydown"
         >
            <div
               v-for="(wLog, i) in filteredQueryLogs"
               :key="i"
               class="console-log console-log-query"
               tabindex="-1"
               @contextmenu.prevent="contextMenu($event, wLog)"
            >
               <span class="console-log-datetime">{{ formatTime(wLog.date) }}</span>
               <span class="console-log-sql" v-html="sqlHtml(wLog)" />
            </div>
         </div>
         <div
            v-show="selectedTab === 'debug'"
            ref="logConsoleBody"
            class="console-body"
            role="log"
            aria-live="off"
            :aria-label="t('application.debugConsole')"
            tabindex="0"
            @scroll="onScroll('debug')"
            @keydown="onKeydown"
         >
            <div
               v-for="(log, i) in filteredDebugLogs"
               :key="i"
               class="console-log console-log-debug"
               :class="`console-log-level-${log.level}`"
               tabindex="-1"
               @contextmenu.prevent="contextMenu($event, log)"
            >
               <span class="console-log-datetime">{{ formatTime(log.date) }}</span>
               <span class="console-log-process">{{ log.process.toUpperCase() }}</span>
               <span class="console-log-level">{{ log.level.toUpperCase() }}</span>
               <span class="console-log-message">{{ log.message }}</span>
            </div>
         </div>
      </div>
   </div>
   <BaseContextMenu
      v-if="isContext"
      :context-event="contextEvent"
      @close-context="isContext = false"
   >
      <div class="context-element" @click="copyLog">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="copy"
               :size="18"
            /> {{ t('general.copy') }}</span>
      </div>
      <div
         v-if="isQueryContext"
         class="context-element"
         @click="openLog"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="open-external"
               :size="18"
            /> {{ t('application.openInQueryTab') }}</span>
      </div>
   </BaseContextMenu>
</template>
<script setup lang="ts">
import { getCurrentWindow } from '@electron/remote';
import { formatDateTime } from 'common/libs/dates';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onMounted, reactive, Ref, ref, toRaw, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { useOpenQuery } from '@/composables/useOpenQuery';
import { copyText } from '@/libs/copyText';
import { highlightSql } from '@/libs/editor/sql/highlightSql';
import { CONSOLE_CLOSE_HEIGHT, DebugLog, LogType, QueryLog, useConsoleStore } from '@/stores/console';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const consoleStore = useConsoleStore();

const { resizeConsole, previewConsoleHeight, getLogsByWorkspace, clearLogs } = consoleStore;
const { getWorkspace } = useWorkspacesStore();
const { openQuery } = useOpenQuery();
const {
   isConsoleOpen,
   consoleHeight,
   selectedTab,
   debugLogs
} = storeToRefs(consoleStore);

const props = defineProps({
   uid: {
      type: String,
      default: null,
      required: false
   }
});

/** Distance from the bottom (px) within which the log is considered scrolled to the end */
const FOLLOW_THRESHOLD = 8;

const wrapper: Ref<HTMLInputElement> = ref(null);
const queryConsole: Ref<HTMLInputElement> = ref(null);
const queryConsoleBody: Ref<HTMLDivElement> = ref(null);
const logConsoleBody: Ref<HTMLDivElement> = ref(null);
const resizer: Ref<HTMLInputElement> = ref(null);
const localHeight = ref(consoleHeight.value);
const isResizing = ref(false);
const isContext = ref(false);
const contextContent: Ref<string> = ref(null);
/** The entry of the menu is a query, not a debug message */
const isQueryContext = ref(false);
const contextEvent: Ref<MouseEvent> = ref(null);
const filter = ref('');
/** Per tab: keep the log scrolled to the latest entry (off while the user reads older entries) */
const follow = reactive<Record<LogType, boolean>>({ query: true, debug: true });
const w = ref(getCurrentWindow());
const isDevelopment = ref(process.env.NODE_ENV === 'development');

/** Highlighted SQL, computed once per log record */
const sqlHtmlCache = new WeakMap<QueryLog, string>();

const resize = (e: MouseEvent) => {
   const el = queryConsole.value;
   let elementHeight = el.getBoundingClientRect().bottom - e.pageY;
   if (elementHeight > 400) elementHeight = 400;
   // Below the closing height the console looks closed already (it closes on release, or comes back
   // if dragged up again); the tabs share the height with it and follow it while it is dragged
   localHeight.value = elementHeight < CONSOLE_CLOSE_HEIGHT ? 0 : elementHeight;
   previewConsoleHeight(localHeight.value);
};

const workspaceQueryLogs = computed(() => {
   return getLogsByWorkspace(props.uid);
});

const filterTerm = computed(() => filter.value.trim().toLowerCase());

const filteredQueryLogs = computed(() => {
   if (!filterTerm.value) return workspaceQueryLogs.value;
   return workspaceQueryLogs.value.filter(log => log.sql.toLowerCase().includes(filterTerm.value));
});

const filteredDebugLogs = computed(() => {
   if (!filterTerm.value) return debugLogs.value;
   return debugLogs.value.filter(log =>
      `${log.process} ${log.level} ${log.message}`.toLowerCase().includes(filterTerm.value)
   );
});

const currentLogs = computed(() => selectedTab.value === 'query' ? workspaceQueryLogs.value : debugLogs.value);
const visibleLogs = computed(() => selectedTab.value === 'query' ? filteredQueryLogs.value : filteredDebugLogs.value);

/** SQL dialect of the connection, to tokenize the queries as its code editor does */
const sqlDialect = computed(() => props.uid ? getWorkspace(props.uid)?.customizations?.sqlDialect : undefined);

const formatTime = (date: Date) => formatDateTime(date, 'HH:mm:ss.SSS');

const sqlHtml = (log: QueryLog) => {
   const raw = toRaw(log);
   let html = sqlHtmlCache.get(raw);
   if (html === undefined) {
      html = highlightSql(log.sql, sqlDialect.value);
      sqlHtmlCache.set(raw, html);
   }
   return html;
};

const logLine = (log: QueryLog | DebugLog) => {
   if ('sql' in log)
      return `${formatTime(log.date)}  ${log.sql}`;
   return `${formatTime(log.date)}  ${log.process.toUpperCase()}  ${log.level.toUpperCase()}  ${log.message}`;
};

const bodyOf = (tab: LogType) => tab === 'query' ? queryConsoleBody.value : logConsoleBody.value;

const scrollToEnd = (tab: LogType) => {
   const body = bodyOf(tab);
   if (body) body.scrollTop = body.scrollHeight;
};

const scrollAllToEnd = () => {
   if (follow.query) scrollToEnd('query');
   if (follow.debug) scrollToEnd('debug');
};

const onScroll = (tab: LogType) => {
   const body = bodyOf(tab);
   if (!body || !body.clientHeight) return; // hidden tab
   follow[tab] = body.scrollHeight - body.scrollTop - body.clientHeight <= FOLLOW_THRESHOLD;
};

const toggleFollow = () => {
   const tab = selectedTab.value;
   follow[tab] = !follow[tab];
   if (follow[tab]) scrollToEnd(tab);
};

const stopResize = () => {
   isResizing.value = false;
   if (localHeight.value < 0) localHeight.value = 0;
   resizeConsole(localHeight.value);
   window.removeEventListener('mousemove', resize);
   window.removeEventListener('mouseup', stopResize);
};

const contextMenu = (event: MouseEvent, log: QueryLog | DebugLog) => {
   contextEvent.value = event;
   isQueryContext.value = 'sql' in log;
   contextContent.value = 'sql' in log ? log.sql : log.message;
   isContext.value = true;
};

const copyLog = () => {
   copyText(contextContent.value);
   isContext.value = false;
};

const openLog = () => {
   openQuery({ uid: props.uid, sql: contextContent.value, schema: getWorkspace(props.uid)?.breadcrumbs.schema });
   isContext.value = false;
};

const copyAll = () => {
   copyText((visibleLogs.value as (QueryLog | DebugLog)[]).map(logLine).join('\n'));
};

/**
 * Keyboard navigation of the log entries: the log body is the only tab stop,
 * arrows/Home/End move between the entries, Ctrl/Cmd+C copies the focused entry
 * (the context menu key opens its menu)
 */
const onKeydown = (e: KeyboardEvent) => {
   const body = e.currentTarget as HTMLElement;
   const rows = Array.from(body.querySelectorAll<HTMLElement>('.console-log'));
   if (!rows.length) return;
   const current = rows.indexOf(document.activeElement as HTMLElement);

   if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && current !== -1) {
      if (window.getSelection()?.toString()) return; // copy the selected text
      e.preventDefault();
      const log = (selectedTab.value === 'query' ? filteredQueryLogs.value : filteredDebugLogs.value)[current];
      if (log) copyText('sql' in log ? log.sql : log.message);
      return;
   }

   let next: number;
   switch (e.key) {
      case 'ArrowDown':
         next = current === -1 ? 0 : Math.min(current + 1, rows.length - 1);
         break;
      case 'ArrowUp':
         next = current === -1 ? rows.length - 1 : Math.max(current - 1, 0);
         break;
      case 'Home':
         next = 0;
         break;
      case 'End':
         next = rows.length - 1;
         break;
      default:
         return;
   }

   e.preventDefault();
   rows[next].focus();
};

const openDevTools = () => {
   w.value.webContents.openDevTools();
};

const reload = () => {
   w.value.reload();
};

watch(() => workspaceQueryLogs.value.length, async () => {
   if (follow.query) {
      await nextTick();
      scrollToEnd('query');
   }
});

watch(() => debugLogs.value.length, async () => {
   if (follow.debug) {
      await nextTick();
      scrollToEnd('debug');
   }
});

watch([isConsoleOpen, selectedTab, filter], async () => {
   await nextTick();
   scrollAllToEnd();
});

watch(consoleHeight, async (val) => {
   await nextTick();
   localHeight.value = val;
});

onMounted(() => {
   scrollToEnd('query');
   scrollToEnd('debug');

   resizer.value.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault();

      isResizing.value = true;
      window.addEventListener('mousemove', resize);
      window.addEventListener('mouseup', stopResize);
   });
});
</script>
<style lang="scss" scoped>
// Over the new connection panel; in a workspace it is below the tabs (see Workspace.vue)
.console-wrapper {
  width: -webkit-fill-available;
  z-index: 9;
  margin-top: auto;
  position: absolute;
  bottom: 0;

  .console-resizer {
    height: 4px;
    top: -1px;
    width: 100%;
    cursor: ns-resize;
    position: absolute;
    z-index: 99;
    transition: background 0.2s;

    &:hover {
      background: var(--primary-color-dark);
    }
  }

  .console {
    display: flex;
    flex-direction: column;
    padding: 0;

    // Dragged below the closing height: it closes on release
    &.is-collapsed {
      overflow: hidden;
    }

    .console-header {
      display: flex;
      flex: 0 0 auto;
      justify-content: space-between;
      align-items: center;
      padding: 0 4px;

      .tab-block {
         margin-top: 0;
         margin-bottom: 0;
      }

      .tab-block,
      .tab-item {
         background-color: transparent;
      }

      .tab-link {
         padding: 0.2rem 0.6rem;
         cursor: pointer;
         white-space: nowrap;
      }
    }

    .console-toolbar {
      display: flex;
      align-items: center;
      gap: 2px;

      .console-filter {
        width: 180px;
        height: 1.2rem;
        margin-right: 0.3rem;
      }

      .console-toolbar-divider {
        width: var(--border-width);
        height: 1rem;
        margin: 0 0.3rem;
        background: var(--separator);
      }

      .console-action {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 2px;
        border: 0;
        border-radius: $border-radius;
        background: transparent;
        color: inherit;
        opacity: 0.6;
        cursor: pointer;

        &:hover:not(:disabled) {
          opacity: 1;
        }

        &.active {
          opacity: 1;
          color: var(--primary-color);
        }

        &:disabled {
          opacity: 0.3;
          cursor: default;
        }
      }
    }

    .console-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow: auto;
      padding: 2px 0 4px;
      font-family: var(--editor-font-family);
      font-size: 0.7rem;
      line-height: 1.5;

      .console-log {
        display: grid;
        column-gap: 2ch;
        padding: 1px 8px;
        user-select: text;

        > * {
          min-width: 0;
        }

        &-query {
          grid-template-columns: 12ch minmax(0, 1fr);
        }

        &-debug {
          grid-template-columns: 12ch 8ch 5ch minmax(0, 1fr);
        }

        &-datetime,
        &-process {
          opacity: 0.5;
          white-space: nowrap;
        }

        &-level {
          font-weight: 600;
          opacity: 0.7;
        }

        &-sql,
        &-message {
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        // Text of the tokens the theme doesn't style, as in the code editor
        &-sql {
          color: var(--syntax-foreground, inherit);
        }

        &.console-log-level-warn .console-log-level {
          color: var(--warning);
          opacity: 1;
        }

        &.console-log-level-error .console-log-level {
          color: var(--error);
          opacity: 1;
        }
      }
    }
  }
}
</style>
