<template>
   <div
      id="wrapper"
      ref="wrapper"
      :class="[`theme-${appearance}`, !disableBlur || 'no-blur']"
      :style="themeVariables"
   >
      <TheTitleBar />
      <TheCommandPalette v-if="commandPalette.open" />
      <div id="window-content">
         <TheSettingBar @show-connections-modal="isAllConnectionsModal = true" />
         <div id="main-content" class="container">
            <div class="columns col-gapless">
               <Workspace
                  v-for="connection in connections"
                  :key="connection.uid"
                  :connection="connection"
               />
               <WorkspaceAddConnectionPanel v-if="selectedWorkspace === 'NEW'" />
            </div>
            <TheFooter />
            <TheNotificationsBoard />
            <TheScratchpad v-if="isScratchpad" />
            <ModalSettings v-if="isSettingModal" />
         </div>
      </div>
      <ModalAllConnections
         v-if="isAllConnectionsModal"
         @close="isAllConnectionsModal = false"
      />

      <!-- Dialogs of the background tasks: minimized ones stay mounted, hidden -->
      <template v-for="dialog in taskDialogs" :key="dialog.key">
         <ModalExportSchema
            v-if="dialog.type === 'export'"
            :dialog-key="dialog.key"
            :uid="dialog.uid"
            :schema="dialog.schema"
            :table="dialog.table"
         />
         <ModalImportSchema
            v-else
            :dialog-key="dialog.key"
            :uid="dialog.uid"
            :schema="dialog.schema"
            :file="dialog.file"
         />
      </template>
      <ModalTasks v-if="isTasksModal" @close="hideTasksModal" />
      <ModalTasksStopConfirm v-if="stopConfirm" />
      <ModalSshHostKey />
      <InputContextMenu
         v-if="inputContext"
         :context-event="inputContext.event"
         :target="inputContext.target"
         @close-context="inputContext = null"
      />
   </div>
</template>

<script setup lang="ts">
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, defineAsyncComponent, nextTick, onMounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import InputContextMenu from '@/components/InputContextMenu.vue';
import ModalExportSchema from '@/components/ModalExportSchema.vue';
import ModalImportSchema from '@/components/ModalImportSchema.vue';
import ModalSshHostKey from '@/components/ModalSshHostKey.vue';
import ModalTasks from '@/components/ModalTasks.vue';
import ModalTasksStopConfirm from '@/components/ModalTasksStopConfirm.vue';
import TheSettingBar from '@/components/TheSettingBar.vue';
import { useTaskNotifications } from '@/composables/useTaskNotifications';
import { localeDirection } from '@/i18n/supported-locales';
import { installTabRequests } from '@/libs/ai/tabActionsDeps';
import { editorFontSizeCss } from '@/libs/editor/themes';
import { applyEditorFont, applyUiFont } from '@/libs/fonts';
import { applyReduceMotion } from '@/libs/reducedMotion';
import { titleBarOverlayColors } from '@/libs/themes/titleBarColors';
import { useApplicationStore } from '@/stores/application';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { uiFontSizes, useSettingsStore } from '@/stores/settings';
import { useTasksStore } from '@/stores/tasks';
import { useThemesStore } from '@/stores/themes';
import { useWorkspacesStore } from '@/stores/workspaces';

import { useConsoleStore } from './stores/console';

const { t } = useI18n();

