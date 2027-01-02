<template>
   <div
      ref="trapRef"
      class="command-palette"
      :aria-label="t('application.openCommandPalette')"
      :style="position"
   >
      <div class="command-palette-search">
         <BaseIcon
            icon-name="search"
            class="command-palette-search-icon"
            :size="16"
         />
         <input
            ref="input"
            v-model="query"
            type="text"
            class="command-palette-input"
            role="combobox"
            autocomplete="off"
            spellcheck="false"
            aria-autocomplete="list"
            :aria-expanded="true"
            :aria-controls="listId"
            :aria-activedescendant="activeOption ? optionId(activeIndex) : undefined"
            :aria-label="t('application.openCommandPalette')"
            :placeholder="t('commandPalette.placeholder')"
            @keydown="onKeydown"
         >
      </div>
      <div
         ref="listWrapper"
         class="command-palette-list"
         :style="{ maxHeight: `${LIST_HEIGHT}px` }"
      >
         <div
            :id="listId"
            role="listbox"
            :aria-label="t('application.openCommandPalette')"
         >
            <BaseVirtualScroll
               v-if="isVirtual"
               ref="virtualScroll"
               :items="rows"
               :item-height="ROW_HEIGHT"
               :visible-height="LIST_HEIGHT"
               :scroll-element="listWrapper"
            >
               <template #default="{ items: visibleRows }">
                  <TheCommandPaletteRow
                     v-for="row in (visibleRows as PaletteRow[])"
                     :key="row.key"
                     :row="row"
                     :active-index="activeIndex"
                     :option-count="options.length"
                     @hover="activeIndex = $event"
                     @run="runOption"
                  />
               </template>
            </BaseVirtualScroll>
            <template v-else>
               <TheCommandPaletteRow
                  v-for="row in rows"
                  :key="row.key"
                  :row="row"
                  :active-index="activeIndex"
                  :option-count="options.length"
                  @hover="activeIndex = $event"
                  @run="runOption"
               />
            </template>
         </div>
         <div v-if="!options.length" class="command-palette-empty">
            {{ t('commandPalette.noResults') }}
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onMounted, onUnmounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseVirtualScroll from '@/components/BaseVirtualScroll.vue';
import TheCommandPaletteRow from '@/components/TheCommandPaletteRow.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import { announce } from '@/libs/a11y/announce';
import { buildItems, CREATABLE_ELEMENTS, PaletteAction, PaletteContext } from '@/libs/commandPalette/items';
import { buildResults, flattenSections, PaletteRow, VIRTUAL_SCROLL_THRESHOLD } from '@/libs/commandPalette/results';
import { recordUse } from '@/libs/commandPalette/usage';
import { loadUsage, saveUsage } from '@/libs/commandPalette/usageStore';
import { useApplicationStore } from '@/stores/application';
import { useConnectionsStore } from '@/stores/connections';
import { useScratchpadStore } from '@/stores/scratchpad';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

const ROW_HEIGHT = 28;
const LIST_HEIGHT = ROW_HEIGHT * 14;
const PAGE_SIZE = 8;
const MAX_WIDTH = 600;

const { t } = useI18n();
const { trapRef } = useFocusTrap();

/** Mouse down outside closes it (no backdrop: the titlebar keeps dragging the window) */
const onDocumentMousedown = (e: MouseEvent) => {
   if (trapRef.value && !trapRef.value.contains(e.target as Node)) close();
};

const applicationStore = useApplicationStore();
const connectionsStore = useConnectionsStore();
const settingsStore = useSettingsStore();
const workspacesStore = useWorkspacesStore();
const { connectionNotes } = storeToRefs(useScratchpadStore());
const { commandPalette } = storeToRefs(applicationStore);

const listId = 'command-palette-list';
const query = ref(commandPalette.value.initialQuery);
const activeIndex = ref(0);
const usage = ref(loadUsage());
const input: Ref<HTMLInputElement> = ref(null);
const listWrapper: Ref<HTMLDivElement> = ref(null);
const virtualScroll: Ref<InstanceType<typeof BaseVirtualScroll>> = ref(null);
const position = ref<Record<string, string>>({});

const optionId = (index: number) => `command-palette-option-${index}`;

