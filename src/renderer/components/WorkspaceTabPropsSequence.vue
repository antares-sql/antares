<template>
   <div v-show="isVisible" class="workspace-query-tab column col-12 columns col-gapless">
      <div class="workspace-query-runner column col-12">
         <BaseToolbar class="workspace-query-runner-footer">
            <div class="workspace-query-buttons">
               <button
                  class="btn btn-primary btn-sm"
                  :disabled="!isChanged || isReadonly"
                  :class="{'loading':isSaving}"
                  :title="t('general.save')"
                  @click="saveChanges"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="save"
                     :size="24"
                  />
                  <span>{{ t('general.save') }}</span>
               </button>
               <button
                  :disabled="!isChanged"
                  class="btn btn-link btn-sm mr-0"
                  :title="t('database.discardChanges')"
                  @click="clearChanges"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="restore"
                     :size="24"
                  />
                  <span>{{ t('general.restore') }}</span>
               </button>
            </div>
         </BaseToolbar>
      </div>
      <div
         v-if="localSequence"
         ref="editorBody"
         class="column col-12 sequence-body p-relative"
         :style="{ height: `${bodyHeight}px` }"
      >
         <BaseLoader v-if="isLoading" />
         <div class="container">
            <div class="columns">
               <div class="column col-auto">
                  <div class="form-group">
                     <label class="form-label">{{ t('general.name') }}</label>
                     <input
                        ref="firstInput"
                        v-model="localSequence.name"
                        class="form-input"
                        :class="{'is-changed': isMarked('name')}"
                        type="text"
                     >
                  </div>
               </div>
               <div class="column">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.comment') }}</label>
                     <input
                        v-model="localSequence.comment"
                        class="form-input"
                        :class="{'is-changed': isMarked('comment')}"
                        type="text"
                     >
                  </div>
               </div>
            </div>
            <div class="columns">
               <div class="column col-3">
                  <div class="form-group">
                     <label class="form-label">{{ isNew ? t('database.firstValue') : t('database.nextValue') }}</label>
                     <input
                        v-model="localSequence.nextValue"
                        class="form-input"
                        :class="{'is-changed': isMarked('nextValue')}"
                        type="text"
                        inputmode="numeric"
                        :placeholder="t('database.automatic')"
                     >
                  </div>
               </div>
               <div class="column col-2">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.increment') }}</label>
                     <input
                        v-model="localSequence.increment"
                        class="form-input"
                        :class="{'is-changed': isMarked('increment')}"
                        type="text"
                        inputmode="numeric"
                     >
                  </div>
               </div>
               <div class="column col-3">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.minimum') }}</label>
                     <input
                        v-model="localSequence.minValue"
                        class="form-input"
                        :class="{'is-changed': isMarked('minValue')}"
                        type="text"
                        inputmode="numeric"
                        :placeholder="t('database.automatic')"
                     >
                  </div>
               </div>
               <div class="column col-4">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.maximum') }}</label>
                     <input
                        v-model="localSequence.maxValue"
                        class="form-input"
                        :class="{'is-changed': isMarked('maxValue')}"
                        type="text"
                        inputmode="numeric"
                        :placeholder="t('database.automatic')"
                     >
                  </div>
               </div>
            </div>
            <label class="form-checkbox" :class="{'is-changed': isMarked('cycle')}">
               <input v-model="localSequence.cycle" type="checkbox"><i class="form-icon" /> {{ t('database.cycle') }}
            </label>
            <p v-if="localSequence.usedBy?.length" class="text-gray mt-2">
               {{ t('database.sequenceUsedBy') }}: {{ localSequence.usedBy.join(', ') }}
            </p>
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { ConnectionParams, SequenceDetails } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';
import { computed, nextTick, onBeforeUnmount, onMounted, Prop, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import Sequences from '@/ipc-api/Sequences';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore, WorkspaceTab } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   tab: Object as Prop<WorkspaceTab>,
   connection: Object as Prop<ConnectionParams>,
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean,
   /** Name of the sequence to edit, null to create a new one */
   sequence: String,
   schema: String
});

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { getConnectionByUid } = useConnectionsStore();

