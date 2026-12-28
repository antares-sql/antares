<template>
   <div v-show="isVisible" class="workspace-query-tab column col-12 columns col-gapless">
      <div class="workspace-query-runner column col-12">
         <BaseToolbar class="workspace-query-runner-footer">
            <div class="workspace-query-buttons">
               <button
                  v-if="isReading"
                  class="btn btn-dark btn-sm"
                  :title="t('general.cancel')"
                  @click="cancel"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="x"
                     :size="24"
                  />
                  <span>{{ t('general.cancel') }}</span>
               </button>
               <button
                  v-else
                  class="btn btn-sm"
                  :class="[hasScript ? 'btn-dark' : 'btn-primary', { 'loading': connectingUid }]"
                  :disabled="!canCompare"
                  :title="canCompare || connectingUid ? compareLabel : t('database.comparison.chooseBoth')"
                  @click="compare"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="compare"
                     :size="24"
                  />
                  <span>{{ compareLabel }}</span>
               </button>
               <template v-if="hasScript">
                  <button
                     class="btn btn-primary btn-sm"
                     :class="{ 'loading': isWriting }"
                     :disabled="!canWrite || isReadonly"
                     :title="isReadonly ? t('database.comparison.readonlyTarget') : scriptHint"
                     @click="openScript"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="code"
                        :size="24"
                     />
                     <span>{{ t('database.comparison.createScript') }}</span>
                  </button>
                  <button
                     class="btn btn-dark btn-sm"
                     :disabled="!canWrite"
                     :title="t('database.comparison.copyScript')"
                     @click="copyScript"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="copy"
                        :size="24"
                     />
                     <span>{{ t('general.copy') }}</span>
                  </button>
                  <button
                     class="btn btn-dark btn-sm"
                     :disabled="!canWrite"
                     :title="t('database.comparison.saveScript')"
                     @click="saveScript"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="save"
                        :size="24"
                     />
                     <span>{{ t('general.save') }}</span>
                  </button>
                  <button
                     v-if="isChecking"
                     class="btn btn-dark btn-sm"
                     :title="t('general.cancel')"
                     @click="rowChecks.cancel"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="x"
                        :size="24"
                     />
                     <span>{{ t('general.cancel') }}</span>
                  </button>
                  <button
                     v-else-if="canCheckRows"
                     class="btn btn-dark btn-sm"
                     :disabled="isReading || !!connectingUid"
                     :title="t('database.comparison.checkRowsHint')"
                     @click="checkRows"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="table+check"
                        :size="24"
                     />
                     <span>{{ t('database.comparison.checkRows') }}</span>
                  </button>
               </template>
            </div>
            <div
               v-if="isChecking"
               class="workspace-query-info"
               role="status"
            >
               <div>{{ t('database.comparison.checkingRows') }}{{ rowsProgress?.total ? ` ${rowsProgress.done}/${rowsProgress.total}` : '…' }}</div>
            </div>
            <div v-else-if="readAt" class="workspace-query-info">
               <div class="p-vcentered" :title="t('database.comparison.readAt')">
                  <BaseIcon
                     class="mr-1"
                     icon-name="history"
                     :size="18"
                  /><b>{{ readAt }}</b>
               </div>
            </div>
         </BaseToolbar>
      </div>
      <div class="diff-sides column col-12">
         <WorkspaceTabSchemaDiffSide
            v-for="side of SIDES"
            :key="side"
            :class="`diff-side-${side}`"
            :label="t(`database.comparison.${side}`)"
            :value="comparison[side]"
            :other="comparison[side === 'source' ? 'target' : 'source']"
            :connections="connectionOptions[side]"
            :schema-names="schemaNames(comparison[side].uid)"
            :disabled="isReading || !!connectingUid"
            :is-connecting="!!connectingUid && connectingUid === comparison[side].uid"
            :error="error?.uid === comparison[side].uid ? error.message : ''"
            @change="chooseSide(side, $event)"
         />
         <button
            class="btn btn-link diff-swap p-vcentered"
            :disabled="isReading || !!connectingUid"
            :title="t('database.comparison.swap')"
            :aria-label="t('database.comparison.swap')"
            @click="swap"
         >
            <BaseIcon icon-name="arrows-horizontal" :size="18" />
         </button>
      </div>
      <div v-if="hasScript" class="diff-target column col-12 p-vcentered">
         <BaseIcon
            class="mr-1"
            :class="{ 'diff-risk-losesData': losing }"
            :icon-name="losing ? 'alert-triangle' : isReadonly ? 'lock' : 'info'"
            :size="16"
         />
         <span class="cut-text" :title="scriptHint">{{ scriptHint }}</span>
      </div>
      <div
         ref="bodyRef"
         class="diff-body column col-12"
         :style="{ height: `${bodyHeight}px` }"
      >
         <div v-if="readError" class="empty">
            <div class="empty-icon">
               <BaseIcon icon-name="alert-triangle" :size="48" />
            </div>
            <p class="empty-title h5">
               {{ t('database.comparison.failed') }}
            </p>
            <p class="empty-subtitle" role="alert">
               {{ readError }}
            </p>
         </div>
         <div v-else-if="isReading && !diff" class="empty">
            <p class="empty-title h5">
               {{ t('database.comparison.reading') }}
            </p>
            <div class="diff-progress">
               <div v-for="side of SIDES" :key="side">
                  <span class="cut-text">{{ sideName(side) }}</span>
                  <progress
                     class="progress"
                     :value="progress[side]?.total ? progress[side].done : undefined"
                     :max="progress[side]?.total || undefined"
                     :aria-label="sideName(side)"
                  />
               </div>
            </div>
         </div>
         <div v-else-if="!diff" class="empty">
            <div class="empty-icon">
               <BaseIcon icon-name="compare" :size="48" />
            </div>
            <p class="empty-title h5">
               {{ t(canCompare ? 'database.comparison.ready' : 'database.comparison.chooseBoth') }}
            </p>
            <p class="empty-subtitle">
               {{ t('database.comparison.hint') }}
            </p>
         </div>
         <template v-else>
            <WorkspaceTabSchemaDiffList
               v-model:selected="selectedKey"
               v-model:statuses="statuses"
               v-model:search="search"
               :diff="diff"
               :height="bodyHeight"
               :customizations="customs"
               :states="migration.states.value"
               :risks="rowChecks.risks.value"
               @toggle="toggleObjects"
            />
            <WorkspaceTabSchemaDiffDetail
               v-model:options="options"
               :diff="diff"
               :object="selectedObject"
               :names="{ source: sideName('source'), target: sideName('target') }"
               :customizations="customs"
               :items="migration.byObject.value.get(selectedKey)"
               :selected="migration.selected.value"
               :fills="migration.fills.value"
               :renames="migration.renameChoices.value"
               :checks="rowChecks.checks.value"
               :problems="rowChecks.problems.value"
               :can-check="canCheckRows"
               :is-checking="isChecking"
               @toggle="toggleItems"
               @rename="setRename"
               @fill="migration.setFill"
               @open-table="openTable"
               @select="showObject"
               @check="checkRows"
            />
         </template>
      </div>
      <ModalAskCredentials
         v-if="askingUid"
         @close-asking="cancelAsking"
         @credentials="connectWith"
      />
      <BaseConfirmModal
         v-if="changedNames.length"
         :confirm-text="t('database.comparison.compareAgain')"
         @confirm="compare"
         @hide="changedNames = []"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  class="mr-1"
                  icon-name="alert-triangle"
                  :size="24"
               /> <span class="cut-text">{{ t('database.comparison.targetChanged') }}</span>
            </div>
         </template>
         <template #body>
            <p>{{ t('database.comparison.targetChangedHint') }}</p>
            <p><b>{{ listOf(changedNames) }}</b></p>
         </template>
      </BaseConfirmModal>
   </div>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { CompareSchemasProgress, DiffOptions, DiffRename, DiffStatus, SnapshotPair } from 'common/interfaces/schemaDiff';
