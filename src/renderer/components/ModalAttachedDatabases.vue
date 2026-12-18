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
                        icon-name="link"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('database.attachedDatabases') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="modal-body pb-0">
               <ul v-if="databases.length" class="attached-list">
                  <li v-for="database in databases" :key="database.name">
                     <BaseIcon
                        :icon-name="database.icon"
                        :stroke-width="THIN_STROKE"
                        :size="24"
                        class="attached-icon"
                        :class="{'is-detached': !database.isAttached}"
                     />
                     <div class="attached-info">
                        <span class="attached-name cut-text">{{ database.name }}</span>
                        <span class="attached-source cut-text" :title="database.source">{{ database.source }}</span>
                     </div>
                     <template v-if="!database.isAttached">
                        <span class="attached-status">
                           <BaseIcon icon-name="link+off" :size="18" />
                           {{ t('database.notAttached') }}
                        </span>
                        <button
                           type="button"
                           class="btn btn-dark btn-sm"
                           :disabled="isBusy"
                           @click="retry(database.name)"
                        >
                           {{ t('database.attachAgain') }}
                        </button>
                     </template>
                     <button
                        type="button"
                        class="btn btn-link btn-sm attached-remove"
                        :disabled="isBusy"
                        :title="t('database.detachDatabase')"
                        :aria-label="`${t('database.detachDatabase')}: ${database.name}`"
                        @click="detach(database.name)"
                     >
                        <BaseIcon icon-name="x" :size="18" />
                     </button>
                  </li>
               </ul>
               <p v-else class="attached-hint">
                  {{ t('database.attachedHint') }}
               </p>
               <form @submit.prevent="attach">
                  <h3 v-if="databases.length" class="attached-title">
                     {{ t('database.attachAnother') }}
                  </h3>
                  <fieldset class="modal-fields m-0" :disabled="isBusy">
                     <div class="form-group">
                        <label class="form-label">{{ t('database.database') }}</label>
                        <div class="attached-field">
                           <BaseSelect
                              :model-value="selected"
                              class="form-select"
                              :options="options"
                              :option-disabled="(option: Option) => !!option.reason"
                              :placeholder="options.length ? t('database.chooseConnection') : t('database.chooseFile')"
                              :disabled="isBusy || !options.length"
                              @update:model-value="select"
                           >
                              <template #option="{ option }">
                                 <span class="attached-option">
                                    <BaseIcon
                                       :icon-name="option.$data.icon"
                                       :stroke-width="THIN_STROKE"
                                       :size="18"
                                    />
                                    <span>{{ option.label }}</span>
                                    <small v-if="option.$data.reason">{{ option.$data.reason }}</small>
                                 </span>
                              </template>
                           </BaseSelect>
                           <button
                              type="button"
                              class="btn btn-dark"
                              :title="t('database.chooseFile')"
                              :aria-label="t('database.chooseFile')"
                              @click="chooseFile"
                           >
                              <BaseIcon icon-name="folder-open" :size="18" />
                           </button>
                        </div>
                     </div>
                     <div class="form-group">
                        <label class="form-label">{{ t('general.name') }}</label>
                        <input
                           v-model="name"
                           class="form-input"
                           :class="{'is-error': isNameTaken}"
                           type="text"
                           spellcheck="false"
                           :aria-invalid="isNameTaken"
                           aria-describedby="attached-name-hint"
                        >
                     </div>
                  </fieldset>
                  <div
                     id="attached-name-hint"
                     class="attached-notes"
                     :class="{'has-error': error}"
                  >
                     <p v-if="isNameTaken" class="text-error">
                        {{ t('database.attachedNameTaken') }}
                     </p>
                     <p v-else-if="name.trim() && selected">
                        {{ t('database.attachedUsage') }} <code>{{ example }}</code>
                     </p>
                     <p v-if="needsDownload">
                        {{ t('database.attachDownloadHint') }}
                     </p>
                  </div>
               </form>
               <p
                  v-if="error"
                  ref="errorElement"
                  class="attached-error"
                  role="alert"
               >
                  {{ error }}
               </p>
            </div>
            <div class="modal-footer">
               <button
                  class="btn btn-primary mr-2"
                  :class="{'loading': isBusy}"
                  :disabled="!canAttach"
                  @click.stop="attach"
               >
                  {{ t('database.attach') }}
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
import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { AttachedDatabase, AttachedSource } from 'common/interfaces/attachedDatabases';
import { attachableConnections, attachedNameOf, attachObstacle, takenNames } from 'common/libs/attachedDatabases';
import { fileName } from 'common/libs/fileDatabases';
import { computed, nextTick, onBeforeUnmount, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import Application from '@/ipc-api/Application';
import Databases from '@/ipc-api/Databases';
import { THIN_STROKE } from '@/libs/icons';
import { useConnectionsStore } from '@/stores/connections';
import { useWorkspacesStore } from '@/stores/workspaces';

/** Databases that can be queried together with the connected one: files, and servers of the saved connections */
const props = defineProps({
   connection: Object as PropType<ConnectionParams>
});

const emit = defineEmits(['close']);

const { t } = useI18n();
const { trapRef } = useFocusTrap({ disableAutofocus: true });
const connectionsStore = useConnectionsStore();
const workspacesStore = useWorkspacesStore();

const workspace = computed(() => workspacesStore.getWorkspace(props.connection.uid));
const attached = ref<AttachedDatabase[]>([]);
const isBusy = ref(false);
const error = ref('');
const errorElement = ref<HTMLElement>(null);
const name = ref('');
/** Uid of a connection, or the file chosen */
const selected = ref<string>(null);
const file = ref('');

interface Option { value: string; label: string; icon: string; reason?: string }

const FILE_ICON = 'database';
const iconOf = (client: string) => customizations[client as keyof typeof customizations]?.connectionIcon ?? FILE_ICON;

const saved = computed<AttachedSource[]>(() => connectionsStore.getConnectionByUid(props.connection.uid)?.attached ?? []);

const sourceLabel = (source: AttachedSource) => source.connection
   ? connectionsStore.getConnectionName(source.connection) || t('database.connectionDeleted')
   : source.file;

const databases = computed(() => {
   const find = (databaseName: string) => attached.value.find(database => database.name === databaseName);
   return [
      ...saved.value.map(source => ({
         name: source.name,
         source: sourceLabel(source),
         icon: iconOf(connectionsStore.getConnectionByUid(source.connection)?.client ?? find(source.name)?.type),
         isAttached: !!find(source.name)
      })),
      // By a statement: it lasts until the disconnection
      ...attached.value
         .filter(database => !saved.value.some(source => source.name === database.name))
         .map(database => ({ name: database.name, source: database.file ?? database.type, icon: iconOf(database.type), isAttached: true }))
   ].sort((a, b) => Number(a.isAttached) - Number(b.isAttached)); // The ones to do something about first
});

const candidates = computed(() => attachableConnections(workspace.value.customizations, connectionsStore.connections, props.connection.uid));

/** The connections that can't be attached come last, with the reason */
const options = computed<Option[]>(() => [
   ...(file.value ? [{ value: file.value, label: fileName(file.value), icon: FILE_ICON }] : []),
   ...candidates.value
      .map(connection => {
         const obstacle = attachObstacle(connection);
         return {
            value: connection.uid,
            label: connectionsStore.getConnectionName(connection.uid),
            icon: iconOf(connection.client),
            ...(obstacle ? { reason: t('database.cantBeAttached', { reason: t(`connection.${obstacle}`) }) } : {})
         };
      })
      .sort((a, b) => Number('reason' in a) - Number('reason' in b) || a.label.localeCompare(b.label))
]);

const selectedConnection = computed(() => candidates.value.find(({ uid }) => uid === selected.value));
const taken = computed(() => takenNames(props.connection.databasePath, workspace.value.structure, databases.value));
// While it's being attached it becomes the name of the new database: not an error
const isNameTaken = computed(() => !isBusy.value && taken.value.some(other => other.toLowerCase() === name.value.trim().toLowerCase()));
const canAttach = computed(() => !!selected.value && !!name.value.trim() && !isNameTaken.value && !isBusy.value);

const isServer = computed(() => !!selectedConnection.value && !selectedConnection.value.databasePath);
const example = computed(() => {
   const { elementsWrapper: quote } = workspace.value.customizations;
   const database = name.value.trim();
   const parts = [
      /^[\p{L}_][\p{L}\p{N}_]*$/u.test(database) ? database : `${quote}${database}${quote}`,
      ...(isServer.value ? [t('database.schema').toLowerCase()] : []),
      t('database.table', 1).toLowerCase()
   ];
   return `SELECT * FROM ${parts.join('.')}`;
});

/** Other engines are read through a component the engine downloads once */
const needsDownload = computed(() => {
   if (!selected.value) return false;
   if (selectedConnection.value) return selectedConnection.value.client !== workspace.value.client;
   return !workspace.value.customizations.newDatabaseFile?.some(extension => file.value.toLowerCase().endsWith(`.${extension}`));
});

const select = (value: string) => {
   selected.value = value;
   error.value = '';
   name.value = attachedNameOf(options.value.find(option => option.value === value)?.label ?? '', taken.value);
};

const chooseFile = async () => {
   const { canceled, filePaths } = await Application.showOpenDialog({ title: t('database.chooseFile'), properties: ['openFile'] });
   if (canceled || !filePaths.length) return;
   file.value = filePaths[0];
   select(filePaths[0]);
};

const load = async () => {
   const { status, response } = await Databases.getAttachedDatabases(props.connection.uid);
   if (status === 'success') attached.value = response;
};

const run = async (action: () => Promise<string | null>) => {
   isBusy.value = true;
   error.value = '';
   try {
      error.value = await action() ?? '';
      await load();
   }
   finally {
      isBusy.value = false;
   }
   if (!error.value) return;
   await nextTick();
   errorElement.value?.scrollIntoView({ block: 'nearest' }); // Below a long list it would be out of sight
};

const attach = async () => {
   if (!canAttach.value) return;
   const source: AttachedSource = {
      name: name.value.trim(),
      ...(selectedConnection.value ? { connection: selected.value } : { file: file.value })
   };
   await run(async () => {
      const failure = await workspacesStore.attachDatabase({ uid: props.connection.uid, source });
      if (!failure) { // Before the form is enabled again
         selected.value = null;
         file.value = '';
         name.value = '';
      }
      return failure;
   });
};

const retry = (databaseName: string) => run(() => workspacesStore.attachDatabase({
   uid: props.connection.uid,
   source: saved.value.find(source => source.name === databaseName)
}));

const detach = (databaseName: string) => run(() => workspacesStore.detachDatabase({ uid: props.connection.uid, name: databaseName }));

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
.attached-hint {
  margin: 0 0 0.8rem;
  color: var(--text-muted);
}

.attached-list {
  list-style: none;
  margin: 0 0 0.8rem;
  border: var(--border-width) solid var(--divider);
  border-radius: $border-radius;

  li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    padding: 0.3rem 0.4rem;

    + li {
      border-top: var(--border-width) solid var(--divider);
    }
  }

  .attached-icon {
    flex: none;

    &.is-detached {
      opacity: 0.5;
    }
  }

  .attached-info {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    line-height: 1.3;
  }

  .attached-name {
    font-weight: 700;
  }

  .attached-source {
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .attached-status {
    display: flex;
    align-items: center;
    gap: 0.2rem;
    flex: none;
    font-size: 0.7rem;
    color: var(--warning);
  }

  .attached-remove {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    padding: 0 0.2rem;
  }
}

.attached-title {
  margin: 0 0 0.4rem;
  font-size: 0.8rem;
  font-weight: 700;
  line-height: 1.3;
}

.attached-field {
  display: flex;
  gap: 0.2rem;

  .form-select {
    flex: 1;
    min-width: 0;
  }

  .btn {
    display: flex;
    align-items: center;
    flex: none;
  }
}

// Two lines: the dialog doesn't move when a database is chosen
.attached-notes {
  margin: 0.4rem 0 0;
  min-height: 2.4rem;
  font-size: 0.7rem;
  line-height: 1.2rem;
  color: var(--text-muted);

  &.has-error {
    min-height: 0;
    margin-bottom: 0.4rem;
  }

  p {
    margin: 0;
  }
}

.attached-option {
  display: flex;
  align-items: center;
  gap: 0.3rem;

  small {
    opacity: 0.8;
  }
}

.attached-error {
  margin: 0 0 0.6rem;
  color: var(--error);
  max-height: 20vh;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
