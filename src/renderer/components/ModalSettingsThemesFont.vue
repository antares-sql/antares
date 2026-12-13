<template>
   <!-- A font setting of Settings > Appearance: bundled, system or installed font, then the installed font -->
   <div class="form-group column col-12">
      <div class="col-5 col-sm-12">
         <label class="form-label">
            {{ label }}
         </label>
      </div>
      <div class="col-7 col-sm-12 font-controls">
         <BaseSelect
            :model-value="mode"
            class="form-select font-mode"
            :options="modes"
            option-track-by="code"
            option-label="name"
            @update:model-value="selectMode"
         />
         <template v-if="mode === 'custom'">
            <!-- Fonts installed on the system, each shown in itself; a text field when they can't be listed -->
            <BaseSelect
               v-if="state !== 'unavailable'"
               :model-value="family"
               class="form-select font-family"
               :options="familyOptions"
               :loading="state === 'loading'"
               :placeholder="t('application.chooseInstalledFont')"
               :aria-label="t('application.fontFamily')"
               searchable
               @open="loadFamilies"
               @update:model-value="emit('update:family', $event)"
            >
               <template #option="{ option }">
                  <span :style="{ fontFamily: quoteFontFamily(option.label) }">{{ option.label }}</span>
               </template>
            </BaseSelect>
            <input
               v-else
               class="form-input font-family"
               type="text"
               :value="family"
               :placeholder="t('application.installedFontName')"
               :aria-label="t('application.fontFamily')"
               spellcheck="false"
               @change="emit('update:family', ($event.target as HTMLInputElement).value)"
            >
         </template>
      </div>
   </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import { FontMode, listLocalFontFamilies, quoteFontFamily } from '@/libs/fonts';

const props = defineProps<{
   label: string;
   mode: FontMode;
   family: string;
   /** Name of the bundled font, shown in the default option */
   defaultFont: string;
   /** Lists only the monospace fonts */
   monospace?: boolean;
}>();

const emit = defineEmits(['update:mode', 'update:family']);

const { t } = useI18n();

const modes = computed<{ code: FontMode; name: string }[]>(() => [
   { code: 'default', name: t('application.defaultFont', { font: props.defaultFont }) },
   { code: 'system', name: t('application.systemFont') },
   { code: 'custom', name: t('application.customFont') }
]);

const families = ref<string[]>([]);
const state = ref<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');

/** The chosen family stays an option even when it isn't installed (anymore) */
const familyOptions = computed(() => {
   const list = !props.family || families.value.includes(props.family)
      ? families.value
      : [props.family, ...families.value];
   return list.map(family => ({ value: family, label: family }));
});

const loadFamilies = async () => {
   if (state.value !== 'idle') return;
   state.value = 'loading';
   const list = await listLocalFontFamilies(props.monospace);
   if (list?.length) {
      families.value = list;
      state.value = 'ready';
   }
   else state.value = 'unavailable';
};

const selectMode = (mode: FontMode) => {
   emit('update:mode', mode);
   if (mode === 'custom') loadFamilies();
};

onMounted(() => {
   if (props.mode === 'custom') loadFamilies();
});
</script>

<style lang="scss" scoped>
.font-controls {
  display: flex;
  gap: 0.4rem;

  // Half width each, also while the family is hidden: the rows stay aligned
  .font-mode,
  .font-family {
    flex: 0 0 calc(50% - 0.2rem);
    min-width: 0;
  }
}
</style>