import { compareSchemas, DEFAULT_DIFF_OPTIONS } from 'common/libs/schemaDiff/compareSchemas';
import { MigrationItem, objectKey } from 'common/libs/schemaDiff/migrationItems';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { computed, onBeforeUnmount, PropType, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import ModalAskCredentials from '@/components/ModalAskCredentials.vue';
import WorkspaceTabSchemaDiffDetail from '@/components/WorkspaceTabSchemaDiffDetail.vue';
import WorkspaceTabSchemaDiffList from '@/components/WorkspaceTabSchemaDiffList.vue';
import WorkspaceTabSchemaDiffSide from '@/components/WorkspaceTabSchemaDiffSide.vue';
import { useConnectionOpener } from '@/composables/useConnectionOpener';
import { useFillHeight } from '@/composables/useFillHeight';
import { useRowChecks } from '@/composables/useRowChecks';
import { useSchemaMigration } from '@/composables/useSchemaMigration';
import Application from '@/ipc-api/Application';
import Schema from '@/ipc-api/Schema';
import { announce } from '@/libs/a11y/announce';
import { copyText } from '@/libs/copyText';
import { targetSchemas } from '@/libs/importTarget';
import { changeSide, comparableConnections, ComparedSchema, ComparisonSide, DIFF_STATUSES, proposedComparedSchema, SchemaComparison, SUMMARY_KEY } from '@/libs/schemaComparison';
import { RenameChoice, scriptFileName, swappedRenames, withRename } from '@/libs/schemaMigration';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore, WorkspaceTab } from '@/stores/workspaces';