const {
   refreshStructure,
   renameTabs,
   changeBreadcrumbs,
   setUnsavedChanges,
   newTab,
   removeTab
} = workspacesStore;

const editorBody: Ref<HTMLDivElement> = ref(null);
const firstInput: Ref<HTMLInputElement> = ref(null);
const isLoading = ref(false);
const isSaving = ref(false);
const bodyHeight = ref(300);
const originalSequence: Ref<SequenceDetails> = ref(null);
const localSequence: Ref<SequenceDetails> = ref(null);
const lastSequence = ref(null);

const isNew = computed(() => !props.sequence);
const isReadonly = computed(() => !!getConnectionByUid(props.connection.uid)?.readonly);
const isChanged = computed(() => JSON.stringify(originalSequence.value) !== JSON.stringify(localSequence.value));
const { isMarked } = useFieldMarks(originalSequence, localSequence, () => !isNew.value);

const emptySequence = (): SequenceDetails => ({
   schema: props.schema,
   name: '',
   comment: '',
   nextValue: '',
   increment: '1',
   minValue: '',
   maxValue: '',
   cycle: false
});

const getSequenceData = async () => {
   if (isNew.value) {
      originalSequence.value = emptySequence();
      localSequence.value = emptySequence();
      return;
   }

   isLoading.value = true;
   lastSequence.value = props.sequence;

   try {
      const { status, response } = await Sequences.getSequenceInformations({
         uid: props.connection.uid,
         schema: props.schema,
         sequence: props.sequence
      });

      if (status === 'success') {
         originalSequence.value = response;
         localSequence.value = JSON.parse(JSON.stringify(originalSequence.value));
      }
      else {
         lastSequence.value = null; // Read again when the tab is shown
         addNotification({ status: 'error', message: String(response) });
      }
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isLoading.value = false;
};

const saveChanges = async () => {
   if (isSaving.value || isReadonly.value) return;
   isSaving.value = true;

   try {
      const { status, response } = isNew.value
         ? await Sequences.createSequence({ uid: props.connection.uid, sequence: localSequence.value })
         : await Sequences.alterSequence({ uid: props.connection.uid, sequence: localSequence.value, original: originalSequence.value });

      if (status === 'success') {
         await refreshStructure(props.connection.uid);
         const name = localSequence.value.name;

         if (isNew.value) {
            newTab({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: name,
               elementType: 'sequence',
               type: 'sequence-props'
            });
            removeTab({ uid: props.connection.uid, tab: props.tab.uid });
         }
         else if (originalSequence.value.name !== name) {
            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: originalSequence.value.name,
               elementNewName: name,
               elementType: 'sequence'
            });
         }
         else
            await getSequenceData();

         changeBreadcrumbs({ schema: props.schema, sequence: name });
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isSaving.value = false;
};

const clearChanges = () => {
   localSequence.value = JSON.parse(JSON.stringify(originalSequence.value));
};

useFillHeight(editorBody, height => {
   bodyHeight.value = height;
});

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen && isChanged.value)
      saveChanges();
};

watch(() => props.sequence, async () => {
   if (props.isVisible && props.sequence && lastSequence.value !== props.sequence)
      await getSequenceData();
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, sequence: props.sequence });
});

watch(() => props.isVisible, async (val) => {
   if (val) {
      if (!isNew.value && lastSequence.value !== props.sequence)
         await getSequenceData();
   }
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

onMounted(async () => {
   await getSequenceData();
   await nextTick();

   if (props.isActive)
      changeBreadcrumbs({ schema: props.schema, sequence: props.sequence });

   ipcRenderer.on('save-content', saveContentListener);

   if (isNew.value)
      setTimeout(() => firstInput.value?.focus(), 100);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});
</script>

<style lang="scss" scoped>
.sequence-body {
  overflow: auto;
  padding-bottom: 1rem;
}
</style>