const context = computed((): PaletteContext => {
   const selectedUid = workspacesStore.getSelected;
   const workspace = selectedUid && selectedUid !== 'NEW' ? workspacesStore.getWorkspace(selectedUid) : null;

   return {
      t: (key, params) => params ? t(key, params) : t(key),
      shortcuts: settingsStore.shortcuts,
      platform: process.platform,
      connections: connectionsStore.connections.map(connection => ({
         uid: connection.uid,
         name: connectionsStore.getConnectionName(connection.uid),
         folder: connectionsStore.getConnectionFolder(connection.uid)?.name
      })),
      selected: workspace
         ? {
            uid: workspace.uid,
            connected: workspace.connectionStatus === 'connected',
            selectedTabType: workspace.tabs.find(tab => tab.uid === workspace.selectedTab)?.type ?? null,
            hasClosedTabs: workspacesStore.getClosedTabs(workspace.uid).length > 0,
            tabs: workspace.tabs.map(tab => ({
               uid: tab.uid,
               type: tab.type,
               index: tab.index,
               elementName: tab.elementName,
               overload: tab.overload,
               schema: tab.schema,
               content: tab.content,
               aiTitle: tab.ai?.title,
               filePath: tab.filePath
            })),
            structure: workspace.structure
               .filter(schema => workspace.loadedSchemas.has(schema.name))
               .map(schema => ({ name: schema.name, tables: schema.tables.map(table => ({ name: table.name, type: table.type })) })),
            tools: {
               usersManagement: !!workspace.customizations?.usersManagement,
               processesList: !!workspace.customizations?.processesList,
               variables: !!workspace.customizations?.variables,
               attachedDatabases: !!workspace.customizations?.attachDatabases,
               extensions: !!workspace.customizations?.extensions
            },
            readonly: !!connectionsStore.getConnectionByUid(workspace.uid)?.readonly,
            explain: !!workspace.customizations?.explain,
            schema: workspace.breadcrumbs?.schema || null,
            isAttachedSchema: !!workspacesStore.getAttachedDatabase(workspace.uid, workspace.breadcrumbs?.schema),
            isReadOnlySchema: workspacesStore.isReadOnlySchema(workspace.uid, workspace.breadcrumbs?.schema),
            explorer: {
               schemas: !!workspace.customizations?.schemas,
               databaseAdd: !!workspace.customizations?.databaseAdd,
               schemaExport: !!workspace.customizations?.schemaExport,
               schemaImport: !!workspace.customizations?.schemaImport,
               schemaCompare: !!workspace.customizations?.schemaCompare,
               dataFiles: !!workspace.customizations?.dataFiles,
               dataImport: !!workspace.customizations?.dataImport?.length
            },
            creatable: CREATABLE_ELEMENTS
               .filter(({ flag }) => !!workspace.customizations?.[flag as keyof typeof workspace.customizations])
               .map(({ element }) => element),
            functionTerm: workspace.customizations?.functionTerm
         }
         : null,
      notes: connectionNotes.value,
      updatesDisabled: applicationStore.updateStatus === 'disabled'
   };
});

const items = computed(() => buildItems(context.value));
const sections = computed(() => buildResults(items.value, query.value, usage.value, Date.now()));
const rows = computed(() => flattenSections(sections.value));
const options = computed(() => rows.value.filter((row): row is Extract<PaletteRow, { kind: 'option' }> => row.kind === 'option'));
const activeOption = computed(() => options.value[activeIndex.value]);
const isVirtual = computed(() => rows.value.length > VIRTUAL_SCROLL_THRESHOLD);

/** Row position of an option, headers included */
const rowIndexOf = (optionIndex: number) => rows.value.findIndex(row => row.kind === 'option' && row.index === optionIndex);

const scrollToActive = () => {
   const el = listWrapper.value;
   if (!el || !activeOption.value) return;

   const rowIndex = rowIndexOf(activeIndex.value);
   // The header of the first option stays visible when going back to the top
   const top = (activeIndex.value === 0 ? 0 : rowIndex) * ROW_HEIGHT;
   const bottom = (rowIndex + 1) * ROW_HEIGHT;

   if (top < el.scrollTop) el.scrollTop = top;
   else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight;

   // The virtual window follows the scroll with a delay: the active option must be rendered now
   virtualScroll.value?.updateWindow();
};

const moveActive = (delta: number, wrap: boolean) => {
   const count = options.value.length;
   if (!count) return;
   let next = activeIndex.value + delta;
   if (wrap) next = (next + count) % count;
   else next = Math.min(Math.max(next, 0), count - 1);
   activeIndex.value = next;
   nextTick(scrollToActive);
};

const close = () => {
   applicationStore.hideCommandPalette();
};

const runAction = (action: PaletteAction) => {
   switch (action.type) {
      case 'event':
         if (action.isFunction) Application.runShortcutEvent(action.event);
         else ipcRenderer.emit(action.event, {});
         break;
      case 'selectWorkspace':
         workspacesStore.selectWorkspace(action.uid);
         break;
      case 'selectTab':
         workspacesStore.selectTab({ uid: action.uid, tab: action.tab });
         break;
      case 'openData':
         workspacesStore.newTab({
            uid: action.uid,
            elementName: action.name,
            schema: action.schema,
            type: 'data',
            elementType: action.elementType
         });
         // Same breadcrumbs as a click in the explorer: the other elements are cleared
         workspacesStore.changeBreadcrumbs({
            function: null,
            routine: null,
            query: null,
            scheduler: null,
            table: null,
            trigger: null,
            triggerFunction: null,
            materializedView: null,
            userType: null,
            sequence: null,
            view: null,
            schema: action.schema,
            [action.elementType]: action.name
         });
         break;
      case 'openQuery':
         workspacesStore.newTab({
            uid: action.uid,
            type: 'query',
            content: action.content,
            autorun: false,
            schema: workspacesStore.getWorkspace(action.uid)?.breadcrumbs.schema
         });
         break;
      case 'settings':
         // The modal reads its tab when it opens: an open one is reopened on the chosen section
         if (applicationStore.isSettingModal) {
            applicationStore.hideSettingModal();
            nextTick(() => applicationStore.showSettingModal(action.tab));
         }
         else
            applicationStore.showSettingModal(action.tab);
         break;
      case 'scratchpad':
         applicationStore.showScratchpad(action.tag);
         break;
   }
};

