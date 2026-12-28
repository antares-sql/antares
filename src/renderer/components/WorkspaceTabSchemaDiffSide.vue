<template>
   <div
      class="diff-side"
      role="group"
      :aria-label="label"
   >
      <span class="diff-side-label">{{ label }}</span>
      <div class="diff-side-selects">
         <BaseSelect
            :model-value="value.uid"
            class="form-select"
            :aria-label="t('database.destinationConnection')"
            :title="connectionsStore.getConnectionName(value.uid)"
            :options="connections"
            :option-disabled="(option: ComparableConnection) => !!option.obstacle"
            :max-visible-options="1000"
            :placeholder="t('database.chooseConnection')"
            :loading="isConnecting"
            :disabled="disabled"
            @update:model-value="chooseConnection"
         >
            <template #option="{ option }">
               <span class="modal-option">
                  <BaseIcon
                     :icon-name="option.$data.icon"
                     :stroke-width="THIN_STROKE"
                     :size="18"
                  />
                  <span>{{ option.label }}</span>
                  <small>{{ detail(option.$data) }}</small>
               </span>
            </template>
         </BaseSelect>
         <BaseSelect
            v-if="hasSchemas"
            :model-value="value.schema"
            class="form-select"
            :aria-label="t('database.schema')"
            :title="value.schema"
            :options="schemas"
            :option-disabled="isOtherSide"
            :max-visible-options="1000"
            :placeholder="t('database.chooseSchema')"
            :disabled="disabled || !isConnected"
            @update:model-value="emit('change', { uid: value.uid, schema: $event })"
         />
      </div>
      <small
         v-if="error"
         class="text-error"
         role="alert"
      >{{ error }}</small>
   </div>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { THIN_STROKE } from '@/libs/icons';
import { targetSchemas } from '@/libs/importTarget';
import { ComparableConnection, ComparedSchema } from '@/libs/schemaComparison';
import { useConnectionsStore } from '@/stores/connections';
import { useWorkspacesStore } from '@/stores/workspaces';

/** One of the two schemas of a comparison */
const props = defineProps({
   label: { type: String, required: true },
   value: { type: Object as PropType<ComparedSchema>, required: true },
   other: { type: Object as PropType<ComparedSchema>, required: true },
   connections: { type: Array as PropType<ComparableConnection[]>, required: true },
   disabled: { type: Boolean, default: false },
   isConnecting: { type: Boolean, default: false },
   error: { type: String, default: '' }
});
const emit = defineEmits(['change']);
const { t } = useI18n();
const connectionsStore = useConnectionsStore();
const { getWorkspace } = useWorkspacesStore();

const workspace = computed(() => props.value.uid ? getWorkspace(props.value.uid) : undefined);
const isConnected = computed(() => workspace.value?.connectionStatus === 'connected');
const hasSchemas = computed(() => {
   const client = props.value.uid && connectionsStore.getConnectionByUid(props.value.uid)?.client;
   return !!client && customizations[client].schemas;
});
/** Of a saved tab whose connection is closed only the chosen one is known */
const schemas = computed(() => (isConnected.value ? targetSchemas(workspace.value.structure) : [props.value.schema].filter(Boolean))
   .map(name => ({ value: name, label: name })));
const isOtherSide = (option: { value: string }) => props.other.uid === props.value.uid && props.other.schema === option.value;

const detail = ({ client, obstacle }: ComparableConnection) => {
   const reasons = { otherEngine: t('database.comparison.otherEngine'), isSource: t('database.isSourceReason') };
   return [client, obstacle && reasons[obstacle]].filter(Boolean).join(' · ');
};

// The same one again: to open it, or for another attempt
const chooseConnection = (uid: string) => {
   if (uid && (uid !== props.value.uid || !isConnected.value)) emit('change', { uid, schema: '' });
};
</script>

<style lang="scss" scoped>
.diff-side-label {
  display: block;
  line-height: 1.2rem;
  font-size: 0.7rem;
  color: var(--text-muted);
}

.diff-side-selects {
  display: flex;
  gap: 0.4rem;

  > * {
    flex: 1 1 0;
    min-width: 0;
  }
}
</style>
