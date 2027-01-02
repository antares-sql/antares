<template>
   <BaseContextMenu
      :context-event="contextEvent"
      @close-context="closeContext"
   >
      <div class="context-element" @click="openEditTab">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               :icon-name="`${elementIcon}+pencil`"
               :size="18"
            /> {{ editMessage }}</span>
      </div>
      <div
         v-if="['procedure', 'routine', 'function'].includes(selectedMisc.type)"
         class="context-element"
         @click="runElementCheck"
      >
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="play"
               :size="18"
            /> {{ t('general.run') }}</span>
      </div>
      <div
         v-if="selectedMisc.type === 'trigger' && customizations.triggerEnableDisable && !connection.readonly"
         class="context-element"
         @click="toggleTrigger"
      >
         <span v-if="!selectedMisc.enabled" class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="play"
               :size="18"
            /> {{ t('general.enable') }}
         </span>
         <span v-else class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="pause"
               :size="18"
            /> {{ t('general.disable') }}
         </span>
      </div>
      <div
         v-if="selectedMisc.type === 'scheduler' && !connection.readonly"
         class="context-element"
         @click="toggleScheduler"
      >
         <span v-if="!selectedMisc.enabled" class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="play"
               :size="18"
            /> {{ t('general.enable') }}
         </span>
         <span v-else class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="pause"
               :size="18"
            /> {{ t('general.disable') }}
         </span>
      </div>
      <div class="context-separator" role="separator" />
      <div class="context-element" @click="copyName(selectedMisc.name)">
         <span class="d-flex">
            <BaseIcon
               class="mt-1 mr-1"
               icon-name="copy"
               :size="18"
            /> {{ t('general.copyName') }}</span>
      </div>
      <template v-if="!connection.readonly">
         <div class="context-separator" role="separator" />
         <div class="context-element is-danger" @click="showDeleteModal">
            <span class="d-flex">
               <BaseIcon
                  class="mt-1 mr-1"
                  :icon-name="`${elementIcon}+minus`"
                  :size="18"
               /> {{ deleteMessage }}</span>
         </div>
      </template>
      <ConfirmModal
         v-if="isDeleteModal"
         :confirm-text="t('general.delete')"
         destructive
         irreversible
         @confirm="deleteMisc"
         @hide="hideDeleteModal"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  class="mr-1"
                  icon-name="trash"
                  :size="24"
               />
               <span class="cut-text">{{ deleteMessage }}</span>
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('general.deleteConfirm') }} "<b>{{ routineName(selectedMisc.name, selectedMisc.overload) }}</b>"?
            </div>
         </template>
      </ConfirmModal>
      <ModalAskParameters
         v-if="isAskingParameters"
         :local-routine="(localElement as any)"
         :client="workspace.client"
         :is-procedure="['procedure', 'routine'].includes(selectedMisc.type)"
         @confirm="runElement"
         @close="hideAskParamsModal"
      />
   </BaseContextMenu>
</template>

<script setup lang="ts">
import { EventInfos, FunctionInfos, IpcResponse, RoutineInfos, TriggerInfos } from 'common/interfaces/antares';
import { buildFunctionCall, buildProcedureRun, buildRoutineArguments, callParameters, isAskedParameter } from 'common/libs/routineCalls';
import { storeToRefs } from 'pinia';
import { computed, Prop, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import ModalAskParameters from '@/components/ModalAskParameters.vue';
import Functions from '@/ipc-api/Functions';
import Routines from '@/ipc-api/Routines';
import Schedulers from '@/ipc-api/Schedulers';
import Sequences from '@/ipc-api/Sequences';
import Triggers from '@/ipc-api/Triggers';
import UserTypes from '@/ipc-api/UserTypes';
import { copyText } from '@/libs/copyText';
import { functionTermKey } from '@/libs/functionTerm';
import { iconOfElement, routineName } from '@/libs/tabLabel';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   contextEvent: MouseEvent,
   selectedMisc: Object as Prop<{ name:string; type:string; overload?: string; enabled?: boolean }>,
   selectedSchema: String
});

const emit = defineEmits(['close-context', 'reload']);

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { getConnectionByUid } = useConnectionsStore();

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const {
   getWorkspace,
   addLoadingElement,
   removeLoadingElement,
   removeTabs,
   newTab,
   changeBreadcrumbs,
   refreshStructure
} = workspacesStore;