const runOption = (index: number) => {
   const option = options.value[index];
   if (!option) return;

   const { item } = option.result;
   const updated = recordUse(usage.value, item.id, Date.now());
   saveUsage(updated);

   close();
   // After the palette is gone and the focus is back where it was: commands act on the tab that had it
   nextTick(() => nextTick(() => runAction(item.action)));
};

const onKeydown = (e: KeyboardEvent) => {
   switch (e.key) {
      case 'ArrowDown':
         moveActive(1, true);
         break;
      case 'ArrowUp':
         moveActive(-1, true);
         break;
      case 'PageDown':
         moveActive(PAGE_SIZE, false);
         break;
      case 'PageUp':
         moveActive(-PAGE_SIZE, false);
         break;
      case 'Enter':
         runOption(activeIndex.value);
         break;
      case 'Escape':
         close();
         break;
      default:
         return;
   }
   e.preventDefault();
   // Keys handled here must not reach the dialogs below (Escape would close them too)
   e.stopPropagation();
};

const placeUnderTitlebarBox = () => {
   const box = document.querySelector<HTMLElement>('#titlebar .titlebar-search');
   const width = Math.min(MAX_WIDTH, window.innerWidth - 16);
   const rect = box?.getBoundingClientRect();
   const center = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
   const left = Math.min(Math.max(8, center - width / 2), window.innerWidth - width - 8);

   position.value = {
      top: `${rect ? rect.bottom + 2 : 32}px`,
      left: `${left}px`,
      width: `${width}px`
   };
};

let announceTimer: ReturnType<typeof setTimeout> = null;

watch(query, () => {
   activeIndex.value = 0;
   if (listWrapper.value) listWrapper.value.scrollTop = 0;
   nextTick(() => virtualScroll.value?.updateWindow());

   clearTimeout(announceTimer);
   announceTimer = setTimeout(() => announce(t('commandPalette.resultsCount', options.value.length)), 300);
});

/** Rows also change without typing (schema loaded, connection status): the virtual window follows */
watch(rows, () => nextTick(() => virtualScroll.value?.updateWindow()));

/** Shortcuts reopen it with their own prefix while it is open */
watch(() => commandPalette.value.initialQuery, value => {
   query.value = value;
   input.value?.focus();
});

onMounted(() => {
   placeUnderTitlebarBox();
   window.addEventListener('resize', placeUnderTitlebarBox);
   document.addEventListener('mousedown', onDocumentMousedown, true);
   nextTick(() => {
      input.value?.focus();
      // A prefix from the shortcut is kept, the caret goes after it
      input.value?.setSelectionRange(query.value.length, query.value.length);
   });
});

onUnmounted(() => {
   window.removeEventListener('resize', placeUnderTitlebarBox);
   document.removeEventListener('mousedown', onDocumentMousedown, true);
   clearTimeout(announceTimer);
});
</script>

<style lang="scss">
.command-palette {
  position: fixed;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  background: var(--context-bg);
  color: var(--context-text);
  border: 1px solid var(--context-border);
  border-radius: var(--radius-md, 4px);
  box-shadow: 0 4px 16px var(--shadow-color);
  overflow: hidden;

  .command-palette-search {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid var(--context-border);
  }

  .command-palette-search-icon {
    opacity: 0.7;
    flex-shrink: 0;
  }

  .command-palette-input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: 0;
    color: inherit;
    font-size: 0.8rem;
    outline: none;

    &::placeholder {
      color: var(--text-placeholder);
    }
  }

  .command-palette-list {
    overflow: auto;
  }

  .command-palette-header,
  .command-palette-option {
    display: flex;
    align-items: center;
    height: 28px;
    padding: 0 0.6rem;
    white-space: nowrap;
  }

  .command-palette-header {
    font-size: 0.65rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .command-palette-option {
    gap: 0.5rem;
    font-size: 0.75rem;
    cursor: pointer;

    &.active {
      background: var(--context-hover);
    }

    // Spectre styles mark as a label with a bottom border: here only the matched letters stand out
    mark {
      background: transparent;
      color: var(--primary-color);
      font-weight: 700;
      padding: 0;
      border: 0;
      border-radius: 0;
    }
  }

  .command-palette-option-icon {
    flex-shrink: 0;
    opacity: 0.8;
  }

  .command-palette-option-label {
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 1;
  }

  .command-palette-option-detail {
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-muted);
    flex: 1;
    min-width: 0;
  }

  .command-palette-option-keys {
    margin-left: auto;
    flex-shrink: 0;
    font-size: 0.65rem;
  }

  .command-palette-empty {
    padding: 0.6rem;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
}
</style>
