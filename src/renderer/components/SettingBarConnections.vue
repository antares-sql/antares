<template>
   <Draggable
      :list="localList"
      item-key="'uid'"
      ghost-class="ghost"
      :group="{ name: 'connections', pull: 'clone' }"
      :swap-threshold="0.3"
      @start="emit('start', $event)"
      @end="emit('end', $event)"
      @change="emit('update:modelValue', localList)"
   >
      <!-- A connection dragged out of a folder is added as its uid: not rendered until replaced on change -->
      <template #item="{ element }">
         <li
            v-if="typeof element !== 'string' && (element.isFolder || !folderedConnections.includes(element.uid))"
            :draggable="true"
            :class="{'folder': element.isFolder}"
            @dragstart="draggedElement = element.uid"
            @dragend="dragEnd"
            @contextmenu.prevent="emit('context', $event, element)"
         >
            <div
               v-if="!element.isFolder && !folderedConnections.includes(element.uid)"
               v-tooltip="{
                  strategy: 'fixed',
                  placement: 'right',
                  popperClass: 'settingbar-tooltip',
                  content: getConnectionName(element.uid),
                  disabled: isExpanded
               }"
               v-button="isExpanded ? getConnectionName(element.uid) : element.name || getConnectionName(element.uid)"
               class="settingbar-element btn btn-link"
               :class="{ 'selected': element.uid === selectedWorkspace && coveredElement !== element.uid }"
               placement="right"
               strategy="fixed"
               :aria-current="element.uid === selectedWorkspace ? 'true' : undefined"
               @click.stop="selectWorkspace(element.uid)"
            >
               <!-- Creates a new folder -->
               <SettingBarConnections
                  v-if="draggedElement && !foldersUid.includes(draggedElement)"
                  class="drag-area"
                  :class="[{'folder-preview': coveredElement === element.uid && draggedElement !== coveredElement}]"
                  :list="dummyNested"
                  @dragenter="coveredElement = element.uid"
                  @dragleave="coveredElement = false"
                  @change="createFolder"
               />
               <div
                  v-if="coveredElement === element.uid && draggedElement !== coveredElement"
                  class="settingbar-element-icon-wrapper"
               >
                  <BaseIcon
                     class="settingbar-element-icon"
                     icon-name="folder+plus"
                     :size="36"
                  />
               </div>
               <template v-else>
                  <div class="settingbar-element-icon-wrapper">
                     <div
                        class="settingbar-element-icon"
                        :class="[getStatusBadge(element.uid)]"
                     >
                        <BaseIcon
                           :icon-name="element.icon || customizations[element.client]?.connectionIcon"
                           :stroke-width="THIN_STROKE"
                           :type="element.icon && element.hasCustomIcon ? 'custom' : 'icon'"
                           :size="36"
                        />
                     </div>
                     <small class="settingbar-element-name">{{ element.name || getConnectionName(element.uid) }}</small>
                  </div>
                  <SettingBarConnectionLabel
                     class="settingbar-element-label--named"
                     :uid="element.uid"
                     :name="getConnectionName(element.uid)"
                  />
               </template>
            </div>
            <SettingBarConnectionsFolder
               v-else-if="element.isFolder"
               :key="`${element.uid}-${element.connections.length}`"
               :folder="element"
               :covered-element="coveredElement"
               :dragged-element="draggedElement"
               :folder-drag="folderDrag"
               @select-workspace="selectWorkspace"
               @covered="coveredElement = element.uid"
               @uncovered="coveredElement = false"
               @folder-sort="emit('update:modelValue', localList)"
               @folder-drag="folderDrag = $event"
               @context="emit('context', $event.event, $event.content)"
            />
         </li>
      </template>
   </Draggable>
</template>
<script setup lang="ts">
import customizations from 'common/customizations';
import { storeToRefs } from 'pinia';
import { computed, inject, PropType, Ref, ref, watch } from 'vue';
import * as Draggable from 'vuedraggable';