const isDeleteModal = ref(false);
const isAskingParameters = ref(false);
const localElement: Ref<TriggerInfos | RoutineInfos | FunctionInfos | EventInfos> = ref(null);

const workspace = computed(() => {
   return getWorkspace(selectedWorkspace.value);
});

const customizations = computed(() => {
   return getWorkspace(selectedWorkspace.value).customizations;
});
const connection = computed(() => getConnectionByUid(selectedWorkspace.value));

/** Icon of the element, to which each action adds its badge */
const elementIcon = computed(() => iconOfElement(props.selectedMisc.type));

const editMessage = computed(() => {
   switch (props.selectedMisc.type) {
      case 'trigger':
         return t('database.editTrigger');
      case 'routine':
      case 'procedure':
         return t('database.editRoutine');
      case 'function':
         return t(functionTermKey('database.editFunction', customizations.value));
      case 'triggerFunction':
         return t('database.editFunction');
      case 'scheduler':
         return t('database.editScheduler');
      case 'userType':
         return t('database.editUserType');
      case 'sequence':
         return t('database.editSequence');
      default:
         return '';
   }
});

const deleteMessage = computed(() => {
   switch (props.selectedMisc.type) {
      case 'trigger':
         return t('database.deleteTrigger');
      case 'routine':
      case 'procedure':
         return t('database.deleteRoutine');
      case 'function':
         return t(functionTermKey('database.deleteFunction', customizations.value));
      case 'triggerFunction':
         return t('database.deleteFunction');
      case 'scheduler':
         return t('database.deleteScheduler');
      case 'userType':
         return t('database.deleteUserType');
      case 'sequence':
         return t('database.deleteSequence');
      default:
         return '';
   }
});

/** The permanent tab of the element, as a double click on it */
const openEditTab = () => {
   const { name, type, overload } = props.selectedMisc;
   const editTabs: Record<string, string> = {
      trigger: 'trigger-props',
      triggerFunction: 'trigger-function-props',
      function: 'function-props',
      routine: 'routine-props',
      scheduler: 'scheduler-props',
      userType: 'user-type-props',
      sequence: 'sequence-props'
   };

   newTab({
      uid: selectedWorkspace.value,
      elementName: name,
      overload,
      schema: props.selectedSchema,
      type: editTabs[type],
      elementType: type
   });

   changeBreadcrumbs({ schema: props.selectedSchema, [type]: name, overload });
   closeContext();
};

const copyName = (name: string) => {
   copyText(name);
   closeContext();
};

const showDeleteModal = () => {
   isDeleteModal.value = true;
};

const hideDeleteModal = () => {
   isDeleteModal.value = false;
   closeContext();
};

const showAskParamsModal = () => {
   isAskingParameters.value = true;
};

const hideAskParamsModal = () => {
   isAskingParameters.value = false;
   closeContext();
};

const closeContext = () => {
   emit('close-context');
};

