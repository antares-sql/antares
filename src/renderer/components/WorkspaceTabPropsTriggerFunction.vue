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
      <div class="container">
         <div class="columns">
            <div v-if="customizations.triggerFunctionlanguages" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('application.language') }}
                  </label>
                  <BaseSelect
                     v-model="localFunction.language"
                     :options="customizations.triggerFunctionlanguages"
                     class="form-select"
                     :class="{'is-changed': isMarked('language')}"
                  />
               </div>
            </div>
            <div v-if="customizations.definer" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.definer') }}
                  </label>
                  <BaseSelect
                     v-model="localFunction.definer"
                     :options="workspace.users"
                     :option-label="(user: any) => user.value === '' ? t('database.currentUser') : `${user.name}@${user.host}`"
                     :option-track-by="(user: any) => user.value === '' ? '' : `\`${user.name}\`@\`${user.host}\``"
                     class="form-select"
                     :class="{'is-changed': isMarked('definer')}"
                  />
               </div>
            </div>
            <div v-if="customizations.comment" class="form-group">
               <label class="form-label">
                  {{ t('database.comment') }}
               </label>
               <input
                  v-model="localFunction.comment"
                  class="form-input"
                  :class="{'is-changed': isMarked('comment')}"
                  type="text"
               >
            </div>
         </div>
      </div>
      <div class="workspace-query-results column col-12 mt-2 p-relative">
         <BaseLoader v-if="isLoading" />
         <label class="form-label ml-2">{{ t('database.functionBody') }}</label>
         <QueryEditor
            v-show="isVisible"
            ref="queryEditor"
            v-model="localFunction.sql"
            :original="originalFunction?.sql ?? null"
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
import { AlterFunctionParams, SavedRoutine, TriggerFunctionInfos } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import QueryEditor from '@/components/QueryEditor.vue';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import Functions from '@/ipc-api/Functions';
import { EditorApi } from '@/libs/editorApi';
import { isCurrentTabLoad, isTabChanged } from '@/libs/tabGroups';
import { routineName } from '@/libs/tabLabel';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   connection: Object,
   function: String,
   /** Types of the parameters, if others have the same name */
   overload: String,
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
const originalFunction: Ref<TriggerFunctionInfos> = ref(null);
const localFunction: Ref<TriggerFunctionInfos> = ref(null);
const lastFunction = ref(null);
const sqlProxy = ref('');
const editorHeight = ref(300);
const hasLoaded = ref(false);
let loadRequestId = 0;

/** Which one is shown: it changes also among the ones with the same name */
const shownRoutine = computed(() => routineName(props.function, props.overload));

const workspace = computed(() => getWorkspace(props.connection.uid));
const customizations = computed(() => workspace.value.customizations);
const isChanged = computed(() => isTabChanged(hasLoaded.value, originalFunction.value, localFunction.value));
const { isMarked } = useFieldMarks(originalFunction, localFunction, () => hasLoaded.value);

const getFunctionData = async () => {
   const requestId = ++loadRequestId;
   if (!props.function) {
      hasLoaded.value = false;
      isLoading.value = false;
      return;
   }

   hasLoaded.value = false;
   isLoading.value = true;
   localFunction.value = { name: '', sql: '', type: '', definer: null };
   lastFunction.value = shownRoutine.value;

   const params = {
      uid: props.connection.uid,
      schema: props.schema,
      func: props.function,
      overload: props.overload
   };
   const isCurrentRequest = () => isCurrentTabLoad(
      requestId,
      loadRequestId,
      params.schema,
      props.schema,
      routineName(params.func, params.overload),
      shownRoutine.value
   );

   try {
      const { status, response } = await Functions.getFunctionInformations(params);
      if (!isCurrentRequest()) return;

      if (status === 'success') {
         originalFunction.value = response;

         localFunction.value = JSON.parse(JSON.stringify(originalFunction.value));
         sqlProxy.value = localFunction.value.sql;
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
      func: {
         ...localFunction.value,
         schema: props.schema,
         oldName: originalFunction.value.name
      } as AlterFunctionParams
   };

   try {
      const { status, response } = await Functions.alterTriggerFunction(params);

      if (status === 'success') {
         const oldName = originalFunction.value.name;

         await refreshStructure(props.connection.uid);

         const overload = (response as SavedRoutine).overload;

         // With other parameters, or another name, it's found in another way: the tab reads it again
         if (oldName !== localFunction.value.name || overload !== props.overload) {
            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: oldName,
               elementNewName: localFunction.value.name,
               elementType: 'triggerFunction',
               overload: props.overload,
               newOverload: overload
            });

            changeBreadcrumbs({ schema: props.schema, triggerFunction: localFunction.value.name, overload });
         }
         else
            getFunctionData();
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
   localFunction.value = JSON.parse(JSON.stringify(originalFunction.value));
   queryEditor.value.setValue(localFunction.value.sql);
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
      await getFunctionData();
      queryEditor.value.setValue(localFunction.value.sql);
      lastFunction.value = shownRoutine.value;
   }
});

watch(shownRoutine, async () => {
   if (props.isVisible) {
      await getFunctionData();
      queryEditor.value.setValue(localFunction.value.sql);
      lastFunction.value = shownRoutine.value;
   }
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, triggerFunction: props.function, overload: props.overload });
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

(async () => {
   await getFunctionData();
   queryEditor.value.setValue(localFunction.value.sql);
})();

onMounted(() => {
   ipcRenderer.on('save-content', saveContentListener);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});
</script>
