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
                        icon-name="puzzle"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.extensions') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body pb-0">
               <ul v-if="used.length" class="modal-list">
                  <li v-for="extension in used" :key="extension.name">
                     <BaseIcon
                        icon-name="puzzle"
                        :size="24"
                        class="modal-list-icon"
                        :class="{'is-off': !extension.isLoaded}"
                     />
                     <div class="modal-list-info">
                        <span class="modal-list-name cut-text">{{ extension.name }}</span>
                        <span class="modal-list-detail cut-text" :title="extension.detail">{{ extension.detail }}</span>
                     </div>
                     <template v-if="!extension.isLoaded">
                        <span class="modal-list-status">
                           <BaseIcon icon-name="alert-triangle" :size="18" />
                           {{ t('database.extensionNotLoaded') }}
                        </span>
                        <button
                           type="button"
                           class="btn btn-dark btn-sm"
                           :disabled="isBusy"
                           @click="add(extension)"
                        >
                           {{ extension.isInstalled ? t('database.loadExtension') : t('database.downloadExtension') }}
                        </button>
                     </template>
                     <button
                        v-if="extension.isSaved"
                        type="button"
                        class="btn btn-link btn-sm modal-list-remove"
                        :disabled="isBusy"
                        :title="t('database.removeExtension')"
                        :aria-label="`${t('database.removeExtension')}: ${extension.name}`"
                        @click="remove(extension.name)"
                     >
                        <BaseIcon icon-name="x" :size="18" />
                     </button>
                     <span v-else class="modal-list-detail">{{ t('database.untilDisconnection') }}</span>
                  </li>
               </ul>
               <p v-else class="modal-hint">
                  {{ t('database.extensionsHint') }}
               </p>
               <form id="extension-form" @submit.prevent="addSelected">
                  <h3 v-if="used.length" class="modal-list-title">
                     {{ t('database.addExtension') }}
                  </h3>
                  <fieldset class="modal-fields m-0" :disabled="isBusy">
                     <div class="form-group" :class="{'extension-wide': !isCommunity}">
                        <label class="form-label">{{ t('database.extension', 1) }}</label>
                        <BaseSelect
                           :model-value="selected"
                           class="form-select"
                           :options="options"
                           :placeholder="t('database.chooseExtension')"
                           :disabled="isBusy || !options.length"
                           @update:model-value="select"
                        >
                           <template #option="{ option }">
                              <span class="modal-option">
                                 <span>{{ option.label }}</span>
                                 <small v-if="option.$data.description" class="cut-text">{{ option.$data.description }}</small>
                              </span>
                           </template>
                        </BaseSelect>
                     </div>
                     <div v-if="isCommunity" class="form-group">
                        <label class="form-label">{{ t('general.name') }}</label>
                        <input
                           ref="nameInput"
                           v-model="name"
                           class="form-input"
                           type="text"
                           spellcheck="false"
                           aria-describedby="extension-notes"
                           @input="error = ''"
                        >
                     </div>
                  </fieldset>
                  <div
                     id="extension-notes"
                     class="modal-notes"
                     :class="{'has-error': error}"
                  >
                     <template v-if="isCommunity">
                        <p>{{ t('database.communityExtensionWarning') }}</p>
                        <p>
                           <a :href="COMMUNITY_URL" @click.prevent="shell.openExternal(COMMUNITY_URL)">{{ t('database.communityExtensionList') }}</a>
                        </p>
                     </template>
                     <p v-else-if="chosen && !chosen.isInstalled">
                        {{ t('database.extensionDownloadHint') }}
                     </p>
                  </div>
               </form>
               <p
                  v-if="error"
                  ref="errorElement"
                  class="modal-error"
                  role="alert"
               >
                  {{ error }}
               </p>
            </div>
            <div class="modal-footer">
               <button
                  type="submit"
                  form="extension-form"
                  class="btn btn-primary mr-2"
                  :class="{'loading': isBusy}"
                  :disabled="!canAdd"
               >
                  {{ t('general.add') }}
               </button>
               <button class="btn btn-link" @click.stop="closeModal">
                  {{ t('general.close') }}
               </button>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { SavedExtension, ServerExtension } from 'common/interfaces/extensions';
