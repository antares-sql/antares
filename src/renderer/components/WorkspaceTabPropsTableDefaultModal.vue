<template>
   <ConfirmModal
      :confirm-text="t('general.confirm')"
      size="medium"
      class="options-modal"
      :split-height="splitHeight"
      @confirm="confirm"
      @hide="emit('hide')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               class="mr-1"
               icon-name="list+pencil"
               :size="24"
            />
            <span class="cut-text">{{ t('database.default') }} "{{ field.name }}"</span>
         </div>
      </template>
      <template #sidebar>
         <div v-listbox="t('database.default')" class="modal-sidebar-list pr-1">
            <div
               v-for="kind in kinds"
               :key="kind.type"
               class="tile tile-centered side-item mb-1 py-1 px-2"
               :class="{
                  'selected-element': draft.type === kind.type,
                  'c-hand': !kind.disabled,
                  'disabled': kind.disabled
               }"
               role="option"
               :aria-selected="draft.type === kind.type"
               :aria-disabled="kind.disabled ? 'true' : null"
               @click="!kind.disabled && (draft.type = kind.type)"
            >
               <div class="tile-icon">
                  <BaseIcon :icon-name="kind.icon" :size="18" />
               </div>
               <div class="tile-content">
                  <div class="tile-title">
                     {{ kind.label }}
                  </div>
                  <small
                     v-if="kind.disabled"
                     class="tile-subtitle d-block cut-text text-gray"
                  >{{ t('database.autoIncrementNeedsIndex') }}</small>
               </div>
            </div>
         </div>
      </template>
      <template #body>
         <form @submit.prevent="submit">
            <p class="kind-hint">
               {{ selectedKind.hint }}
            </p>
            <div v-if="draft.type === 'custom'" class="form-group">
               <label class="form-label">{{ t('general.value') }}</label>
               <input
                  v-model="draft.custom"
                  class="form-input mono"
                  type="text"
               >
            </div>
            <div v-else-if="draft.type === 'expression'" class="form-group">
               <div class="expression-header">
                  <label class="form-label" for="column-default-expression">{{ t('database.expression') }}</label>
                  <button
                     v-for="suggestion in suggestions"
                     :key="suggestion"
                     type="button"
                     class="btn btn-dark btn-sm mono"
                     @click="draft.expression = suggestion"
                  >
                     {{ suggestion }}
                  </button>
               </div>
               <input
                  id="column-default-expression"
                  v-model="draft.expression"
                  class="form-input mono"
                  type="text"
               >
            </div>
            <template v-else-if="draft.type === 'generated'">
               <div class="form-group">
                  <label class="form-label">{{ t('database.expression') }}</label>
                  <input
                     v-model="draft.generated"
                     class="form-input mono"
                     type="text"
                  >
               </div>
               <div v-if="storages.length > 1" class="form-group">
                  <label class="form-label">{{ t('database.generationStorage') }}</label>
                  <BaseSelect
                     v-model="draft.storage"
                     :options="storages"
                     class="form-select"
                  />
               </div>
            </template>
            <div v-if="customizations.onUpdate && hasOnUpdate(draft.type)" class="form-group">
               <label class="form-label">{{ t('database.onUpdate') }}</label>
               <input
                  v-model="draft.onUpdate"
                  class="form-input mono"
                  type="text"
               >
            </div>
            <div class="form-group">
               <label class="form-label">{{ t('database.sqlPreview') }}</label>
               <div aria-live="polite">
                  <BaseCodePreview
                     v-if="preview"
                     :code="preview"
                     :dialect="customizations.sqlDialect"
                     :line-numbers="false"
                  />
                  <p v-else class="text-gray mb-0">
                     {{ t('database.noDefault') }}
                  </p>
               </div>
            </div>
            <!-- Enter in a field confirms -->
            <button type="submit" class="d-none" />
         </form>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { TableField } from 'common/interfaces/antares';
import { computed, PropType, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseCodePreview from '@/components/BaseCodePreview.vue';
import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import {
   applyDraft,
   DefaultDraft,
   DefaultKind,
   defaultPreview,
   draftFromField,
   expressionSuggestions,
   hasOnUpdate
} from '@/libs/columnDefault';

const { t } = useI18n();

const props = defineProps({
   field: { type: Object as PropType<TableField>, required: true },
   /** Data type group of the column (integer, string, time...) */
   group: { type: String, default: '' },
   customizations: { type: Object, required: true },
   canAutoincrement: Boolean,
   /** Storages of generated columns the server supports: the first is the default */
   storages: { type: Array as PropType<string[]>, default: (): string[] => [] }
});

const emit = defineEmits(['confirm', 'hide']);

// As escapeAndQuote(): servers with double-quoted strings (MySQL, MariaDB) read backslashes as escapes
const backslashEscapes = props.customizations.stringsWrapper === '"';

// Built on every opening: closing without confirming drops the changes
const draft: Ref<DefaultDraft> = ref(draftFromField(props.field, props.storages, backslashEscapes));

const kinds = computed(() => {
   const kinds: { type: DefaultKind; label: string; icon: string; hint: string; disabled?: boolean }[] = [
      { type: 'noval', label: t('database.noValue'), icon: 'circle-minus', hint: t('database.noValueHint') },
      { type: 'custom', label: t('database.customValue'), icon: 'text-cursor', hint: t('database.customValueHint') }
   ];
   if (props.customizations.nullable)
      kinds.push({ type: 'null', label: 'NULL', icon: 'null', hint: t('database.nullHint') });
   if (props.customizations.autoIncrement)
      kinds.push({ type: 'autoincrement', label: 'AUTO_INCREMENT', icon: 'sort-asc', hint: t('database.autoIncrementHint'), disabled: !props.canAutoincrement && draft.value.type !== 'autoincrement' });
   kinds.push({ type: 'expression', label: t('database.expression'), icon: 'function', hint: t('database.expressionHint') });
   if (props.customizations.generatedColumns)
      kinds.push({ type: 'generated', label: t('database.generatedColumn'), icon: 'wand', hint: t('database.generatedHint') });
   return kinds;
});

const selectedKind = computed(() => kinds.value.find(kind => kind.type === draft.value.type) ?? kinds.value[0]);

const patch = computed(() => applyDraft(props.field, draft.value, props.group, backslashEscapes));
const preview = computed(() => defaultPreview(patch.value, props.storages));
/** Fits the tallest kind, so the dialog doesn't change size with the selection: two fields and the preview, or one */
const splitHeight = computed(() => props.customizations.onUpdate || props.storages.length > 1 ? '19rem' : '15rem');
const suggestions = computed(() => expressionSuggestions(props.field, props.customizations));

const confirm = () => {
   emit('confirm', patch.value);
};

const submit = () => {
   confirm();
   emit('hide');
};
</script>

<style lang="scss" scoped>
// Single-line items: a whole number of pixels, or the rounding draws icon and name above the center
.side-item .tile-content .tile-title {
  line-height: 1.1rem;
}

.side-item.disabled {
  opacity: 0.5;
  cursor: default;
}

.mono {
  font-family: var(--editor-font-family);
}

.expression-header {
  display: flex;
  align-items: center;
  gap: 0.2rem;

  .form-label {
    flex: 1;
  }
}

.kind-hint {
  margin-bottom: 0.4rem;
  color: var(--text-muted);
}
</style>
