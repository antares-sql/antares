<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="brush"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('application.editConnectionAppearance') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body pb-0">
               <div class="content">
                  <form @submit.prevent="editFolderAppearance">
                     <div class="appearance-header">
                        <div class="appearance-preview" aria-hidden="true">
                           <BaseIcon
                              :icon-name="previewIcon"
                              :stroke-width="THIN_STROKE"
                              :type="localConnection.icon && localConnection.hasCustomIcon ? 'custom' : 'icon'"
                              :size="36"
                           />
                           <small class="appearance-preview-name">{{ previewName }}</small>
                        </div>
                        <div class="form-group appearance-label">
                           <label class="form-label">{{ t('application.label') }}</label>
                           <input
                              ref="firstInput"
                              v-model="localConnection.name"
                              class="form-input"
                              type="text"
                              :placeholder="getConnectionName(localConnection.uid)"
                           >
                        </div>
                     </div>
                     <div
                        v-radiogroup="t('application.icon')"
                        class="icon-picker"
                     >
                        <section
                           v-for="group in iconGroups"
                           :key="group.label"
                           class="icon-group"
                        >
                           <div class="icon-group-title">
                              {{ group.label }}
                           </div>
                           <div class="icons-wrapper">
                              <BaseIcon
                                 v-for="icon in group.icons"
                                 :key="icon.name"
                                 :icon-name="icon.code || defaultIcon"
                                 class="icon-box"
                                 :title="icon.name"
                                 :class="[{'selected': isSelected(icon.code)}]"
                                 role="radio"
                                 :aria-checked="isSelected(icon.code)"
                                 :aria-label="icon.name"
                                 :aria-hidden="false"
                                 @click="setIcon(icon.code)"
                              />
                           </div>
                        </section>
                        <section class="icon-group">
                           <div class="icon-group-title">
                              {{ t('application.customIcons') }}
                           </div>
                           <div class="icons-wrapper">
                              <BaseIcon
                                 v-for="(icon, index) in customIcons"
                                 :key="icon.uid"
                                 :icon-name="icon.uid"
                                 type="custom"
                                 class="icon-box"
                                 :class="[{'selected': localConnection.icon === icon.uid}]"
                                 role="radio"
                                 :aria-checked="localConnection.icon === icon.uid"
                                 :aria-label="`${t('application.customIcon')} ${index + 1}`"
                                 :aria-hidden="false"
                                 @click="setIcon(icon.uid, 'custom')"
                                 @contextmenu.prevent="contextMenu($event, icon.uid)"
                              />
                              <BaseIcon
                                 v-button="t('application.addCustomIcon')"
                                 icon-name="plus"
                                 class="icon-box icon-box-add"
                                 :title="t('application.addCustomIcon')"
                                 @click="openFile"
                              />
                           </div>
                        </section>
                     </div>
                  </form>
               </div>
            </div>
            <div class="modal-footer">
               <button class="btn btn-primary mr-2" @click.stop="editFolderAppearance">
                  {{ t('application.update') }}
               </button>
               <button class="btn btn-link" @click.stop="closeModal">
                  {{ t('general.close') }}
               </button>
            </div>
         </div>
      </div>
      <BaseContextMenu
         v-if="isContext"
         :context-event="contextEvent"
         @close-context="isContext = false"
      >
         <div class="context-element is-danger" @click="removeIconHandler">
            <span class="d-flex">
               <BaseIcon
                  class="mt-1 mr-1"
                  icon-name="trash"
                  :size="18"
               /> {{ t('general.delete') }}</span>
         </div>
      </BaseContextMenu>
   </Teleport>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ClientCode } from 'common/interfaces/antares';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, PropType, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import { resolveIconName, THIN_STROKE } from '@/libs/icons';
