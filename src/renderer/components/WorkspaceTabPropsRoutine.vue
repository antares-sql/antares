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
               <BaseToolbarOverflow>
                  <button
                     class="btn btn-dark btn-sm"
                     :disabled="!hasLoaded || isChanged"
                     :title="t('general.run')"
                     @click="runRoutineCheck"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="play"
                        :size="24"
                     />
                     <span>{{ t('general.run') }}</span>
                  </button>
                  <button
                     class="btn btn-dark btn-sm"
                     :class="{ badge: isMarked('parameters') }"
                     :title="windowTitle(t('database.parameters'), isMarked('parameters'))"
                     :disabled="originalRoutine?.isUnreadable"
                     @click="showParamsModal"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="dots"
                        :size="24"
                     />
                     <span>{{ t('database.parameters') }}</span>
                  </button>
               </BaseToolbarOverflow>
            </div>
         </BaseToolbar>
      </div>
      <div class="container">
         <div
            class="columns"
            :class="{'unreadable-fields': originalRoutine?.isUnreadable}"
            :inert="originalRoutine?.isUnreadable"
         >
            <div class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('general.name') }}
                  </label>
                  <input
                     ref="firstInput"
                     v-model="localRoutine.name"
                     class="form-input"
                     :class="{'is-error': !isTableNameValid, 'is-changed': isMarked('name')}"
                     type="text"
                  >
               </div>
            </div>
            <div v-if="customizations.languages" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('application.language') }}
                  </label>
                  <BaseSelect
                     v-model="localRoutine.language"
                     :options="customizations.languages"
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
                     v-model="localRoutine.definer"
                     :options="[{value: '', name: t('database.currentUser')}, ...workspace.users]"
                     :option-label="(user: any) => user.value === '' ? user.name : `${user.name}@${user.host}`"
                     :option-track-by="(user: any) => user.value === '' ? '' : `\`${user.name}\`@\`${user.host}\``"
                     class="form-select"
                     :class="{'is-changed': isMarked('definer')}"
                  />
               </div>
            </div>
            <div v-if="customizations.comment" class="column">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.comment') }}
                  </label>
                  <input
                     v-model="localRoutine.comment"
                     class="form-input"
                     :class="{'is-changed': isMarked('comment')}"
                     type="text"
                  >
               </div>
            </div>
            <div v-if="customizations.routineSecurity" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.sqlSecurity') }}
                  </label>
                  <BaseSelect
                     v-model="localRoutine.security"
                     :options="customizations.routineSecurityValues"
                     :option-label="(value: string) => value || t('database.default')"
                     class="form-select"
                     :class="{'is-changed': isMarked('security')}"
                  />
               </div>
            </div>
            <div v-if="customizations.procedureDataAccess" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.dataAccess') }}
                  </label>
                  <BaseSelect
                     v-model="localRoutine.dataAccess"
                     :options="['CONTAINS SQL', 'NO SQL', 'READS SQL DATA', 'MODIFIES SQL DATA']"
                     class="form-select"
                     :class="{'is-changed': isMarked('dataAccess')}"
                  />
               </div>
            </div>
            <div v-if="customizations.procedureDeterministic" class="column col-auto">
               <div class="form-group">
                  <label class="form-label d-invisible">.</label>
                  <label class="form-checkbox form-inline" :class="{'is-changed': isMarked('deterministic')}">
                     <input v-model="localRoutine.deterministic" type="checkbox"><i class="form-icon" /> {{ t('database.deterministic') }}
                  </label>
               </div>
            </div>
         </div>
      </div>
      <div class="workspace-query-results column col-12 mt-2 p-relative">
         <BaseLoader v-if="isLoading" />
         <label class="form-label ml-2">{{ t('database.routineBody') }}</label>
         <WorkspaceUnreadableCode v-if="originalRoutine?.isUnreadable" />
         <QueryEditor
            v-show="isVisible && !originalRoutine?.isUnreadable"
            ref="queryEditor"
            v-model="localRoutine.sql"
            :original="originalRoutine?.sql ?? null"
            bordered
            formattable
            :workspace="workspace"
            :schema="schema"
            :height="editorHeight"
         />
      </div>
      <WorkspaceTabPropsRoutineParamsModal
         v-if="isParamsModal"
         :local-parameters="localRoutine.parameters"
         :saved-parameters="originalRoutine?.parameters"
         :workspace="workspace"
         :routine="localRoutine.name"
         @hide="hideParamsModal"
         @parameters-update="parametersUpdate"
      />
      <ModalAskParameters
         v-if="isAskingParameters"
         :local-routine="localRoutine"
         is-procedure
         :client="workspace.client"
         @confirm="runRoutine"
         @close="hideAskParamsModal"
      />
   </div>
</template>

<script setup lang="ts">
import { AlterRoutineParams, FunctionParam, RoutineInfos, SavedRoutine } from 'common/interfaces/antares';
import { buildProcedureRun, callParameters, isAskedParameter } from 'common/libs/routineCalls';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { Component, computed, onBeforeUnmount, onMounted, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import BaseToolbarOverflow from '@/components/BaseToolbarOverflow.vue';
import ModalAskParameters from '@/components/ModalAskParameters.vue';
import QueryEditor from '@/components/QueryEditor.vue';
import WorkspaceTabPropsRoutineParamsModal from '@/components/WorkspaceTabPropsRoutineParamsModal.vue';
import WorkspaceUnreadableCode from '@/components/WorkspaceUnreadableCode.vue';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import Routines from '@/ipc-api/Routines';
import { EditorApi } from '@/libs/editorApi';
import { isCurrentTabLoad, isTabChanged } from '@/libs/tabGroups';
import { routineName } from '@/libs/tabLabel';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   connection: Object,
   routine: String,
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
   newTab,
   changeBreadcrumbs,
   setUnsavedChanges
} = workspacesStore;

