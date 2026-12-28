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
                  class="btn btn-primary btn-sm"
                  :class="{ 'loading': connectingUid }"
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
            </div>
            <div v-if="readAt" class="workspace-query-info">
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
            />
            <WorkspaceTabSchemaDiffDetail
               v-model:options="options"
               :diff="diff"
               :object="selectedObject"
               :names="{ source: sideName('source'), target: sideName('target') }"
               :customizations="customs"
            />
         </template>
      </div>
      <ModalAskCredentials
         v-if="askingUid"
         @close-asking="cancelAsking"
         @credentials="connectWith"
      />
   </div>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { CompareSchemasProgress, DiffOptions, DiffStatus, SnapshotPair } from 'common/interfaces/schemaDiff';
import { compareSchemas, DEFAULT_DIFF_OPTIONS } from 'common/libs/schemaDiff/compareSchemas';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { computed, onBeforeUnmount, PropType, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import ModalAskCredentials from '@/components/ModalAskCredentials.vue';
import WorkspaceTabSchemaDiffDetail from '@/components/WorkspaceTabSchemaDiffDetail.vue';
import WorkspaceTabSchemaDiffList from '@/components/WorkspaceTabSchemaDiffList.vue';
import WorkspaceTabSchemaDiffSide from '@/components/WorkspaceTabSchemaDiffSide.vue';
import { useConnectionOpener } from '@/composables/useConnectionOpener';
import { useFillHeight } from '@/composables/useFillHeight';
import Schema from '@/ipc-api/Schema';
import { announce } from '@/libs/a11y/announce';
import { targetSchemas } from '@/libs/importTarget';
import { changeSide, comparableConnections, ComparedSchema, ComparisonSide, objectKey, proposedComparedSchema, SchemaComparison, SUMMARY_KEY } from '@/libs/schemaComparison';
import { useConnectionsStore } from '@/stores/connections';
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
const { getWorkspace, changeBreadcrumbs, updateTabComparison } = useWorkspacesStore();
const { connectingUid, askingUid, error, open, closeOpened, abort, connectWith, cancelAsking } = useConnectionOpener();

/* What is compared */

const saved = props.tab.comparison; // eslint-disable-line vue/no-setup-props-destructure
/** The connection of a saved tab may have been deleted */
const restored = (side?: ComparedSchema): ComparedSchema => side && connectionsStore.getConnectionByUid(side.uid) ? { ...side } : { uid: '', schema: '' };
const comparison = ref<SchemaComparison>({
   source: saved ? restored(saved.source) : { uid: props.connection.uid, schema: props.tab.schema },
   target: restored(saved?.target)
});
const options = ref<DiffOptions>({ ...DEFAULT_DIFF_OPTIONS, ...saved?.options });
watch([comparison, options], () => updateTabComparison({
   uid: props.connection.uid, tab: props.tab.uid, comparison: { ...comparison.value, options: options.value }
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

const chooseSide = async (side: ComparisonSide, value: ComparedSchema) => {
   const previous = comparison.value[side];
   snapshots.value = null;
   readError.value = '';
   comparison.value = changeSide(comparison.value, side, value, uid => connectionOf(uid)?.client);
   if (value.schema) return;

   error.value = null;
   closeOpened(SIDES.map(name => comparison.value[name].uid));
   if (!await open(value.uid) || comparison.value[side].uid !== value.uid) return;
   const schemas = targetSchemas(getWorkspace(value.uid).structure);
   const schema = previous.uid === value.uid && schemas.includes(previous.schema)
      ? previous.schema
      : proposedComparedSchema(schemas, value.uid, comparison.value[side === 'source' ? 'target' : 'source']);
   comparison.value = { ...comparison.value, [side]: { uid: value.uid, schema } };
};

/** Both were read already: they are only compared the other way round */
const swap = () => {
   const { source, target } = comparison.value;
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
const diff = computed(() => snapshots.value && compareSchemas(snapshots.value.source, snapshots.value.target, options.value));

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
         { taskId: id, uid: source.uid, schema: source.schema, targetUid: target.uid, targetSchema: target.schema },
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

/* What is shown */

const statuses = ref<DiffStatus[]>(['create', 'change', 'drop']);
const search = ref('');
const selectedKey = ref(SUMMARY_KEY);
const selectedObject = computed(() => diff.value?.objects.find(object => objectKey(object) === selectedKey.value));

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