const TheTitleBar = defineAsyncComponent(() => import(/* webpackChunkName: "TheTitleBar" */'@/components/TheTitleBar.vue'));
const TheFooter = defineAsyncComponent(() => import(/* webpackChunkName: "TheFooter" */'@/components/TheFooter.vue'));
const TheNotificationsBoard = defineAsyncComponent(() => import(/* webpackChunkName: "TheNotificationsBoard" */'@/components/TheNotificationsBoard.vue'));
const Workspace = defineAsyncComponent(() => import(/* webpackChunkName: "Workspace" */'@/components/Workspace.vue'));
const WorkspaceAddConnectionPanel = defineAsyncComponent(() => import(/* webpackChunkName: "WorkspaceAddConnectionPanel" */'@/components/WorkspaceAddConnectionPanel.vue'));
const ModalSettings = defineAsyncComponent(() => import(/* webpackChunkName: "ModalSettings" */'@/components/ModalSettings.vue'));
const ModalAllConnections = defineAsyncComponent(() => import(/* webpackChunkName: "ModalAllConnections" */'@/components/ModalAllConnections.vue'));
const TheScratchpad = defineAsyncComponent(() => import(/* webpackChunkName: "TheScratchpad" */'@/components/TheScratchpad.vue'));
const TheCommandPalette = defineAsyncComponent(() => import(/* webpackChunkName: "TheCommandPalette" */'@/components/TheCommandPalette.vue'));

const applicationStore = useApplicationStore();
const connectionsStore = useConnectionsStore();
const settingsStore = useSettingsStore();
const workspacesStore = useWorkspacesStore();

const {
   isSettingModal,
   isScratchpad,
   commandPalette
} = storeToRefs(applicationStore);
const { connections } = storeToRefs(connectionsStore);
const { disableBlur, reduceMotion, uiFontSize, uiFont, uiFontCustom, editorFont, editorFontCustom, editorFontSize, locale } = storeToRefs(settingsStore);
const themesStore = useThemesStore();
const { activeTheme, appearance, cssVariables, syntaxVariables } = storeToRefs(themesStore);
/** Theme colors, plus the code editor font size for code shown outside the editor (.code-frame) */
const themeVariables = computed(() => ({
   ...cssVariables.value,
   ...syntaxVariables.value,
   '--editor-font-size': editorFontSizeCss(editorFontSize.value)
}));
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const { checkVersionUpdate } = applicationStore;

const tasksStore = useTasksStore();
const { dialogs: taskDialogs, isTasksModal, stopConfirm } = storeToRefs(tasksStore);
const { hideTasksModal } = tasksStore;
useTaskNotifications();

const consoleStore = useConsoleStore();

const isAllConnectionsModal: Ref<boolean> = ref(false);
/** Cut/copy/paste menu of the input, textarea or contenteditable the user right clicked */
const inputContext: Ref<{ event: MouseEvent; target: HTMLElement }> = ref(null);

const wrapper: Ref<HTMLDivElement> = ref(null);

/** Interface font size: the root font size, everything sized in rem follows it */
const applyUiFontSize = () => {
   document.documentElement.style.fontSize = `${uiFontSizes[uiFontSize.value] ?? uiFontSizes.medium}px`;
};
applyUiFontSize();

/** The native window controls (Windows title bar overlay) follow the theme title bar, color and height */
const syncTitleBar = async () => {
   await nextTick();
   if (!wrapper.value) return;
   ipcRenderer.send('refresh-theme-settings', {
      ...titleBarOverlayColors(wrapper.value),
      height: Math.round(1.5 * (uiFontSizes[uiFontSize.value] ?? uiFontSizes.medium)) // $titlebar-height: 1.5rem
   });
};

// Language of the document (screen reader pronunciation, hyphenation) and text direction (RTL languages)
watch(locale, (value) => {
   document.documentElement.lang = value;
   document.documentElement.dir = localeDirection(value);
}, { immediate: true });

watch(activeTheme, syncTitleBar);
watch(reduceMotion, applyReduceMotion, { immediate: true });
watch([uiFont, uiFontCustom], ([mode, family]) => applyUiFont(mode, family), { immediate: true });
watch([editorFont, editorFontCustom], ([mode, family]) => applyEditorFont(mode, family), { immediate: true });
watch(uiFontSize, () => {
   applyUiFontSize();
   syncTitleBar();
});
onMounted(syncTitleBar);