/** Differences between two schemas, of this connection or of others. It only reads */
const props = defineProps({
   tab: { type: Object as PropType<WorkspaceTab>, required: true },
   connection: { type: Object as PropType<ConnectionParams>, required: true },
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts and breadcrumbs */
   isActive: Boolean
});
const { t, locale } = useI18n();

const SIDES: ComparisonSide[] = ['source', 'target'];

const connectionsStore = useConnectionsStore();
const { addNotification } = useNotificationsStore();
const { changeBreadcrumbs, updateTabComparison, newTab, selectWorkspace } = useWorkspacesStore();
// Comparing doesn't open the other connections in the window: only what the user goes to look at does
const { connectingUid, askingUid, error, isOpen, sessionUid, structureOf, open, openWorkspace, closeOpened, abort, connectWith, cancelAsking } = useConnectionOpener({ isHidden: true });

/* What is compared */

const saved = props.tab.comparison; // eslint-disable-line vue/no-setup-props-destructure
/** The connection of a saved tab may have been deleted */
const restored = (side?: ComparedSchema): ComparedSchema => side && connectionsStore.getConnectionByUid(side.uid) ? { ...side } : { uid: '', schema: '' };
const comparison = ref<SchemaComparison>({
   source: saved ? restored(saved.source) : { uid: props.connection.uid, schema: props.tab.schema },
   target: restored(saved?.target)
});
const options = ref<DiffOptions>({ ...DEFAULT_DIFF_OPTIONS, ...saved?.options });
const renames = ref<DiffRename[]>(saved?.renames ?? []);
watch([comparison, options, renames], () => updateTabComparison({
   uid: props.connection.uid, tab: props.tab.uid, comparison: { ...comparison.value, options: options.value, ...(renames.value.length ? { renames: renames.value } : {}) }
}));

const connectionOf = (uid: string): ConnectionParams | undefined => uid ? connectionsStore.getConnectionByUid(uid) : undefined;
const connectionOptions = computed(() => {
   const of = (source?: ConnectionParams) => comparableConnections(connectionsStore.connections, connectionsStore.getConnectionName, source);
   return { source: of(), target: of(connectionOf(comparison.value.source.uid)) };
});
const customs = computed(() => customizations[connectionOf(comparison.value.source.uid)?.client ?? props.connection.client]);
const sideName = (side: ComparisonSide) => {
   const { uid, schema } = comparison.value[side];
   return [customs.value.schemas ? schema : '', connectionsStore.getConnectionName(uid)].filter(Boolean).join(' · ');
};

const schemaNames = (uid: string) => isOpen(uid) ? targetSchemas(structureOf(uid)) : null;

const chooseSide = async (side: ComparisonSide, value: ComparedSchema) => {
   const previous = comparison.value[side];
   snapshots.value = null;
   readError.value = '';
   migration.reset();
   comparison.value = changeSide(comparison.value, side, value, uid => connectionOf(uid)?.client);
   if (value.schema) return;

   error.value = null;
   closeOpened(SIDES.map(name => comparison.value[name].uid));
   if (!await open(value.uid) || comparison.value[side].uid !== value.uid) return;
   const schemas = schemaNames(value.uid);
   const schema = previous.uid === value.uid && schemas.includes(previous.schema)
      ? previous.schema
      : proposedComparedSchema(schemas, value.uid, comparison.value[side === 'source' ? 'target' : 'source']);
   comparison.value = { ...comparison.value, [side]: { uid: value.uid, schema } };
};

/** Both were read already: they are only compared the other way round */
const swap = () => {
   const { source, target } = comparison.value;
   const names = swappedRenames(renames.value);
   migration.reset();
   renames.value = names;
   comparison.value = { source: target, target: source };
   readError.value = '';
   if (snapshots.value) snapshots.value = { source: snapshots.value.target, target: snapshots.value.source };
};

