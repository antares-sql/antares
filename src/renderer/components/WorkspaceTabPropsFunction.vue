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
                     @click="runFunctionCheck"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="play"
                        :size="24"
                     />
                     <span>{{ t('general.run') }}</span>
                  </button>
                  <button
                     v-if="!customizations.functionHeaderInSql"
                     class="btn btn-dark btn-sm"
                     :class="{ badge: isMarked('parameters') }"
                     :title="windowTitle(t('database.parameters'), isMarked('parameters'))"
                     :disabled="originalFunction?.isUnreadable"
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
            :class="{'unreadable-fields': originalFunction?.isUnreadable}"
            :inert="originalFunction?.isUnreadable"
         >
            <div class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('general.name') }}
                  </label>
                  <input
                     ref="firstInput"
                     v-model="localFunction.name"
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
                     v-model="localFunction.language"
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
                     v-model="localFunction.definer"
                     :options="[{value: '', name:t('database.currentUser')}, ...workspace.users]"
                     :option-label="(user: any) => user.value === '' ? user.name : `${user.name}@${user.host}`"
                     :option-track-by="(user: any) => user.value === '' ? '' : `\`${user.name}\`@\`${user.host}\``"
                     class="form-select"
                     :class="{'is-changed': isMarked('definer')}"
                  />
               </div>
            </div>
            <div v-if="!customizations.functionHeaderInSql" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.returns') }}
                  </label>
                  <div class="input-group">
                     <BaseSelect
                        v-model="localFunction.returns"
                        class="form-select text-uppercase"
                        :class="{'is-changed': isMarked('returns')}"
                        :options="returnsOptions"
                        group-label="group"
                        group-values="types"
                        option-label="name"
                        option-track-by="name"
                        style="max-width: 150px;"
                     />
                     <input
                        v-if="customizations.parametersLength"
                        v-model="localFunction.returnsLength"
                        style="max-width: 150px;"
                        class="form-input"
                        :class="{'is-changed': isMarked('returnsLength')}"
                        type="text"
                        :placeholder="t('database.length')"
                     >
                  </div>
               </div>
            </div>
            <div v-if="customizations.comment" class="column">
               <div class="form-group">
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
            <div v-if="customizations.routineSecurity" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.sqlSecurity') }}
                  </label>
                  <BaseSelect
                     v-model="localFunction.security"
                     :options="customizations.routineSecurityValues"
                     :option-label="(value: string) => value || t('database.default')"
                     class="form-select"
                     :class="{'is-changed': isMarked('security')}"
                  />
               </div>
            </div>
            <div v-if="customizations.functionDataAccess" class="column col-auto">
               <div class="form-group">
                  <label class="form-label">
                     {{ t('database.dataAccess') }}
                  </label>
                  <BaseSelect
                     v-model="localFunction.dataAccess"
                     :options="['CONTAINS SQL', 'NO SQL', 'READS SQL DATA', 'MODIFIES SQL DATA']"
                     class="form-select"
                     :class="{'is-changed': isMarked('dataAccess')}"
                  />
               </div>
            </div>
            <div v-if="customizations.functionDeterministic" class="column col-auto">
               <div class="form-group">
                  <label class="form-label d-invisible">.</label>
                  <label class="form-checkbox form-inline" :class="{'is-changed': isMarked('deterministic')}">
                     <input v-model="localFunction.deterministic" type="checkbox"><i class="form-icon" /> {{ t('database.deterministic') }}
                  </label>
               </div>
            </div>
         </div>
      </div>
      <div class="workspace-query-results column col-12 mt-2 p-relative">
         <BaseLoader v-if="isLoading" />
         <label class="form-label ml-2">
            {{ t(functionTermKey('database.functionBody', customizations)) }}
            <small v-if="customizations.functionHeaderInSql" class="text-gray ml-2">{{ t('database.macroDefinitionInfo') }}</small>
         </label>
         <WorkspaceUnreadableCode v-if="originalFunction?.isUnreadable" />
         <QueryEditor
            v-show="isVisible && !originalFunction?.isUnreadable"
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
      <WorkspaceTabPropsFunctionParamsModal
         v-if="isParamsModal"
         :local-parameters="localFunction.parameters"
         :saved-parameters="originalFunction?.parameters"
         :workspace="workspace"
         :func="localFunction.name"
         @hide="hideParamsModal"
         @parameters-update="parametersUpdate"
      />
      <ModalAskParameters
         v-if="isAskingParameters"
         :local-routine="localFunction"
         :client="workspace.client"
         @confirm="runFunction"
         @close="hideAskParamsModal"
      />
   </div>
