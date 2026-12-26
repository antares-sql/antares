<template>
   <BaseContextMenu
      :context-event="contextEvent"
      @close-context="$emit('close-context')"
   >
      <div
         v-if="isConnected"
         class="context-element"
         @click="disconnect"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="power"
               :size="18"
            /> {{ t('connection.disconnect') }}</span>
      </div>
      <div
         v-if="isConnected"
         class="context-separator"
         role="separator"
      />
      <div v-if="!contextConnection.isFolder" class="context-element">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="folder+arrow"
               :size="18"
            /> {{ t('general.moveTo') }}</span>
         <BaseIcon
            class="ml-1"
            icon-name="chevron-right"
            :size="18"
         />
         <div class="context-submenu">
            <div class="context-element" @click.stop="moveToFolder(null)">
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="folder+plus"
                     :size="18"
                  /> {{ t('application.newFolder') }}</span>
            </div>
            <div
               v-for="folder in filteredFolders"
               :key="folder.uid"
               class="context-element"
               @click.stop="moveToFolder(folder.uid)"
            >
               <span class="p-vcentered">
                  <BaseIcon
                     class="mr-1"
                     icon-name="folder"
                     :size="18"
                     :style="`color: ${resolveFolderColor(folder.color)}!important`"
                  />
                  <span>{{ folder.name || t('general.folder') }}</span>
               </span>
            </div>

            <div
               v-if="isInFolder"
               class="context-separator"
               role="separator"
            />
            <div
               v-if="isInFolder"
               class="context-element"
               @click="outOfFolder"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="folder+off"
                     :size="18"
                  /> {{ t('application.outOfFolder') }}</span>
            </div>
         </div>
      </div>
      <div class="context-element" @click.stop="showAppearanceModal">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="brush"
               :size="18"
            /> {{ t('application.appearance') }}</span>
      </div>
      <div
         v-if="!contextConnection.isFolder"
         class="context-element"
         @click="duplicateConnection"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="copy+plus"
               :size="18"
            /> {{ t('general.duplicate') }}</span>
      </div>
      <div class="context-separator" role="separator" />
      <div class="context-element is-danger" @click="showConfirmModal">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="trash"
               :size="18"
            /> {{ t('general.delete') }}</span>
      </div>

      <ConfirmModal
         v-if="isConfirmModal"
         :confirm-text="t('general.delete')"
         destructive
         @confirm="confirmDeleteConnection"
         @hide="hideConfirmModal"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  class="mr-1"
                  :icon-name="contextConnection.isFolder ? 'folder+minus' : 'server+minus'"
                  :size="24"
               /> {{ t(contextConnection.isFolder ? 'application.deleteFolder' : 'connection.deleteConnection') }}
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('general.deleteConfirm') }} <b>{{ connectionName }}</b>?
            </div>
         </template>
      </ConfirmModal>
      <ModalFolderAppearance
         v-if="isFolderEdit"
         :folder="contextConnection"
         @close="hideAppearanceModal"
      />
      <ModalConnectionAppearance
         v-if="isConnectionEdit"
         :connection="contextConnection"
         @close="hideAppearanceModal"
      />
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { uidGen } from 'common/libs/uidGen';
import { storeToRefs } from 'pinia';
import { computed, Prop, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import ModalConnectionAppearance from '@/components/ModalConnectionAppearance.vue';
import ModalFolderAppearance from '@/components/ModalFolderAppearance.vue';
import { SidebarElement, useConnectionsStore } from '@/stores/connections';
import { useTasksStore } from '@/stores/tasks';
import { useThemesStore } from '@/stores/themes';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const connectionsStore = useConnectionsStore();

const {
   getConnectionByUid,
   getConnectionName,
   addConnection,
   deleteConnection,
   addFolder,
   addToFolder,
   removeFromFolders
} = connectionsStore;

const { getFolders: folders } = storeToRefs(connectionsStore);
const { resolveFolderColor } = storeToRefs(useThemesStore());

const workspacesStore = useWorkspacesStore();

const {
   removeConnected: disconnectWorkspace,
   getWorkspace
} = workspacesStore;

const props = defineProps({
   contextEvent: MouseEvent,
   contextConnection: Object as Prop<SidebarElement>
});

const emit = defineEmits(['close-context']);

const isConfirmModal = ref(false);
const isFolderEdit = ref(false);
const isConnectionEdit = ref(false);

const connectionName = computed(() => props.contextConnection.name || getConnectionName(props.contextConnection.uid) || t('general.folder', 1));
const isConnected = computed(() => getWorkspace(props.contextConnection.uid)?.connectionStatus === 'connected');
const filteredFolders = computed(() => folders.value.filter(f => !f.connections.includes(props.contextConnection.uid)));
const isInFolder = computed(() => folders.value.some(f => f.connections.includes(props.contextConnection.uid)));

const confirmDeleteConnection = () => {
   deleteConnection(props.contextConnection);
   closeContext();
};

const moveToFolder = (folderUid?: string) => {
   if (!folderUid) {
      addFolder({
         connections: [props.contextConnection.uid]
      });
   }
   else {
      addToFolder({
         folder: folderUid,
         connection: props.contextConnection.uid
      });
   }

   closeContext();
};

const outOfFolder = () => {
   removeFromFolders(props.contextConnection.uid);
   closeContext();
};

const duplicateConnection = () => {
   let connectionCopy = getConnectionByUid(props.contextConnection.uid);
   connectionCopy = {
      ...connectionCopy,
      uid: uidGen('C'),
      name: connectionCopy.name ? `${connectionCopy?.name}_copy` : ''
   };

   addConnection(connectionCopy);
   closeContext();
};

const showAppearanceModal = () => {
   if (props.contextConnection.isFolder)
      isFolderEdit.value = true;
   else
      isConnectionEdit.value = true;
};

const hideAppearanceModal = () => {
   isConnectionEdit.value = false;
   isFolderEdit.value = false;
   closeContext();
};

const showConfirmModal = () => {
   isConfirmModal.value = true;
};

const hideConfirmModal = () => {
   isConfirmModal.value = false;
   closeContext();
};

const disconnect = () => {
   const uid = props.contextConnection.uid;
   // Asks first if background tasks are using the connection
   useTasksStore().confirmDisconnect(uid, () => disconnectWorkspace(uid));
   closeContext();
};

const closeContext = () => {
   emit('close-context');
};
</script>
