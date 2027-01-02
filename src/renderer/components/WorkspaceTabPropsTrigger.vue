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
            </div>
         </BaseToolbar>
      </div>
      <div class="px-2">
         <div
            class="columns"
            :class="{'unreadable-fields': originalTrigger?.isUnreadable}"
            :inert="originalTrigger?.isUnreadable"
         >
            <div class="column col-auto">
               <div class="form-group">
                  <label class="form-label">{{ t('general.name') }}</label>
                  <input
                     v-model="localTrigger.name"
                     class="form-input"
                     :class="{'is-changed': isMarked('name')}"
                     type="text"
                  >
               </div>
            </div>
            <div v-if="customizations.definer" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">{{ t('database.definer') }}</label>
                  <BaseSelect
                     v-model="localTrigger.definer"
                     :options="users"
                     :option-label="(user: any) => user.value === '' ? t('database.currentUser') : `${user.name}@${user.host}`"
                     :option-track-by="(user: any) => user.value === '' ? '' : `\`${user.name}\`@\`${user.host}\``"
                     class="form-select"
                     :class="{'is-changed': isMarked('definer')}"
                  />
               </div>
            </div>
            <div v-if="originalTrigger?.databaseEvent" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">{{ t('database.event') }}</label>
                  <input
                     :value="originalTrigger.databaseEvent"
                     class="form-input"
                     type="text"
                     readonly
                  >
               </div>
            </div>
            <fieldset
               v-else
               class="column columns mb-0"
               :disabled="customizations.triggerOnlyRename"
            >
               <div class="column col-auto">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.table') }}</label>
                     <BaseSelect
                        v-model="localTrigger.table"
                        :options="schemaTables"
                        :loading="isLoadingSchemaTables"
                        option-label="name"
                        option-track-by="name"
                        class="form-select"
                        :class="{'is-changed': isMarked('table')}"
                     />
                  </div>
               </div>
               <div class="column col-auto">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.event') }}</label>
                     <div class="input-group">
                        <BaseSelect
                           v-model="localTrigger.activation"
                           :options="customizations.triggerActivations"
                           class="form-select"
                           :class="{'is-changed': isMarked('activation')}"
                        />
                        <BaseSelect
                           v-if="!customizations.triggerMultipleEvents"
                           v-model="localTrigger.event"
                           :options="Object.keys(localEvents)"
                           class="form-select"
                           :class="{'is-changed': isMarked('event')}"
                        />

                        <div v-if="customizations.triggerMultipleEvents" class="px-4">
                           <label
                              v-for="event in (Object.keys(localEvents) as ('INSERT' | 'UPDATE' | 'DELETE')[])"
                              :key="event"
                              class="form-checkbox form-inline"
                              :class="{'is-changed': isEventMarked(event)}"
                              @change.prevent="changeEvents(event)"
                           >
                              <input :checked="localEvents[event]" type="checkbox"><i class="form-icon" /> {{ event }}
                           </label>
                        </div>
                     </div>
                  </div>
               </div>
            </fieldset>
         </div>
      </div>
      <div class="workspace-query-results column col-12 mt-2 p-relative">
         <BaseLoader v-if="isLoading" />
         <label class="form-label ml-2">{{ t('database.triggerStatement') }}</label>
         <WorkspaceUnreadableCode v-if="originalTrigger?.isUnreadable" />
         <QueryEditor
            v-show="isVisible && !originalTrigger?.isUnreadable"
            ref="queryEditor"
            v-model="localTrigger.sql"
            :original="originalTrigger?.sql ?? null"
            bordered
            formattable
            :workspace="workspace"
            :schema="schema"
            :height="editorHeight"
         />
      </div>
   </div>
</template>

<script setup lang="ts">
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import QueryEditor from '@/components/QueryEditor.vue';
import WorkspaceUnreadableCode from '@/components/WorkspaceUnreadableCode.vue';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import { useSchemaTables } from '@/composables/useSchemaTables';
import Triggers from '@/ipc-api/Triggers';
import { EditorApi } from '@/libs/editorApi';
import { isCurrentTabLoad, isTabChanged } from '@/libs/tabGroups';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

type TriggerEventName = 'INSERT' | 'UPDATE' | 'DELETE'

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   connection: Object,
   trigger: String,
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
const lastTrigger = ref(null);
const isLoading = ref(false);
const hasLoaded = ref(false);
const isSaving = ref(false);
const originalTrigger = ref(null);
const localTrigger = ref(null);
const editorHeight = ref(300);
const localEvents = ref({ INSERT: false, UPDATE: false, DELETE: false });
let loadRequestId = 0;

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const customizations = computed(() => {
   return workspace.value.customizations;
});

