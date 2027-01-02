<template>
   <div v-show="isVisible" class="workspace-query-tab column col-12 columns col-gapless">
      <div class="workspace-query-runner column col-12">
         <BaseToolbar class="workspace-query-runner-footer">
            <div class="workspace-query-buttons">
               <button
                  class="btn btn-primary btn-sm"
                  :disabled="!isChanged"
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

               <div class="divider-vert py-3" />
               <button
                  class="btn btn-dark btn-sm"
                  :class="{ badge: isTimingChanged }"
                  :title="windowTitle(t('database.timing'), isTimingChanged)"
                  @click="showTimingModal"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="timer"
                     :size="24"
                  />
                  <span>{{ t('database.timing') }}</span>
               </button>
            </div>
         </BaseToolbar>
      </div>
      <div class="container">
         <div class="columns">
            <div class="column col-auto">
               <div class="form-group">
                  <label class="form-label">{{ t('general.name') }}</label>
                  <input
                     v-model="localScheduler.name"
                     class="form-input"
                     :class="{'is-changed': isMarked('name')}"
                     type="text"
                  >
               </div>
            </div>
            <div class="column col-auto">
               <div class="form-group">
                  <label class="form-label">{{ t('database.definer') }}</label>
                  <BaseSelect
                     v-model="localScheduler.definer"
                     :options="users"
                     :option-label="(user: any) => user.value === '' ? t('database.currentUser') : `${user.name}@${user.host}`"
                     :option-track-by="(user: any) => user.value === '' ? '' : `\`${user.name}\`@\`${user.host}\``"
                     class="form-select"
                     :class="{'is-changed': isMarked('definer')}"
                  />
               </div>
            </div>
            <div class="column">
               <div class="form-group">
                  <label class="form-label">{{ t('database.comment') }}</label>
                  <input
                     v-model="localScheduler.comment"
                     class="form-input"
                     :class="{'is-changed': isMarked('comment')}"
                     type="text"
                  >
               </div>
            </div>
            <div class="column">
               <div class="form-group">
                  <label class="form-label mr-2">{{ t('database.state') }}</label>
                  <label class="form-radio form-inline" :class="{'is-changed': localScheduler.state === 'ENABLE' && isMarked('state')}">
                     <input
                        v-model="localScheduler.state"
                        type="radio"
                        name="state"
                        value="ENABLE"
                     ><i class="form-icon" /> ENABLE
                  </label>
                  <label class="form-radio form-inline" :class="{'is-changed': localScheduler.state === 'DISABLE' && isMarked('state')}">
                     <input
                        v-model="localScheduler.state"
                        type="radio"
                        name="state"
                        value="DISABLE"
                     ><i class="form-icon" /> DISABLE
                  </label>
                  <label class="form-radio form-inline" :class="{'is-changed': localScheduler.state === 'DISABLE ON SLAVE' && isMarked('state')}">
                     <input
                        v-model="localScheduler.state"
                        type="radio"
                        name="state"
                        value="DISABLE ON SLAVE"
                     ><i class="form-icon" /> DISABLE ON SLAVE
                  </label>
               </div>
            </div>
         </div>
      </div>
      <div class="workspace-query-results column col-12 mt-2 p-relative">
         <BaseLoader v-if="isLoading" />
         <label class="form-label ml-2">{{ t('database.schedulerBody') }}</label>
         <QueryEditor
            v-show="isVisible"
            ref="queryEditor"
            v-model="localScheduler.sql"
            :original="originalScheduler?.sql ?? null"
            bordered
            formattable
            :workspace="workspace"
            :schema="schema"
            :height="editorHeight"
         />
      </div>
      <WorkspaceTabPropsSchedulerTimingModal
         v-if="isTimingModal"
         :local-options="localScheduler"
         :workspace="workspace"
         @hide="hideTimingModal"
         @options-update="timingUpdate"
      />
   </div>
</template>
<script setup lang="ts">
import { AlterEventParams, EventInfos } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import QueryEditor from '@/components/QueryEditor.vue';
import WorkspaceTabPropsSchedulerTimingModal from '@/components/WorkspaceTabPropsSchedulerTimingModal.vue';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import Schedulers from '@/ipc-api/Schedulers';
import { EditorApi } from '@/libs/editorApi';
import { isCurrentTabLoad, isTabChanged } from '@/libs/tabGroups';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   connection: Object,
   scheduler: String,
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean,
   schema: String
});

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();

const {
   getWorkspace,
   refreshStructure,
   renameTabs,
   changeBreadcrumbs,
   setUnsavedChanges
} = workspacesStore;

