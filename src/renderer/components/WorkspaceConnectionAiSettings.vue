<template>
   <div class="panel-body py-0">
      <form class="form-horizontal" @submit.prevent>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">
                  {{ t('ai.connectionAccess') }}
               </label>
            </div>
            <div class="column col-7 col-sm-12">
               <label class="form-switch d-inline-block" @click.prevent="toggle">
                  <input type="checkbox" :checked="enabled">
                  <i class="form-icon" />
               </label>
               <p class="ai-wrap-hint form-input-hint m-0">
                  {{ t('ai.connectionAccessDescription') }}
               </p>
            </div>
         </div>
         <fieldset class="m-0" :disabled="!enabled">
            <div class="form-group columns">
               <div class="column col-5 col-sm-12">
                  <label class="form-label cut-text">
                     {{ t('ai.excludedTables') }}
                  </label>
               </div>
               <div class="column col-7 col-sm-12">
                  <BaseSelect
                     v-model="picked"
                     class="form-select"
                     :options="options"
                     group-label="schema"
                     group-values="tables"
                     option-track-by="value"
                     option-label="label"
                     :option-disabled="(opt: { disabled?: boolean }) => !!opt.disabled"
                     :placeholder="t('ai.excludeTable')"
                     :disabled="!enabled"
                     :aria-label="t('ai.excludeTable')"
                     @open="loadTables"
                     @change="exclude"
                  />
                  <p v-if="loadError" class="ai-wrap-hint form-input-hint text-error m-0">
                     {{ loadError }}
                  </p>
                  <ul v-if="excluded.length" class="ai-excluded">
                     <li v-for="entry in excluded" :key="entry">
                        <BaseIcon
                           icon-name="table"
                           :size="14"
                           class="mr-1"
                        />
                        <span class="ai-excluded-name cut-text" :title="entry">{{ entry }}</span>
                        <button
                           type="button"
                           class="btn btn-link btn-sm ai-excluded-remove"
                           :title="t('ai.includeTable', { name: entry })"
                           :aria-label="t('ai.includeTable', { name: entry })"
                           @click="include(entry)"
                        >
                           <BaseIcon icon-name="x" :size="14" />
                        </button>
                     </li>
                  </ul>
                  <p v-else class="ai-wrap-hint form-input-hint m-0">
                     {{ t('ai.noExcludedTables') }}
                  </p>
               </div>
            </div>
         </fieldset>
      </form>
   </div>
</template>

<script setup lang="ts">
import { AiConnectionPolicy } from 'common/interfaces/ai';
import { ConnectionParams } from 'common/interfaces/antares';
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import Ai from '@/ipc-api/Ai';
import { AI_STRUCTURE_ONLY, isAiAllowed } from '@/libs/ai/agentSettings';

const { t } = useI18n();

const props = defineProps<{
   modelValue?: Partial<AiConnectionPolicy>;
   /** The connection being edited: its tables are read with a short-lived connection when it is not open */
   connection: ConnectionParams;
}>();
const emit = defineEmits<{(event: 'update:modelValue', value: Partial<AiConnectionPolicy> | undefined): void }>();

/** AI agent access to this connection: structure only */
const enabled = computed(() => isAiAllowed(props.modelValue));
const excluded = computed(() => props.modelValue?.excludedTables ?? []);

// Turning the agent off keeps the excluded tables, ready for when it is turned on again
const toggle = () => {
   if (enabled.value)
      emit('update:modelValue', excluded.value.length ? { preset: 'off', excludedTables: [...excluded.value] } : undefined);
   else
      emit('update:modelValue', { ...AI_STRUCTURE_ONLY, excludedTables: [...excluded.value] });
};

/* Tables of the connection, loaded the first time the list opens */

const tables = ref<{ schema: string; name: string }[] | null>(null);
const loading = ref(false);
const loadError = ref('');
const picked = ref<string | null>(null);

const loadTables = async () => {
   if (tables.value || loading.value) return;
   loading.value = true;
   loadError.value = '';
   try {
      const { status, response } = await Ai.listTables(props.connection);
      if (status === 'success') tables.value = response;
      else loadError.value = String(response);
   }
   finally {
      loading.value = false;
   }
};

const options = computed(() => {
   if (!tables.value)
      return [{ value: '', label: loading.value ? t('ai.loadingTables') : t('ai.excludeTable'), disabled: true }];
   const bySchema = new Map<string, { value: string; label: string }[]>();
   for (const table of tables.value) {
      const value = `${table.schema}.${table.name}`;
      if (excluded.value.includes(value)) continue;
      if (!bySchema.has(table.schema)) bySchema.set(table.schema, []);
      bySchema.get(table.schema).push({ value, label: table.name });
   }
   return [...bySchema].map(([schema, items]) => ({ schema, tables: items }));
});

const exclude = (option: { value: string }) => {
   if (option.value && !excluded.value.includes(option.value))
      emit('update:modelValue', { ...props.modelValue, excludedTables: [...excluded.value, option.value] });
   // The select stays a picker: back to the placeholder
   nextTick(() => {
      picked.value = null;
   });
};

const include = (entry: string) => {
   emit('update:modelValue', { ...props.modelValue, excludedTables: excluded.value.filter(e => e !== entry) });
};
</script>

<style lang="scss" scoped>
// Wraps within the column without widening the panel
.ai-wrap-hint {
  width: 0;
  min-width: 100%;
}

.ai-excluded {
  margin: 0.4rem 0 0;
  padding: 0;
  list-style: none;
  max-height: 10rem;
  overflow: auto;

  li {
    display: flex;
    align-items: center;
    margin: 0;
    padding: 0.1rem 0;
  }

  .ai-excluded-name {
    flex: 1;
    min-width: 0;
  }

  .ai-excluded-remove {
    height: auto;
    padding: 0.1rem;
    line-height: 1;
  }
}
</style>