import { shell } from 'electron';
import { computed, nextTick, onBeforeUnmount, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Databases from '@/ipc-api/Databases';
import { useConnectionsStore } from '@/stores/connections';
import { useWorkspacesStore } from '@/stores/workspaces';

/** Extensions of the engine loaded by a connection every time it connects */
const props = defineProps({
   connection: Object as PropType<ConnectionParams>
});

const emit = defineEmits(['close']);

const COMMUNITY_URL = 'https://duckdb.org/community_extensions/list_of_extensions';
/** Option of the select for the extensions the engine doesn't list: not a valid name */
const COMMUNITY = ':community';

const { t } = useI18n();
const { trapRef } = useFocusTrap({ disableAutofocus: true });
const connectionsStore = useConnectionsStore();
const workspacesStore = useWorkspacesStore();

const extensions = ref<ServerExtension[]>([]);
const isBusy = ref(false);
const error = ref('');
const errorElement = ref<HTMLElement>(null);
const nameInput = ref<HTMLInputElement>(null);
const selected = ref<string>(null);
const name = ref('');

const saved = computed<SavedExtension[]>(() => connectionsStore.getConnectionByUid(props.connection.uid)?.extensions ?? []);
const find = (extensionName: string) => extensions.value.find(extension => extension.name === extensionName);

const toItem = ({ name: extensionName, isCommunity }: SavedExtension, isSaved: boolean) => {
   const info = find(extensionName);
   return {
      name: extensionName,
      isCommunity,
      isSaved,
      isLoaded: !!info?.isLoaded,
      isInstalled: !!info?.isInstalled,
      detail: info?.description || (isCommunity ? t('database.communityExtension') : '')
   };
};

/** The ones of the connection, and the ones loaded by the engine or by a statement: they last until the disconnection */
const used = computed(() => extensions.value.length
   ? [
      ...saved.value.map(extension => toItem(extension, true)),
      ...extensions.value
         .filter(extension => extension.isLoaded && !extension.isBuiltIn && !saved.value.some(other => other.name === extension.name))
         .map(extension => toItem(extension, false))
   ].sort((a, b) => Number(a.isLoaded) - Number(b.isLoaded) || Number(b.isSaved) - Number(a.isSaved))
   : []);

const options = computed(() => extensions.value.length
   ? [
      ...extensions.value
         .filter(extension => !extension.isBuiltIn && !saved.value.some(other => other.name === extension.name))
         .map(extension => ({ value: extension.name, label: extension.name, description: extension.description || t('database.communityExtension') })),
      { value: COMMUNITY, label: t('database.otherCommunityExtension'), description: '' }
   ]
   : []);

const isCommunity = computed(() => selected.value === COMMUNITY);
const chosen = computed(() => find(selected.value));
const canAdd = computed(() => !isBusy.value && (isCommunity.value ? !!name.value.trim() : !!selected.value));

const select = async (value: string) => {
   selected.value = value;
   error.value = '';
   await nextTick();
   nameInput.value?.focus();
};

const load = async () => {
   const { status, response } = await Databases.getExtensions(props.connection.uid);
   if (status === 'success') extensions.value = response;
   else error.value = String(response);
};

const add = async (extension: SavedExtension) => {
   isBusy.value = true;
   error.value = '';
   try {
      const failure = await workspacesStore.addExtension({
         uid: props.connection.uid,
         extension: { name: extension.name, isCommunity: extension.isCommunity }
      });
      await load();
      if (failure) error.value = failure;
      else {
         selected.value = null;
         name.value = '';
      }
   }
   finally {
      isBusy.value = false;
   }
   if (!error.value) return;
   await nextTick();
   errorElement.value?.scrollIntoView({ block: 'nearest' });
};

const addSelected = async () => {
   if (!canAdd.value) return;
   await add(isCommunity.value
      ? { name: name.value.trim(), isCommunity: true }
      : { name: chosen.value.name, isCommunity: chosen.value.isCommunity });
};

const remove = (extensionName: string) => workspacesStore.removeExtension({ uid: props.connection.uid, name: extensionName });

const closeModal = () => emit('close');

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape') closeModal();
};

window.addEventListener('keydown', onKey);
load();
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<style scoped lang="scss">
.extension-wide {
  grid-column: 1 / -1;
}
</style>