onMounted(() => {
   tasksStore.init();

   const { storageError } = connectionsStore;
   if (storageError) {
      useNotificationsStore().addNotification({
         status: 'error',
         message: storageError.reason === 'readOnly'
            ? t('connection.savedConnectionsReadOnly')
            : t('connection.savedConnectionsReset', { path: storageError.backupPath })
      });
   }

   ipcRenderer.on('open-all-connections', () => {
      isAllConnectionsModal.value = true;
   });

   ipcRenderer.on('open-scratchpad', () => {
      isScratchpad.value = true;
   });

   installTabRequests();

   ipcRenderer.on('toggle-ai-panel', () => {
      const settings = useSettingsStore();
      const connected = workspacesStore.getWorkspace(workspacesStore.getSelected)?.connectionStatus === 'connected';
      if (settings.aiEnabled && connected) settings.changeAiPanelOpen(!settings.aiPanelOpen);
   });

   ipcRenderer.on('open-command-palette', () => {
      applicationStore.showCommandPalette();
   });

   ipcRenderer.on('open-command-palette-commands', () => {
      applicationStore.showCommandPalette('> ');
   });

   // Like the settings button: always on General, not on the tab chosen last by another path
   ipcRenderer.on('open-tasks', () => {
      tasksStore.showTasksModal();
   });

   // The window is closing while background tasks run
   ipcRenderer.on('confirm-close-with-tasks', () => {
      tasksStore.confirmClose();
   });

   ipcRenderer.on('open-settings', () => {
      applicationStore.showSettingModal('general');
   });

   ipcRenderer.on('change-ui-font-size', (_, direction: -1 | 0 | 1) => {
      settingsStore.stepUiFontSize(direction);
   });

   ipcRenderer.on('create-connection', () => {
      workspacesStore.selectWorkspace('NEW');
   });

   ipcRenderer.send('check-for-updates');
   checkVersionUpdate();

   document.body.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const node = e.target as HTMLElement;
      if (node.closest?.('.editor-query')) return; // The query editor has its own menu

      let target: HTMLElement = node.closest?.('input, textarea');
      if (!target && node.isContentEditable) {
         target = node;
         while (target.parentElement?.isContentEditable) target = target.parentElement;
      }

      if (target) inputContext.value = { event: e, target };
   });

   document.addEventListener('keydown', e => {
      if (e.altKey && e.key === 'Alt') { // Prevent Alt key to trigger hidden shortcut menu
         e.preventDefault();
      }
   });
});

// Console messages
const oldLog = console.log;
const oldWarn = console.warn;
const oldInfo = console.info;
const oldError = console.error;

console.log = function (...args) {
   consoleStore.putLog('debug', {
      level: 'log',
      process: 'renderer',
      message: args.join(' '),
      date: new Date()
   });
   oldLog.apply(this, args);
};

console.info = function (...args) {
   consoleStore.putLog('debug', {
      level: 'info',
      process: 'renderer',
      message: args.join(' '),
      date: new Date()
   });
   oldInfo.apply(this, args);
};

console.warn = function (...args) {
   consoleStore.putLog('debug', {
      level: 'warn',
      process: 'renderer',
      message: args.join(' '),
      date: new Date()
   });
   oldWarn.apply(this, args);
};

console.error = function (...args) {
   consoleStore.putLog('debug', {
      level: 'error',
      process: 'renderer',
      message: args.join(' '),
      date: new Date()
   });
   oldError.apply(this, args);
};

window.addEventListener('unhandledrejection', (event) => {
   console.error(event.reason);
});

window.addEventListener('error', (event) => {
   console.error(event.error, '| File name:', event.filename.split('/').pop().split('?')[0]);
});
</script>

<style lang="scss">
  html,
  body {
    height: 100%;
  }

  #wrapper {
    height: 100vh;
    position: relative;
  }

  #window-content {
    display: flex;
    position: relative;
    overflow: clip; // Not hidden: the focus moved inside a modal, taller than this area, would scroll it
  }

  #main-content {
    padding: 0;
    justify-content: flex-start;
    height: calc(100vh - #{$excluding-size});
    width: calc(100% - #{$settingbar-width});

    > .columns {
      height: calc(100vh - #{$footer-height});
    }

    .connection-panel-wrapper {
      height: calc(100vh - #{$excluding-size});
      width: 100%;
      padding-top: 10vh;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      overflow: auto;
    }
  }
</style>