</template>

<script setup lang="ts">
import { AlterFunctionParams, FunctionInfos, FunctionParam, SavedRoutine } from 'common/interfaces/antares';
import { buildFunctionCall, buildRoutineArguments, callParameters } from 'common/libs/routineCalls';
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
import WorkspaceTabPropsFunctionParamsModal from '@/components/WorkspaceTabPropsFunctionParamsModal.vue';
import WorkspaceUnreadableCode from '@/components/WorkspaceUnreadableCode.vue';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import Functions from '@/ipc-api/Functions';
import { EditorApi } from '@/libs/editorApi';
import { functionTermKey } from '@/libs/functionTerm';
import { withUsedTypes } from '@/libs/selectValues';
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
const originalFunction: Ref<FunctionInfos> = ref(null);
const localFunction: Ref<FunctionInfos> = ref({ name: '', sql: '', definer: null });
const lastFunction = ref(null);
const sqlProxy = ref('');
const editorHeight = ref(300);
let loadRequestId = 0;

/** Which one is shown: it changes also among the ones with the same name */
const shownRoutine = computed(() => routineName(props.function, props.overload));

const workspace = computed(() => {
   return getWorkspace(props.connection.uid);
});

const customizations = computed(() => {
   return workspace.value.customizations;
});

const isChanged = computed(() => {
   return isTabChanged(hasLoaded.value, originalFunction.value, localFunction.value);
});
const { isMarked, windowTitle } = useFieldMarks(originalFunction, localFunction, () => hasLoaded.value);

const returnsOptions = computed(() => {
   const special = customizations.value.functionReturns;
   const used = [originalFunction.value?.returns, localFunction.value.returns].filter(name => !special.includes(name));
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   return [...special.map(name => ({ name })), ...withUsedTypes(workspace.value.dataTypes as any, used)];
});

const isTableNameValid = computed(() => {
   return localFunction.value.name !== '';
});

const getFunctionData = async () => {
   const requestId = ++loadRequestId;
   if (!props.function) {
      hasLoaded.value = false;
      isLoading.value = false;
      return;
   }

   hasLoaded.value = false;
   isLoading.value = true;
   localFunction.value = { name: '', sql: '', definer: null };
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

         originalFunction.value.parameters = [...originalFunction.value.parameters.map(param => {
            param._antares_id = uidGen();
            return param;
         })];

         localFunction.value = JSON.parse(JSON.stringify(originalFunction.value));
         sqlProxy.value = localFunction.value.sql;
         hasLoaded.value = true;
      }
      else {
         lastFunction.value = null; // Read again when the tab is shown
         addNotification({ status: 'error', message: response });
      }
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
      const { status, response } = await Functions.alterFunction(params);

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
               elementType: 'function',
               overload: props.overload,
               newOverload: overload
            });

            changeBreadcrumbs({ schema: props.schema, function: localFunction.value.name, overload });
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

const parametersUpdate = (parameters: FunctionParam[]) => {
   localFunction.value = { ...localFunction.value, parameters };
};

const runFunctionCheck = () => {
   if (callParameters(props.connection.client, localFunction.value.parameters, false).length)
      showAskParamsModal();
   else
      runFunction();
};

/** `values`: the ones of the window, in the order of the arguments */
const runFunction = (values: string[] = []) => {
   const { client } = props.connection;
   const params = buildRoutineArguments(client, callParameters(client, localFunction.value.parameters, false), values);
   const sql = buildFunctionCall(client, originalFunction.value.name, params, props.schema, originalFunction.value.returns === 'TABLE');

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
   if (val) changeBreadcrumbs({ schema: props.schema, function: props.function, overload: props.overload });
});

watch(() => props.isVisible, async (val) => {
   if (val) {
      setTimeout(() => {
         resizeQueryEditor();
      }, 200);

      if (lastFunction.value !== shownRoutine.value) {
         await getFunctionData();
         queryEditor.value.setValue(localFunction.value.sql);
      }
   }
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