import BaseIcon from '@/components/BaseIcon.vue';
import SettingBarConnectionLabel from '@/components/SettingBarConnectionLabel.vue';
import SettingBarConnectionsFolder from '@/components/SettingBarConnectionsFolder.vue';
import { THIN_STROKE } from '@/libs/icons';
import { SidebarElement, useConnectionsStore } from '@/stores/connections';
import { useWorkspacesStore } from '@/stores/workspaces';

const workspacesStore = useWorkspacesStore();
const connectionsStore = useConnectionsStore();

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);
const { getFolders: folders } = storeToRefs(connectionsStore);

const { getWorkspace, selectWorkspace } = workspacesStore;
const { getConnectionName, addFolder } = connectionsStore;

const isExpanded = inject<Ref<boolean>>('settingbarExpanded', ref(false));

const props = defineProps({
   modelValue: {
      type: Array as PropType<SidebarElement[]>,
      default: () => []
   }
});

const emit = defineEmits(['start', 'end', 'move', 'context', 'update:modelValue']);

const localList = ref(props.modelValue);
const dummyNested = ref([]);
const draggedElement: Ref<string | false> = ref(false);
const coveredElement: Ref<string | false> = ref(false);
const folderDrag = ref(false);

const foldersUid = computed(() => folders.value.reduce<string[]>((acc, curr) => {
   acc.push(curr.uid);
   return acc;
}, []));
const folderedConnections = computed(() => {
   return folders.value.reduce<string[]>((acc, curr) => {
      acc = [...acc, ...curr.connections];
      return acc;
   }, []);
});

const dragEnd = () => {
   coveredElement.value = false;
   draggedElement.value = false;
};

const createFolder = ({ added }: {added: { element: SidebarElement }}) => {
   if (typeof coveredElement.value === 'string' && !added.element.isFolder) {
      // Create folder
      addFolder({
         after: coveredElement.value,
         connections: [coveredElement.value, added.element.uid]
      });

      coveredElement.value = false;
   }
};

const getStatusBadge = (uid: string) => {
   if (getWorkspace(uid)) {
      const status = getWorkspace(uid).connectionStatus;

      switch (status) {
         case 'connected':
            return 'badge badge-connected';
         case 'connecting':
            return 'badge badge-connecting';
         case 'failed':
            return 'badge badge-failed';
         default:
            return '';
      }
   }
};

watch(() => dummyNested.value.length, () => {
   dummyNested.value = [];
});

watch(() => props.modelValue, (value) => {
   localList.value = value;
   folderDrag.value = false;// Prenent some edge cases
});

</script>
<style lang="scss">
.drag-area {
  background-color: transparent;
  z-index: 10;
  position: absolute;
  left: 20px;
  top: 20px;
  right: 20px;
  bottom: 20px;
  transition: all .2s;

  &.folder-preview {
      border: var(--border-width-lg) dotted;
      border-radius: var(--radius-lg);
      left: 5px;
      top: 5px;
      right: 5px;
      bottom: 5px;
  }

   li {
      display: none!important;
   }
}

.ghost:not(.folder) {
   height: $settingbar-width;
   display: flex;
   align-items: center;
   justify-content: center;
   padding: 4px;
   position: relative;
   transition: opacity .2s;

   .settingbar-element {
      border-radius: var(--radius-lg)!important;
      background: color-mix(in srgb, var(--settingbar-text) 10%, transparent);

      .settingbar-element-name {
         position: absolute;
         bottom: 5px;
         left: 3px!important;
         text-align: center!important;
         font-size: 65%;
         font-style: normal;
         display: block;
         overflow: hidden;
         white-space: nowrap;
         text-overflow: ellipsis;
         line-height: 1;
      }
   }
}

.settingbar-element-icon {
   display: flex;
   color: var(--settingbar-text);
}
</style>