const queryEditor: Ref<Component & EditorApi & { $el: HTMLElement }> = ref(null);
const firstInput: Ref<HTMLInputElement> = ref(null);
const isLoading = ref(false);
const hasLoaded = ref(false);
const isSaving = ref(false);
const isParamsModal = ref(false);
const isAskingParameters = ref(false);
const originalRoutine: Ref<RoutineInfos> = ref(null);
const localRoutine: Ref<RoutineInfos> = ref(null);
const lastRoutine = ref(null);
const sqlProxy = ref('');
const editorHeight = ref(300);
let loadRequestId = 0;

/** Which one is shown: it changes also among the ones with the same name */
const shownRoutine = computed(() => routineName(props.routine, props.overload));

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const customizations = computed(() => {
   return workspace.value.customizations;
});

const isChanged = computed(() => {
   return isTabChanged(hasLoaded.value, originalRoutine.value, localRoutine.value);
});
const { isMarked, windowTitle } = useFieldMarks(originalRoutine, localRoutine, () => hasLoaded.value);

const isTableNameValid = computed(() => {
   return localRoutine.value.name !== '';
});

const getRoutineData = async () => {
   const requestId = ++loadRequestId;
   if (!props.routine) {
      hasLoaded.value = false;
      isLoading.value = false;
      return;
   }

   hasLoaded.value = false;
   localRoutine.value = { name: '', sql: '', definer: null };
   isLoading.value = true;
   lastRoutine.value = shownRoutine.value;

   const params = {
      uid: props.connection.uid,
      schema: props.schema,
      routine: props.routine,
      overload: props.overload
   };
   const isCurrentRequest = () => isCurrentTabLoad(
      requestId,
      loadRequestId,
      params.schema,
      props.schema,
      routineName(params.routine, params.overload),
      shownRoutine.value
   );

   try {
      const { status, response } = await Routines.getRoutineInformations(params);
      if (!isCurrentRequest()) return;

      if (status === 'success') {
         originalRoutine.value = response;

         originalRoutine.value.parameters = [...originalRoutine.value.parameters.map(param => {
            param._antares_id = uidGen();
            return param;
         })];

         localRoutine.value = JSON.parse(JSON.stringify(originalRoutine.value));
         sqlProxy.value = localRoutine.value.sql;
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
      uid: props.connection.uid as string,
      routine: {
         ...localRoutine.value,
         schema: props.schema,
         oldName: originalRoutine.value.name
      } as AlterRoutineParams
   };

   try {
      const { status, response } = await Routines.alterRoutine(params);

      if (status === 'success') {
         const oldName = originalRoutine.value.name;

         await refreshStructure(props.connection.uid);

         const overload = (response as SavedRoutine).overload;

         // With other parameters, or another name, it's found in another way: the tab reads it again
         if (oldName !== localRoutine.value.name || overload !== props.overload) {
            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: oldName,
               elementNewName: localRoutine.value.name,
               elementType: 'routine',
               overload: props.overload,
               newOverload: overload
            });

            changeBreadcrumbs({ schema: props.schema, routine: localRoutine.value.name, overload });
         }
         else
            getRoutineData();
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
   localRoutine.value = JSON.parse(JSON.stringify(originalRoutine.value));
   queryEditor.value.setValue(localRoutine.value.sql);
};

const { refresh: resizeQueryEditor } = useFillHeight(queryEditor, height => {
   editorHeight.value = height;
   queryEditor.value?.resize();
});

const parametersUpdate = (parameters: FunctionParam[]) => {
   localRoutine.value = { ...localRoutine.value, parameters };
};

const argumentsOf = (routine: RoutineInfos) => callParameters(props.connection.client, routine.parameters, true);

const runRoutineCheck = () => {
   if (argumentsOf(localRoutine.value).some(parameter => isAskedParameter(props.connection.client, parameter)))
      showAskParamsModal();
   else
      runRoutine();
};

/** `values`: the ones of the window, in the order of the arguments */
const runRoutine = (values: string[] = []) => {
   const sql = buildProcedureRun(props.connection.client, originalRoutine.value.name, argumentsOf(localRoutine.value), values, props.schema);

   newTab({ uid: props.connection.uid, content: sql, type: 'query', schema: props.schema, autorun: true });
};

const showParamsModal = () => {
   isParamsModal.value = true;
};

const hideParamsModal = () => {
   isParamsModal.value = false;
};

const showAskParamsModal = () => {
   isAskingParameters.value = true;
};

const hideAskParamsModal = () => {
   isAskingParameters.value = false;
};

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen && isChanged.value)
      saveChanges();
};

watch(() => props.schema, async () => {
   if (props.isVisible) {
      await getRoutineData();
      queryEditor.value.setValue(localRoutine.value.sql);
      lastRoutine.value = shownRoutine.value;
   }
});

watch(shownRoutine, async () => {
   if (props.isVisible) {
      await getRoutineData();
      queryEditor.value.setValue(localRoutine.value.sql);
      lastRoutine.value = shownRoutine.value;
   }
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, routine: props.routine, overload: props.overload });
});

watch(() => props.isVisible, async (val) => {
   if (val) {
      setTimeout(() => {
         resizeQueryEditor();
      }, 200);

      if (lastRoutine.value !== shownRoutine.value)
         getRoutineData();
   }
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

(async () => {
   await getRoutineData();
   queryEditor.value.setValue(localRoutine.value.sql);
})();

onMounted(() => {
   ipcRenderer.on('save-content', saveContentListener);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});

</script>
