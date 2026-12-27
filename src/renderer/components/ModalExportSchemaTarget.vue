<template>
   <div class="form-horizontal copy-target">
      <div class="form-group">
         <div class="col-3">
            <label class="form-label">{{ t('database.destinationConnection') }}</label>
         </div>
         <div class="col-9">
            <BaseSelect
               :model-value="selectedUid"
               class="form-select"
               :options="options"
               :option-disabled="(option: CopyConnection) => !!option.obstacle"
               :max-visible-options="1000"
               :placeholder="t('database.chooseConnection')"
               :loading="isConnecting"
               :disabled="disabled"
               @update:model-value="selectConnection"
            >
               <template #option="{ option }">
                  <span class="modal-option">
                     <BaseIcon
                        :icon-name="option.$data.icon"
                        :stroke-width="THIN_STROKE"
                        :size="18"
                     />
                     <span>{{ option.label }}</span>
                     <small>{{ optionDetail(option.$data) }}</small>
                  </span>
               </template>
            </BaseSelect>
            <small
               v-if="connectError"
               class="text-error"
               role="alert"
            >{{ connectError }}</small>
         </div>
      </div>
      <template v-if="isConnected && hasSchemas">
         <div class="form-group">
            <div class="col-3">
               <label class="form-label">{{ t('database.destinationSchema') }}</label>
            </div>
            <div class="col-9">
               <BaseSelect
                  v-model="selectedSchema"
                  class="form-select"
                  :options="schemaOptions"
                  :max-visible-options="1000"
                  :placeholder="t('database.chooseSchema')"
                  :disabled="disabled"
               />
            </div>
         </div>
         <div v-if="isNewSchema" class="form-group">
            <div class="col-3">
               <label class="form-label">{{ t('general.name') }}</label>
            </div>
            <div class="col-9">
               <input
                  v-model="newName"
                  class="form-input"
                  :class="{ 'is-error': isNameTaken }"
                  type="text"
                  :placeholder="t('database.schemaName')"
                  :aria-invalid="isNameTaken"
                  :disabled="disabled"
               >
               <small
                  v-if="isNameTaken"
                  class="text-error"
                  role="alert"
               >{{ t('database.schemaAlreadyExists') }}</small>
            </div>
         </div>
      </template>
      <ModalAskCredentials
         v-if="isAsking"
         @close-asking="isAsking = false"
         @credentials="connectWith"
      />
   </div>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { computed, onBeforeUnmount, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalAskCredentials from '@/components/ModalAskCredentials.vue';
import { CopyConnection, copyConnections, CopyTarget, proposedSchema } from '@/libs/copyTarget';
import { THIN_STROKE } from '@/libs/icons';
import { isNewSchemaTaken, NEW_SCHEMA, targetSchemas } from '@/libs/importTarget';
import { useConnectionsStore } from '@/stores/connections';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

/** Connection and schema a schema is copied to. A closed connection is opened, as from the left bar, and closed again if nothing is copied there */
const props = defineProps({
   /** Source */
   uid: { type: String, required: true },
   schema: { type: String, required: true },
   disabled: { type: Boolean, default: false },
   /** The destination, null until there is one that can be used */
   modelValue: { type: Object as PropType<CopyTarget | null>, default: null }
});
const emit = defineEmits(['update:modelValue']);
const { t } = useI18n();

const connectionsStore = useConnectionsStore();
const workspacesStore = useWorkspacesStore();
const { getWorkspace, connectWorkspace, removeConnected } = workspacesStore;
const tasksStore = useTasksStore();

// Minimized, the window loses this form: opened again, it starts from what was chosen
const chosen = props.modelValue; // eslint-disable-line vue/no-setup-props-destructure
const selectedUid = ref(chosen?.uid ?? '');
const selectedSchema = ref((chosen?.isNewSchema ? NEW_SCHEMA : chosen?.schema) ?? '');
const newName = ref(chosen?.isNewSchema ? chosen.schema : '');
const isConnecting = ref(false);
const isAsking = ref(false);
const connectError = ref('');
let abort: AbortController | null = null;
/** Connection opened by this window: the ones that were already open are never closed */
let openedUid = '';

/** Closes the connection opened here, unless it is used by something else in the meantime */
const closeOpened = () => {
   const uid = openedUid;
   openedUid = '';
   if (!uid || getWorkspace(uid)?.connectionStatus !== 'connected') return;
   if (workspacesStore.getSelected === uid || tasksStore.running.some(({ busy }) => busy.some(element => element.uid === uid))) return;
   removeConnected(uid);
};

// The saved engine of a connection follows the server (MySQL or MariaDB)
const options = computed(() => copyConnections(
   connectionsStore.connections,
   connectionsStore.getConnectionByUid(props.uid),
   connectionsStore.getConnectionName
));
const optionDetail = ({ value, client, obstacle }: CopyConnection) => {
   const reasons = {
      readOnly: t('connection.readOnlyMode'),
      isSource: t('database.isSourceReason')
   };
   return [client, obstacle ? reasons[obstacle] : value === props.uid ? t('database.thisConnection') : ''].filter(Boolean).join(' · ');
};

const workspace = computed(() => selectedUid.value ? getWorkspace(selectedUid.value) : undefined);
const isConnected = computed(() => workspace.value?.connectionStatus === 'connected');
const hasSchemas = computed(() => workspace.value?.customizations?.schemas);
const isSource = computed(() => selectedUid.value === props.uid);
const schemas = computed(() => targetSchemas(workspace.value?.structure ?? []));
const schemaOptions = computed(() => [
   { value: NEW_SCHEMA, label: t('database.newSchema') },
   ...schemas.value.filter(name => !isSource.value || name !== props.schema).map(name => ({ value: name, label: name }))
]);
const isNewSchema = computed(() => selectedSchema.value === NEW_SCHEMA);
const isNameTaken = computed(() => !props.disabled && isNewSchema.value && isNewSchemaTaken(workspace.value?.structure ?? [], newName.value));

const target = computed<CopyTarget | null>(() => {
   if (!isConnected.value || isConnecting.value) return null;
   const uid = selectedUid.value;
   if (!hasSchemas.value) return schemas.value.length ? { uid, schema: schemas.value[0], isNewSchema: false } : null;
   const schema = isNewSchema.value ? newName.value.trim() : selectedSchema.value;
   return schema && !isNameTaken.value ? { uid, schema, isNewSchema: isNewSchema.value } : null;
});
watch(target, value => emit('update:modelValue', value), { immediate: true });

const propose = () => {
   const { selected, name } = proposedSchema(schemas.value, props.schema, isSource.value);
   selectedSchema.value = selected;
   newName.value = name;
};

const connect = async (connection: ConnectionParams) => {
   const { uid } = connection;
   abort = new AbortController();
   isConnecting.value = true;
   connectError.value = '';
   try {
      await connectWorkspace(connection, { signal: abort.signal });
      if (isConnected.value) {
         openedUid = uid;
         propose();
      }
   }
   catch (err) {
      if (selectedUid.value === uid) connectError.value = String(err.message ?? err);
   }
   isConnecting.value = false;
};

const selectConnection = (uid: string) => {
   if (!uid || isConnecting.value || (uid === selectedUid.value && isConnected.value)) return;
   closeOpened();
   selectedUid.value = uid;
   connectError.value = '';
   if (isConnected.value) {
      propose();
      return;
   }
   const connection = connectionsStore.getConnectionByUid(uid);
   if (connection.ask) isAsking.value = true;
   else connect(connection);
};

/** Escape closes only the question of the credentials, if it's open */
const cancelAsking = () => {
   const wasAsking = isAsking.value;
   isAsking.value = false;
   return wasAsking;
};
defineExpose({ cancelAsking });

const connectWith = (credentials: { user: string; password: string }) => {
   isAsking.value = false;
   connect({ ...connectionsStore.getConnectionByUid(selectedUid.value), ...credentials });
};

// Closed without credentials: chosen again, the connection asks for them again
watch(isAsking, asking => {
   if (!asking && !isConnecting.value && !isConnected.value) selectedUid.value = '';
}, { flush: 'post' });

onBeforeUnmount(() => {
   if (isConnecting.value) abort?.abort();
   // With a copy in it, or in progress, it's the one to look at next
   if (!props.disabled) closeOpened();
});
</script>

<style lang="scss" scoped>
// Aligned with the other rows of the window: the first one is as high as the row of the file, that it replaces
.copy-target {
  // The space under it is the one of the row of the file
  padding: 0 0 0.8rem;

  .form-group {
    margin: 0 -0.4rem;

    + .form-group {
      margin-top: 0.2rem;
    }
  }
}
</style>