import { unproxify } from '@/libs/unproxify';
import { SidebarElement, useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';

const connectionsStore = useConnectionsStore();
const { addNotification } = useNotificationsStore();

const { addIcon, removeIcon, updateConnectionOrder, getConnectionName } = connectionsStore;
const { customIcons } = storeToRefs(connectionsStore);

const isContext = ref(false);
const contextContent: Ref<string> = ref(null);
const contextEvent: Ref<MouseEvent> = ref(null);

const { t } = useI18n();

const props = defineProps({
   connection: {
      type: Object as PropType<SidebarElement>,
      required: true
   }
});

const emit = defineEmits(['close']);

interface IconChoice {
   name: string;
   /** null = the icon of the engine */
   code: string | null;
}

const iconGroups = computed((): { label: string; icons: IconChoice[] }[] => [
   {
      label: t('application.iconSymbols'),
      icons: [
         { name: t('database.default'), code: null }, // The logo of the engine
         { name: 'database', code: 'database' },
         { name: 'server', code: 'server' },
         { name: 'account-group', code: 'users' },
         { name: 'account', code: 'user' },
         { name: 'robot', code: 'robot' },
         { name: 'cloud', code: 'cloud' },
         { name: 'key-chain', code: 'key' },
         { name: 'lock', code: 'lock' },
         { name: 'shield', code: 'shield' },
         { name: 'lightning-bolt', code: 'bolt' },
         { name: 'plug', code: 'plug' },
         { name: 'terminal', code: 'terminal' },
         { name: 'code', code: 'code' },
         { name: 'api', code: 'api' },
         { name: 'bug', code: 'bug' },
         { name: 'flask', code: 'flask' },
         { name: 'tools', code: 'tools' },
         { name: 'cog', code: 'cog' },
         { name: 'memory', code: 'chip' },
         { name: 'cube', code: 'box' },
         { name: 'archive', code: 'archive' },
         { name: 'history', code: 'history' },
         { name: 'chart-line', code: 'chart' },
         { name: 'chart-bar', code: 'chart-bar' },
         { name: 'chart-pie', code: 'chart-pie' },
         { name: 'eye', code: 'eye' },
         { name: 'target', code: 'target' },
         { name: 'calendar', code: 'calendar' },
         { name: 'timer', code: 'timer' },
         { name: 'chat', code: 'chat' },
         { name: 'cart', code: 'cart' },
         { name: 'bank', code: 'bank' },
         { name: 'receipt', code: 'receipt' },
         { name: 'book', code: 'book' },
         { name: 'notebook', code: 'notebook' },
         { name: 'web', code: 'globe' },
         { name: 'map-marker', code: 'map-pin' },
         { name: 'multimedia', code: 'media' },
         { name: 'qr-code', code: 'qrcode' },
         { name: 'palette', code: 'palette' },
         { name: 'heart', code: 'heart' },
         { name: 'coffee', code: 'coffee' },
         { name: 'island', code: 'island' },
         { name: 'sun', code: 'sun' },
         { name: 'moon', code: 'moon' },
         { name: 'weather', code: 'weather' },
         { name: 'controller', code: 'gamepad' },
         { name: 'home-group', code: 'home' }
      ]
   },
   {
      label: t('application.iconVehicles'),
      icons: [
         { name: 'truck', code: 'truck' },
         { name: 'car', code: 'car' },
         { name: 'motorbike', code: 'motorbike' },
         { name: 'train', code: 'train' },
         { name: 'airplane', code: 'airplane' },
         { name: 'ferry', code: 'ship' }
      ]
   },
   {
      label: t('application.iconBrands'),
      icons: [
         { name: 'Docker', code: 'brand:docker' },
         { name: 'GitHub', code: 'brand:github' },
         { name: 'Open Source', code: 'brand:osi' },
         { name: 'AWS', code: 'brand:aws' },
         { name: 'Google Cloud', code: 'brand:google-cloud' },
         { name: 'Microsoft Azure', code: 'brand:azure' },
         { name: 'Linux', code: 'brand:linux' },
         { name: 'Windows', code: 'brand:windows' },
         { name: 'Apple', code: 'brand:apple' },
         { name: 'Android', code: 'brand:android' },
         { name: 'Raspberry Pi', code: 'brand:raspberry-pi' }
      ]
   }
]);

const { trapRef } = useFocusTrap();

const firstInput: Ref<HTMLInputElement> = ref(null);
const localConnection: Ref<SidebarElement> = ref(unproxify(props.connection));

const defaultIcon = computed(() => customizations[props.connection.client as ClientCode]?.connectionIcon);
const previewIcon = computed(() => localConnection.value.icon || defaultIcon.value);
const previewName = computed(() => localConnection.value.name || getConnectionName(localConnection.value.uid));

const isSelected = (code: string | null) => code === null
   ? !localConnection.value.icon
   : !localConnection.value.hasCustomIcon && resolveIconName(localConnection.value.icon) === code;

const editFolderAppearance = () => {
   updateConnectionOrder(localConnection.value);
   closeModal();
};

const setIcon = (code: string, type?: 'icon' | 'custom') => {
   localConnection.value.icon = code;
   localConnection.value.hasCustomIcon = type === 'custom';
};

const removeIconHandler = () => {
   if (localConnection.value.icon === contextContent.value) {
      setIcon(null);
      updateConnectionOrder(localConnection.value);
   }
   removeIcon(contextContent.value);
   isContext.value = false;
};

const adjustSVGContent = (svgContent: string) => {
   try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(svgContent, 'image/svg+xml');

      const parseError = doc.querySelector('parsererror');
      if (parseError) {
         addNotification({ status: 'error', message: parseError.textContent });
         return null;
      }

      const svg = doc.documentElement;
      if (svg.tagName.toLowerCase() !== 'svg') {
         addNotification({ status: 'error', message: t('application.invalidFIle') });
         return null;
      }

      if (!svg.hasAttribute('viewBox')) {
         const width = svg.getAttribute('width') || '36';
         const height = svg.getAttribute('height') || '36';
         svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      }

      svg.removeAttribute('width');
      svg.removeAttribute('height');

      const serializer = new XMLSerializer();
      return serializer.serializeToString(svg);
   }
   catch (error) {
      addNotification({ status: 'error', message: error.stack });
      return null;
   }
};

