<template>
   <div
      id="titlebar"
      :class="{ 'has-controls-right': isWindows, 'has-controls-left': isMacOS }"
      @dblclick="toggleFullScreen"
   >
      <div class="titlebar-resizer" />
      <div class="titlebar-elements">
         <img
            v-if="!isMacOS"
            class="titlebar-logo"
            :src="appIcon"
         >
      </div>
      <div class="titlebar-elements titlebar-title">
         <!-- Like VS Code: a click opens the search, the window is dragged from the rest of the titlebar -->
         <button
            class="titlebar-search"
            :aria-label="t('application.openCommandPalette')"
            :aria-keyshortcuts="paletteKeys"
            @click="applicationStore.showCommandPalette()"
            @dblclick.stop
         >
            <BaseIcon
               icon-name="search"
               class="titlebar-search-icon"
               :size="14"
            />
            <span class="titlebar-search-text">{{ windowTitle || t('commandPalette.placeholder') }}</span>
         </button>
      </div>
      <div class="titlebar-elements">
         <div
            v-if="isDevelopment"
            v-button="t('application.openDevTools')"
            class="titlebar-element"
            @click="openDevTools"
         >
            <BaseIcon icon-name="bug+play" :size="18" />
         </div>
         <div
            v-if="isDevelopment"
            v-button="t('application.reload')"
            class="titlebar-element"
            @click="reload"
         >
            <BaseIcon icon-name="refresh" :size="18" />
         </div>
         <div
            v-if="aiAvailable"
            v-button="t('ai.togglePanel')"
            class="titlebar-element"
            :class="{ 'titlebar-element-active': aiPanelOpen }"
            :aria-pressed="aiPanelOpen"
            @click="settingsStore.changeAiPanelOpen(!aiPanelOpen)"
         >
            <BaseIcon icon-name="chat+spark" :size="18" />
         </div>
         <div v-if="isLinux" class="d-flex">
            <div
               v-button="t('application.minimize')"
               class="titlebar-element"
               @click="minimize"
            >
               <BaseIcon icon-name="window-minimize" :size="18" />
            </div>
            <div
               v-button="isMaximized ? t('general.restore') : t('application.maximize')"
               class="titlebar-element"
               @click="toggleFullScreen"
            >
               <BaseIcon :icon-name="isMaximized ? 'window-restore' : 'window-maximize'" :size="18" />
            </div>
            <div
               v-button="t('general.close')"
               class="titlebar-element"
               @click="closeApp"
            >
               <BaseIcon icon-name="x" :size="18" />
            </div>
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { getCurrentWindow } from '@electron/remote';
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { routineName } from '@/libs/tabLabel';
import { useApplicationStore } from '@/stores/application';
import { useConnectionsStore } from '@/stores/connections';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const { getConnectionName } = useConnectionsStore();
const workspacesStore = useWorkspacesStore();

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const { getWorkspace } = workspacesStore;

const applicationStore = useApplicationStore();
const settingsStore = useSettingsStore();
const { aiEnabled, aiPanelOpen, shortcuts } = storeToRefs(settingsStore);

/** Keys of the search for screen readers (aria-keyshortcuts syntax) */
const paletteKeys = computed(() => shortcuts.value
   .filter(shortcut => shortcut.event === 'open-command-palette' && shortcut.os.includes(process.platform))
   .flatMap(shortcut => shortcut.keys.map(key => String(key).replace('CommandOrControl', process.platform === 'darwin' ? 'Meta' : 'Control')))
   .join(' ') || undefined);
/** The chat lives in a connected workspace: no button where it can't open */
const aiAvailable = computed(() => aiEnabled.value && getWorkspace(selectedWorkspace.value)?.connectionStatus === 'connected');

const appIcon = require('@/images/logo.svg');
// Never keep the window in a variable: main can release the remote objects of a page still open
const isMaximized = ref(getCurrentWindow().isMaximized());
const isDevelopment = ref(process.env.NODE_ENV === 'development');
const isMacOS = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
const isLinux = process.platform === 'linux';

const windowTitle = computed(() => {
   if (!selectedWorkspace.value) return '';
   if (selectedWorkspace.value === 'NEW') return t('connection.createNewConnection');

   const connectionName = getConnectionName(selectedWorkspace.value);
   const workspace = getWorkspace(selectedWorkspace.value);
   const { overload, ...elements } = workspace?.breadcrumbs ?? {};
   const breadcrumbs = Object.entries(elements)
      .filter(([, name]) => name)
      .map(([type, name]) => type === 'schema' ? name : routineName(name, overload ?? undefined));

   return [connectionName, ...breadcrumbs].join(' • ');
});

const openDevTools = () => {
   getCurrentWindow().webContents.openDevTools();
};

const reload = () => {
   getCurrentWindow().reload();
};

const minimize = () => {
   getCurrentWindow().minimize();
};

const toggleFullScreen = () => {
   if (isMaximized.value)
      getCurrentWindow().unmaximize();
   else
      getCurrentWindow().maximize();
};

const closeApp = () => {
   ipcRenderer.send('close-app');
};

const onResize = () => {
   isMaximized.value = getCurrentWindow().isMaximized();
};

watch(windowTitle, (val) => {
   ipcRenderer.send('change-window-title', val);
});

window.addEventListener('resize', onResize);

onUnmounted(() => {
   window.removeEventListener('resize', onResize);
});
</script>

<style lang="scss">
  #titlebar {
    display: flex;
    position: relative;
    justify-content: space-between;
    align-items: center;
    height: $titlebar-height;
    -webkit-app-region: drag;
    user-select: none;
    z-index: 9999;

    // Space of the window buttons drawn by the system: they stay on their side in RTL too
    &.has-controls-right {
      /*! rtl:ignore */
      padding-right: 140px;
    }

    &.has-controls-left {
      /*! rtl:ignore */
      padding-left: 76px;
    }

    .titlebar-resizer {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 4px;
      z-index: 999;
      -webkit-app-region: no-drag;
    }

    .titlebar-elements {
      display: flex;
      align-items: center;

      &.titlebar-title {
        position: absolute;
        left: 0;
        right: 0;
        display: flex;
        justify-content: center;
        pointer-events: none;
      }

      .titlebar-search {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.3rem;
        max-width: 40%;
        min-width: 12rem;
        height: calc(#{$titlebar-height} - 0.3rem);
        padding: 0 0.6rem;
        border: 1px solid var(--border);
        border-radius: var(--radius-md, 4px);
        background: var(--bg-hover);
        color: inherit;
        font-size: 0.7rem;
        cursor: pointer;
        pointer-events: auto;
        -webkit-app-region: no-drag;

        &:hover {
          background: var(--bg-hover-strong);
        }
      }

      .titlebar-search-icon {
        flex-shrink: 0;
        opacity: 0.7;
      }

      .titlebar-search-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        // Centered on the capital letters, like the icon: the line box would add the descender space below.
        // The padding keeps the descenders (g, y) inside the overflow clip without moving the center
        text-box: trim-both cap alphabetic;
        padding: 0.25em 0;
      }

      .titlebar-logo {
        height: $titlebar-height;
        padding: 0.3rem 0.4rem;
      }

      .titlebar-element {
        display: flex;
        align-items: center;
        height: $titlebar-height;
        line-height: 0;
        padding: 0 0.7rem;
        opacity: 0.9;
        transition: opacity 0.2s;
        -webkit-app-region: no-drag;

        &:hover {
          opacity: 1;
        }
      }
    }
  }
</style>