const isChanged = computed(() => {
   return isTabChanged(hasLoaded.value, originalTrigger.value, localTrigger.value);
});
const { isMarked } = useFieldMarks(originalTrigger, localTrigger, () => hasLoaded.value);
/** An event of the trigger, among more than one */
const isEventMarked = (event: TriggerEventName) => isMarked('event') && !!originalTrigger.value.event?.includes(event) !== localEvents.value[event];

const isDefinerInUsers = computed(() => {
   return originalTrigger.value ? workspace.value.users.some(user => originalTrigger.value.definer === `\`${user.name}\`@\`${user.host}\``) : true;
});

const { tables: schemaTables, isLoading: isLoadingSchemaTables } = useSchemaTables(() => props.connection.uid, () => props.schema);

const users = computed(() => {
   const users = [{ value: '' }, ...workspace.value.users];
   if (!isDefinerInUsers.value) {
      const [name, host] = originalTrigger.value.definer.replaceAll('`', '').split('@');
      users.unshift({ name, host });
   }

   return users;
});

const getTriggerData = async () => {
   const requestId = ++loadRequestId;
   if (!props.trigger) {
      hasLoaded.value = false;
      isLoading.value = false;
      return;
   }

   hasLoaded.value = false;
   Object.keys(localEvents.value).forEach((event: TriggerEventName) => {
      localEvents.value[event] = false;
   });

   localTrigger.value = { sql: '' };
   isLoading.value = true;
   lastTrigger.value = props.trigger;

   const params = {
      uid: props.connection.uid,
      schema: props.schema,
      trigger: props.trigger
   };
   const isCurrentRequest = () => isCurrentTabLoad(
      requestId,
      loadRequestId,
      params.schema,
      props.schema,
      params.trigger,
      props.trigger
   );

   try {
      const { status, response } = await Triggers.getTriggerInformations(params);
      if (!isCurrentRequest()) return;

      if (status === 'success') {
         originalTrigger.value = response;
         localTrigger.value = JSON.parse(JSON.stringify(originalTrigger.value));
         hasLoaded.value = true;

         if (customizations.value.triggerMultipleEvents) {
            originalTrigger.value.event?.forEach((event: TriggerEventName) => {
               localEvents.value[event] = true;
            });
         }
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

const changeEvents = (event: TriggerEventName) => {
   if (customizations.value.triggerMultipleEvents) {
      localEvents.value[event] = !localEvents.value[event];
      localTrigger.value.event = [];
      for (const key in localEvents.value) {
         if (localEvents.value[key as TriggerEventName])
            localTrigger.value.event.push(key);
      }
   }
};

const saveChanges = async () => {
   if (isSaving.value) return;
   isSaving.value = true;
   const params = {
      uid: props.connection.uid,
      trigger: {
         ...localTrigger.value,
         schema: props.schema,
         oldName: originalTrigger.value.name
      }
   };

   try {
      const { status, response } = await Triggers.alterTrigger(params);

      if (status === 'success') {
         await refreshStructure(props.connection.uid);

         if (originalTrigger.value.name !== localTrigger.value.name) {
            const triggerName = customizations.value.triggerTableInName ? `${localTrigger.value.table}.${localTrigger.value.name}` : localTrigger.value.name;
            const triggerOldName = customizations.value.triggerTableInName ? `${originalTrigger.value.table}.${originalTrigger.value.name}` : originalTrigger.value.name;

            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: triggerOldName,
               elementNewName: triggerName,
               elementType: 'trigger'
            });

            changeBreadcrumbs({ schema: props.schema, trigger: triggerName });
         }
         else
            getTriggerData();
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
   localTrigger.value = JSON.parse(JSON.stringify(originalTrigger.value));
   queryEditor.value.setValue(localTrigger.value.sql);

   Object.keys(localEvents.value).forEach((event: TriggerEventName) => {
      localEvents.value[event] = false;
   });

   if (customizations.value.triggerMultipleEvents) {
      originalTrigger.value.event?.forEach((event: TriggerEventName) => {
         localEvents.value[event] = true;
      });
   }
};

const { refresh: resizeQueryEditor } = useFillHeight(queryEditor, height => {
   editorHeight.value = height;
   queryEditor.value?.resize();
});

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen && isChanged.value)
      saveChanges();
};

watch(() => props.schema, async () => {
   if (props.isVisible) {
      await getTriggerData();
      queryEditor.value.setValue(localTrigger.value.sql);
      lastTrigger.value = props.trigger;
   }
});

watch(() => props.trigger, async () => {
   if (props.isVisible) {
      await getTriggerData();
      queryEditor.value.setValue(localTrigger.value.sql);
      lastTrigger.value = props.trigger;
   }
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, trigger: props.trigger });
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

(async () => {
   await getTriggerData();
   queryEditor.value.setValue(localTrigger.value.sql);
})();

onMounted(() => {
   ipcRenderer.on('save-content', saveContentListener);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});
</script>