/* Reading */

const snapshots = shallowRef<SnapshotPair | null>(null);
const readAt = ref('');
const readError = ref('');
const taskId = ref('');
const isReading = computed(() => !!taskId.value);
const progress = ref<Partial<Record<ComparisonSide, CompareSchemasProgress>>>({});
const canCompare = computed(() => !connectingUid.value && !askingUid.value && SIDES.every(side => comparison.value[side].uid && comparison.value[side].schema));
const compareLabel = computed(() => t(snapshots.value ? 'database.comparison.compareAgain' : 'database.comparison.compare'));
const diff = computed(() => snapshots.value && compareSchemas(snapshots.value.source, snapshots.value.target, options.value, renames.value));

const compare = async () => {
   if (!canCompare.value || isReading.value) return;
   const { source, target } = comparison.value;
   for (const { uid } of [source, target])
      if (!await open(uid)) return;

   const id = uidGen('D');
   taskId.value = id;
   progress.value = {};
   readError.value = '';
   try {
      const { status, response } = await Schema.compareSchemas(
         { taskId: id, uid: sessionUid(source.uid), schema: source.schema, targetUid: sessionUid(target.uid), targetSchema: target.schema },
         update => {
            progress.value = { ...progress.value, [update.side]: update };
         }
      );
      if (status === 'error') throw new Error(String(response));
      if (!('cancelled' in response)) {
         snapshots.value = response;
         readAt.value = new Date().toLocaleTimeString(locale.value);
         const found = diff.value.objects.filter(object => object.status !== 'equal').length;
         announce(found ? t('database.comparison.found', { n: found }, found) : t('database.comparison.same'));
      }
   }
   catch (err) {
      snapshots.value = null;
      readError.value = String(err.message ?? err).replace(/^Error: /, '');
   }
   taskId.value = '';
};

const cancel = () => taskId.value && Schema.cancelCompareSchemas(taskId.value);

watch(snapshots, value => {
   if (!value) readAt.value = '';
});

/* Migration script */

const isMigrationAvailable = computed(() => customs.value.schemaMigration);
const migration = useSchemaMigration({ snapshots, diff, options, renames, isAvailable: isMigrationAvailable });
const { isWriting } = migration;
const rowChecks = useRowChecks({ snapshots, diff, options, renames, fills: migration.fills });
const { isChecking, isAvailable: canCheckRows, progress: rowsProgress } = rowChecks;
const hasScript = computed(() => migration.items.value.length > 0);
const canWrite = computed(() => migration.selected.value.size > 0 && !isWriting.value && !isReading.value && !connectingUid.value);
const isReadonly = computed(() => !!connectionOf(comparison.value.target.uid)?.readonly);
/** Selected differences that delete or change values */
const losing = computed(() => migration.items.value.filter(({ key, object, change }) => (change ?? object).risk === 'losesData' && migration.selected.value.has(key)).length);
/** Which one of the two changes must never be in doubt */
const scriptHint = computed(() => {
   const target = sideName('target');
   const { size } = migration.selected.value;
   if (!size) return t('database.comparison.nothingSelected');
   return [t('database.comparison.scriptChanges', { target, n: size }, size), losing.value ? t('database.comparison.scriptLosesData', { n: losing.value }, losing.value) : '', isReadonly.value ? t('database.comparison.readonlyTarget') : ''].filter(Boolean).join(' ');
});

const LISTED = 5;
const listOf = (names: string[]) => [names.slice(0, LISTED).join(', '), names.length > LISTED ? t('database.comparison.andOthers', { n: names.length - LISTED }, names.length - LISTED) : ''].filter(Boolean).join(' ');

/** What else had to change with a choice */
const tellOthers = (others: MigrationItem[], isSelected: boolean) => {
   if (!others.length) return;
   const names = others.map(({ object, change }) => change?.name && change.kind !== 'table' ? `${object.name}.${change.name}` : object.name);
   addNotification({ status: 'warning', message: t(`database.comparison.${isSelected ? 'alsoSelected' : 'alsoLeftOut'}`, { names: listOf([...new Set(names)]) }) });
};

const toggleObjects = (keys: string[], isSelected: boolean) => tellOthers(migration.toggleObjects(keys, isSelected), isSelected);
const toggleItems = (keys: string[], isSelected: boolean) => tellOthers(migration.toggle(keys, isSelected), isSelected);
const setRename = (rename: RenameChoice, from: string) => {
   renames.value = withRename(renames.value, rename, from);
};

