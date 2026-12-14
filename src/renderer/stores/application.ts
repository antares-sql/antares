import Store from 'electron-store';
import { defineStore, storeToRefs } from 'pinia';

import { useScratchpadStore } from './scratchpad';

const persistentStore = new Store({ name: 'settings' });
export type UpdateStatus = 'noupdate' | 'available' | 'checking' | 'nocheck' | 'downloading' | 'downloaded' | 'disabled' | 'link';

export const useApplicationStore = defineStore('application', {
   state: () => ({
      appName: 'Antares - SQL Client',
      appVersion: process.env.PACKAGE_VERSION || '0',
      cachedVersion: persistentStore.get('cached_version', '0') as string,
      isLoading: false,
      isNewModal: false,
      isSettingModal: false,
      isScratchpad: false,
      /** initialQuery: '> ' opens it on the commands only */
      commandPalette: { open: false, initialQuery: '' },
      selectedSettingTab: 'general',
      updateStatus: 'noupdate' as UpdateStatus,
      downloadProgress: 0
   }),
   getters: {
      getDownloadProgress: state => Number(state.downloadProgress.toFixed(1))
   },
   actions: {
      checkVersionUpdate () {
         if (this.appVersion !== this.cachedVersion) {
            this.showSettingModal('changelog');
            this.cachedVersion = this.appVersion;
            persistentStore.set('cached_version', this.cachedVersion);
         }
      },
      setLoadingStatus (payload: boolean) {
         this.isLoading = payload;
      },
      // Modals
      showNewConnModal () {
         this.isNewModal = true;
      },
      hideNewConnModal () {
         this.isNewModal = false;
      },
      showSettingModal (tab: string) {
         this.selectedSettingTab = tab;
         this.isSettingModal = true;
      },
      hideSettingModal () {
         this.isSettingModal = false;
      },
      showScratchpad (tag?: string) {
         this.isScratchpad = true;
         if (!tag) tag = 'all';
         const { selectedTag } = storeToRefs(useScratchpadStore());
         selectedTag.value = tag;
      },
      hideScratchpad () {
         this.isScratchpad = false;
      },
      showCommandPalette (initialQuery = '') {
         this.commandPalette = { open: true, initialQuery };
      },
      hideCommandPalette () {
         this.commandPalette = { open: false, initialQuery: '' };
      }
   }
});