const deleteMisc = async () => {
   // Closed with the dialog: from here on the menu can't emit events, and another connection may get selected
   const uid = selectedWorkspace.value;

   try {
      let res: IpcResponse;

      switch (props.selectedMisc.type) {
         case 'trigger':
            res = await Triggers.dropTrigger({
               uid,
               schema: props.selectedSchema,
               trigger: props.selectedMisc.name
            });
            break;
         case 'routine':
         case 'procedure':
            res = await Routines.dropRoutine({
               uid,
               schema: props.selectedSchema,
               routine: props.selectedMisc.name,
               overload: props.selectedMisc.overload
            });
            break;
         case 'function':
         case 'triggerFunction':
            res = await Functions.dropFunction({
               uid,
               schema: props.selectedSchema,
               func: props.selectedMisc.name,
               overload: props.selectedMisc.overload
            });
            break;
         case 'scheduler':
            res = await Schedulers.dropScheduler({
               uid,
               schema: props.selectedSchema,
               scheduler: props.selectedMisc.name
            });
            break;
         case 'userType':
            res = await UserTypes.dropUserType({
               uid,
               schema: props.selectedSchema,
               userType: props.selectedMisc.name
            });
            break;
         case 'sequence':
            res = await Sequences.dropSequence({
               uid,
               schema: props.selectedSchema,
               sequence: props.selectedMisc.name
            });
            break;
      }

      const { status, response } = res;

      if (status === 'success') {
         removeTabs({
            uid,
            elementName: props.selectedMisc.name,
            elementType: props.selectedMisc.type,
            overload: props.selectedMisc.overload,
            schema: props.selectedSchema
         });

         refreshStructure(uid);
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }
};

const runElementCheck = () => {
   if (['procedure', 'routine'].includes(props.selectedMisc.type))
      runRoutineCheck();
   else if (props.selectedMisc.type === 'function')
      runFunctionCheck();
};

const runElement = (params: string[]) => {
   if (['procedure', 'routine'].includes(props.selectedMisc.type))
      runRoutine(params);
   else if (props.selectedMisc.type === 'function')
      runFunction(params);
};

const runRoutineCheck = async () => {
   const params = {
      uid: selectedWorkspace.value,
      schema: props.selectedSchema,
      routine: props.selectedMisc.name,
      overload: props.selectedMisc.overload
   };

   try {
      const { status, response } = await Routines.getRoutineInformations(params);
      if (status === 'success')
         localElement.value = response;

      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   if (!localElement.value) return; // The error is told

   const { client } = workspace.value;
   const parameters = callParameters(client, (localElement.value as RoutineInfos).parameters, true);
   if (parameters.some(parameter => isAskedParameter(client, parameter)))
      showAskParamsModal();
   else
      runRoutine();
};

/** `values`: the ones of the window, in the order of the arguments */
const runRoutine = (values: string[] = []) => {
   const { client } = workspace.value;
   const parameters = callParameters(client, (localElement.value as RoutineInfos).parameters, true);
   const sql = buildProcedureRun(client, localElement.value.name, parameters, values, props.selectedSchema);

   newTab({
      uid: workspace.value.uid,
      content: sql,
      type: 'query',
      schema: props.selectedSchema,
      autorun: true
   });
   closeContext();
};

const runFunctionCheck = async () => {
   const params = {
      uid: selectedWorkspace.value,
      schema: props.selectedSchema,
      func: props.selectedMisc.name,
      overload: props.selectedMisc.overload
   };

   try {
      const { status, response } = await Functions.getFunctionInformations(params);
      if (status === 'success')
         localElement.value = response;
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   if (!localElement.value) return; // The error is told

   if (callParameters(workspace.value.client, (localElement.value as FunctionInfos).parameters, false).length)
      showAskParamsModal();
   else
      runFunction();
};

const runFunction = (values: string[] = []) => {
   const { client } = workspace.value;
   const params = buildRoutineArguments(client, callParameters(client, (localElement.value as FunctionInfos).parameters, false), values);
   const sql = buildFunctionCall(client, localElement.value.name, params, props.selectedSchema, (localElement.value as FunctionInfos).returns === 'TABLE');

   newTab({
      uid: workspace.value.uid,
      content: sql,
      type: 'query',
      schema: props.selectedSchema,
      autorun: true
   });
   closeContext();
};

const toggleTrigger = async () => {
   addLoadingElement({
      name: props.selectedMisc.name,
      schema: props.selectedSchema,
      type: 'trigger'
   });

   try {
      const { status, response } = await Triggers.toggleTrigger({
         uid: selectedWorkspace.value,
         schema: props.selectedSchema,
         trigger: props.selectedMisc.name,
         enabled: props.selectedMisc.enabled
      });

      if (status !== 'success')
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   removeLoadingElement({
      name: props.selectedMisc.name,
      schema: props.selectedSchema,
      type: 'trigger'
   });

   closeContext();
   emit('reload');
};

const toggleScheduler = async () => {
   addLoadingElement({
      name: props.selectedMisc.name,
      schema: props.selectedSchema,
      type: 'scheduler'
   });

   try {
      const { status, response } = await Schedulers.toggleScheduler({
         uid: selectedWorkspace.value,
         schema: props.selectedSchema,
         scheduler: props.selectedMisc.name,
         enabled: props.selectedMisc.enabled
      });

      if (status !== 'success')
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   removeLoadingElement({
      name: props.selectedMisc.name,
      schema: props.selectedSchema,
      type: 'scheduler'
   });

   closeContext();
   emit('reload');
};
</script>