const changedNames = ref<string[]>([]);

const writeScript = async (): Promise<string | undefined> => {
   const { target } = comparison.value;
   if (!canWrite.value || !await open(target.uid)) return;
   try {
      const response = await migration.write(sessionUid(target.uid), { source: sideName('source'), target: sideName('target') });
      if ('script' in response) return response.script;
      if ('changed' in response) changedNames.value = response.changed;
   }
   catch (err) {
      addNotification({ status: 'error', message: err.message });
   }
};

const openScript = async () => {
   const script = await writeScript();
   if (!script) return;
   const { uid, schema } = comparison.value.target;
   if (!await openWorkspace(uid)) return;
   newTab({ uid, type: 'query', content: script, schema, autorun: false });
   if (uid !== props.connection.uid) selectWorkspace(uid);
};

const copyScript = async () => {
   const script = await writeScript();
   if (script) copyText(script);
};

const saveScript = async () => {
   const script = await writeScript();
   if (!script) return;
   const { canceled, filePath } = await Application.showSaveDialog({ defaultPath: scriptFileName(comparison.value.target.schema), filters: [{ name: 'SQL', extensions: ['sql'] }] });
   if (canceled || !filePath) return;
   const { status, response } = await Application.writeFile(filePath, script);
   if (status === 'error') addNotification({ status: 'error', message: response });
   else addNotification({ status: 'success', message: t('general.actionSuccessful', { action: t('application.saveFile') }) });
};

/** Counts what the script would stop for. It only reads */
const checkRows = async () => {
   const { uid } = comparison.value.target;
   if (isChecking.value || isReading.value || !await open(uid)) return;
   try {
      if (!await rowChecks.run(sessionUid(uid))) return;
      const stopped = rowChecks.problems.value.filter(({ state }) => state === 'willFail').length;
      const message = stopped ? t('database.comparison.rowsStop', { n: stopped }, stopped) : t('database.comparison.rowsFine');
      // The summary has the results
      if (selectedKey.value === SUMMARY_KEY) announce(message);
      else addNotification({ status: stopped ? 'warning' : 'success', message });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.message });
   }
};

/** Of the destination, to do by hand what the script can't */
const openTable = async (name: string) => {
   const { uid, schema } = comparison.value.target;
   if (!await openWorkspace(uid)) return;
   newTab({ uid, schema, elementName: name, type: 'table-props', elementType: 'table' });
   if (uid !== props.connection.uid) selectWorkspace(uid);
};

/* What is shown */

const statuses = ref<DiffStatus[]>(['create', 'change', 'drop']);
const search = ref('');
const selectedKey = ref(SUMMARY_KEY);
const selectedObject = computed(() => diff.value?.objects.find(object => objectKey(object) === selectedKey.value));

const showObject = (key: string) => {
   if (!statuses.value.includes(diff.value.objects.find(object => objectKey(object) === key).status)) statuses.value = [...DIFF_STATUSES];
   search.value = '';
   selectedKey.value = key;
};

const bodyRef = ref<HTMLDivElement>(null);
const bodyHeight = ref(400);
useFillHeight(bodyRef, height => {
   bodyHeight.value = height;
}, { min: 200 });

const reloadListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   if (props.isActive && !hasModalOpen) compare();
};
ipcRenderer.on('run-or-reload', reloadListener);

watch(() => props.isActive, active => {
   if (active) changeBreadcrumbs({ schema: props.tab.schema });
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('run-or-reload', reloadListener);
   abort();
   cancel();
   migration.cancel();
   rowChecks.cancel();
   closeOpened();
});
</script>

<style lang="scss" scoped>
.diff-sides.column {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 0 0.4rem;
  align-items: start;
  padding: 0 0.6rem 0.6rem;
  border-bottom: var(--border-width) solid var(--separator);

  .diff-side-source {
    grid-area: 1 / 1;
  }

  .diff-side-target {
    grid-area: 1 / 3;
  }

  .diff-swap {
    grid-area: 1 / 2;
    // As high as the selects, under their labels
    margin-top: 1.2rem;
  }
}

.diff-target.column {
  padding: 0.2rem 0.6rem;
  border-bottom: var(--border-width) solid var(--separator);
}

.diff-body {
  display: flex;
  overflow: hidden;

  > .empty {
    flex: 1;
    overflow: auto;
    background: transparent;
  }
}

.diff-progress {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  width: min(20rem, 100%);
  margin: 0.8rem auto;
}
</style>