const openFile = async () => {
   const result = await Application.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: '"SVG"', extensions: ['svg'] }]
   });

   if (result && !result.canceled) {
      const file = result.filePaths[0];
      let content = await Application.readFile({ filePath: file, encoding: 'utf-8' });

      content = adjustSVGContent(content);

      const base64Content = Buffer.from(content).toString('base64');

      addIcon(base64Content);
   }
};

const contextMenu = (event: MouseEvent, iconUid: string) => {
   contextEvent.value = event;
   contextContent.value = iconUid;
   isContext.value = true;
};

const closeModal = () => emit('close');

const onKey =(e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      closeModal();
};

window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});

</script>

<style scoped lang="scss">
.modal-container {
   max-width: 452px;
}

.appearance-header {
   display: flex;
   align-items: center;
   gap: 0.8rem;
   margin-bottom: 0.8rem;
}

// Same tile as in the setting bar, to see the result before saving
.appearance-preview {
   flex: 0 0 auto;
   display: flex;
   flex-direction: column;
   align-items: center;
   justify-content: center;
   gap: 2px;
   width: 64px;
   height: 64px;
   padding: 4px;
   border-radius: var(--radius-lg);
   background: var(--bg-settingbar);
   color: var(--settingbar-text);

   .appearance-preview-name {
      max-width: 100%;
      font-size: 65%;
      line-height: 1;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
   }
}

.appearance-label {
   flex: 1;
   min-width: 0;
   margin: 0;
}

.icon-picker {
   max-height: 320px;
   overflow-y: auto;
   margin-right: -0.4rem;
   padding: 0.6rem 0.4rem 0.4rem 2px;
   border-top: var(--border-width) solid var(--border-subtle);
}

.icon-group + .icon-group {
   margin-top: 0.6rem;
}

.icon-group-title {
   margin-bottom: 0.2rem;
   font-size: 0.6rem;
   font-weight: 600;
   letter-spacing: 0.05em;
   text-transform: uppercase;
   color: var(--text-muted);
}

.icons-wrapper {
   display: grid;
   grid-template-columns: repeat(auto-fill, 36px);
   gap: 4px;

   .icon-box {
      height: 36px;
      width: 36px;
      padding: 6px;
      border-radius: var(--radius);
      cursor: pointer;
      transition: background-color 0.15s, color 0.15s;

      &:hover {
         background: var(--bg-hover);
      }

      &.selected {
         background: color-mix(in srgb, var(--primary-color) 18%, transparent);
         box-shadow: inset 0 0 0 var(--border-width-lg) var(--primary-color);
         color: var(--primary-color);
      }
   }

   .icon-box-add {
      border: var(--border-width) dashed var(--border);
      color: var(--text-muted);

      &:hover {
         color: var(--text);
      }
   }
}
</style>