const queryEditor: Ref<Component & EditorApi & { $el: HTMLElement }> = ref(null);
const isLoading = ref(false);
const isSaving = ref(false);
const isTimingModal = ref(false);
const hasLoaded = ref(false);
const originalScheduler: Ref<EventInfos> = ref(null);
const localScheduler: Ref<EventInfos> = ref({} as EventInfos);
const lastScheduler = ref(null);
const sqlProxy = ref('');
const editorHeight = ref(300);
let loadRequestId = 0;

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const isChanged = computed(() => {
   return isTabChanged(hasLoaded.value, originalScheduler.value, localScheduler.value);
});
const { isMarked, windowTitle } = useFieldMarks(originalScheduler, localScheduler, () => hasLoaded.value);
const isTimingChanged = computed(() => isMarked('execution', 'every', 'starts', 'ends', 'at', 'preserve'));

const isDefinerInUsers = computed(() => {
   return originalScheduler.value ? workspace.value.users.some(user => originalScheduler.value.definer === `\`${user.name}\`@\`${user.host}\``) : true;
});

const users = computed(() => {
   const users = [{ value: '' }, ...workspace.value.users];
   if (!isDefinerInUsers.value) {
      const [name, host] = originalScheduler.value.definer.replaceAll('`', '').split('@');
      users.unshift({ name, host });
   }

   return users;
});

const getSchedulerData = async () => {
   const requestId = ++loadRequestId;
   if (!props.scheduler) {
      hasLoaded.value = false;
      isLoading.value = false;
      return;
   }

   hasLoaded.value = false;
   isLoading.value = true;
   lastScheduler.value = props.scheduler;

   const params = {
      uid: props.connection.uid,
      schema: props.schema,
      scheduler: props.scheduler
   };
   const isCurrentRequest = () => isCurrentTabLoad(
      requestId,
      loadRequestId,
      params.schema,
      props.schema,
      params.scheduler,
      props.scheduler
   );

   try {
      const { status, response } = await Schedulers.getSchedulerInformations(params);
      if (!isCurrentRequest()) return;

      if (status === 'success') {
         originalScheduler.value = response;
         localScheduler.value = JSON.parse(JSON.stringify(originalScheduler.value));
         sqlProxy.value = localScheduler.value.sql;
         hasLoaded.value = true;
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      if (!isCurrentRequest()) return;
      addNotification({ status: 'error', message: err.stack });
   }

   resizeQueryEditor();
   isLoading.value = false;
};

const saveChanges = async () => {
   if (isSaving.value) return;
   isSaving.value = true;
   const params = {
      uid: props.connection.uid,
      scheduler: {
         ...localScheduler.value,
         schema: props.schema,
         oldName: originalScheduler.value.name
      } as AlterEventParams
   };

   try {
      const { status, response } = await Schedulers.alterScheduler(params);

      if (status === 'success') {
         const oldName = originalScheduler.value.name;

         await refreshStructure(props.connection.uid);

         if (oldName !== localScheduler.value.name) {
            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: oldName,
               elementNewName: localScheduler.value.name,
               elementType: 'scheduler'
            });

            changeBreadcrumbs({ schema: props.schema, scheduler: localScheduler.value.name });
         }
         else
            getSchedulerData();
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
   localScheduler.value = JSON.parse(JSON.stringify(originalScheduler.value));
   queryEditor.value.setValue(localScheduler.value.sql);
};

const { refresh: resizeQueryEditor } = useFillHeight(queryEditor, height => {
   editorHeight.value = height;
   queryEditor.value?.resize();
});

const showTimingModal = () => {
   isTimingModal.value = true;
};

const hideTimingModal = () => {
   isTimingModal.value = false;
};

const timingUpdate = (options: EventInfos) => {
   localScheduler.value = options;
};

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen && isChanged.value)
      saveChanges();
};

watch(() => props.schema, async () => {
   if (props.isVisible) {
      await getSchedulerData();
      queryEditor.value.setValue(localScheduler.value.sql);
      lastScheduler.value = props.scheduler;
   }
});

watch(() => props.scheduler, async () => {
   if (props.isVisible) {
      await getSchedulerData();
      queryEditor.value.setValue(localScheduler.value.sql);
      lastScheduler.value = props.scheduler;
   }
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, scheduler: props.scheduler });
});

watch(() => props.isVisible, async (val) => {
   if (val) {
      setTimeout(() => {
         resizeQueryEditor();
      }, 200);

      if (lastScheduler.value !== props.scheduler)
         getSchedulerData();
   }
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

(async () => {
   await getSchedulerData();
   queryEditor.value.setValue(localScheduler.value.sql);
})();

onMounted(() => {
   ipcRenderer.on('save-content', saveContentListener);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});

</script>
