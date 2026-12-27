<template>
   <div
      ref="root"
      class="differences"
      tabindex="-1"
   >
      <p class="differences-target">
         {{ t('database.differences.copyTo', { from: sourceName, to: targetName }, tablesCount) }}
         <template v-if="!disabled">
            {{ t('database.differences.nothingWritten') }}
         </template>
      </p>

      <section v-if="pending.length" class="differences-section">
         <h5 class="h6 differences-title">
            <BaseIcon
               :icon-name="unresolvedKeys.length ? 'alert-triangle' : 'check'"
               :class="unresolvedKeys.length ? 'text-error' : 'text-success'"
               :size="18"
            />
            {{ t('database.differences.toSolve') }}
         </h5>
         <fieldset
            v-for="difference in pending"
            :key="difference.key"
            class="differences-question"
            :disabled="disabled"
         >
            <legend>
               <BaseIcon
                  v-if="isSolved(difference)"
                  icon-name="check"
                  class="text-success"
                  :size="16"
               />
               {{ questionText(difference) }}
            </legend>
            <template v-if="difference.code === 'invalidValues'">
               <label v-if="difference.solutions.includes('nullable')" class="form-radio">
                  <input
                     type="radio"
                     :name="difference.key"
                     :checked="solutions[difference.key] === 'nullable'"
                     @change="solve(difference, 'nullable')"
                  ><i class="form-icon" /> {{ t('database.differences.leaveEmpty') }}
               </label>
               <div class="differences-replacement">
                  <label class="form-radio">
                     <input
                        type="radio"
                        :name="difference.key"
                        :checked="isReplaced(difference)"
                        @change="solve(difference, replacements[difference.key] ?? '')"
                     ><i class="form-icon" /> {{ t('database.differences.replaceWith') }}
                  </label>
                  <input
                     class="form-input input-sm"
                     :type="difference.solutions.includes('date') ? 'date' : 'number'"
                     :aria-label="t('database.differences.replaceWith')"
                     :value="replacements[difference.key]"
                     @input="replaceWith(difference, ($event.target as HTMLInputElement).value)"
                  >
               </div>
            </template>
            <div v-else class="differences-replacement">
               <input
                  class="form-input input-sm"
                  type="text"
                  :aria-label="t('database.differences.newName')"
                  :placeholder="t('database.differences.newName')"
                  :value="solutions[difference.key]"
                  @input="solve(difference, ($event.target as HTMLInputElement).value)"
               >
               <button
                  v-if="difference.proposal && solutions[difference.key] !== difference.proposal"
                  type="button"
                  class="btn btn-link btn-sm"
                  @click="solve(difference, difference.proposal)"
               >
                  {{ t('database.differences.useName', { name: difference.proposal }) }}
               </button>
            </div>
         </fieldset>
      </section>

      <section
         v-for="{ level, icon, groups } in sections"
         :key="level"
         class="differences-section"
      >
         <h5 class="h6 differences-title">
            <BaseIcon
               :icon-name="icon"
               :class="level === 'lossy' ? 'text-warning' : 'differences-quiet'"
               :size="18"
            />
            {{ t(`database.differences.${level}`) }}
         </h5>
         <details
            v-for="group in groups"
            :key="group.key"
            class="differences-group"
         >
            <summary>{{ groupText(group, t) }}</summary>
            <ul>
               <li v-for="(item, i) in group.items" :key="i">
                  {{ itemText(item, t) }}
               </li>
            </ul>
         </details>
      </section>

      <p v-if="!pending.length && !sections.length" class="differences-none">
         <BaseIcon
            icon-name="check"
            class="text-success"
            :size="18"
         />
         {{ t('database.differences.none') }}
      </p>

      <details
         class="differences-types"
         @toggle="toggleTypes($event.target as HTMLDetailsElement)"
      >
         <summary class="h6">
            {{ t('database.differences.customizeTypes') }}
         </summary>
         <template v-if="isTypesOpen">
            <BaseSelect
               v-if="preview.model.tables.length > 1"
               v-model="typesTable"
               class="form-select differences-types-table"
               :options="tableOptions"
               :max-visible-options="1000"
               :aria-label="t('database.table')"
            />
            <fieldset class="differences-columns" :disabled="disabled">
               <span class="differences-head">{{ t('database.field') }}</span>
               <span class="differences-head">{{ sourceName }}</span>
               <span class="differences-head">{{ targetName }}</span>
               <span class="differences-head">{{ t('database.length') }}</span>
               <span />
               <template v-for="column in typedColumns" :key="`${typesTable}.${column.name}`">
                  <span class="cut-text" :title="column.name">{{ column.name }}</span>
                  <span
                     class="cut-text"
                     :class="columnTypeClass(column.from)"
                     :title="column.from"
                  >{{ column.from }}</span>
                  <BaseSelect
                     class="form-select select-sm"
                     :model-value="column.choice.name"
                     :options="column.options"
                     group-label="group"
                     group-values="types"
                     option-label="name"
                     option-track-by="name"
                     :max-visible-options="1000"
                     :disabled="disabled"
                     :title="column.choice.name"
                     :aria-label="t('database.columnTypeOf', { column: column.name })"
                     @update:model-value="changeType(column, $event)"
                  >
                     <template #value="{ option }">
                        <span :class="columnTypeClass(option.label)">{{ option.label }}</span>
                     </template>
                  </BaseSelect>
                  <input
                     v-if="column.takesSize"
                     class="form-input input-sm"
                     type="text"
                     spellcheck="false"
                     :aria-label="t('database.columnLengthOf', { column: column.name })"
                     :value="column.choice.size"
                     @change="changeSize(column, $event.target as HTMLInputElement)"
                  >
                  <span v-else class="differences-quiet">—</span>
                  <button
                     v-if="column.isChanged"
                     type="button"
                     class="btn btn-link btn-sm differences-undo"
                     :title="t('database.differences.useName', { name: column.proposed })"
                     :aria-label="`${column.name}: ${t('database.differences.useName', { name: column.proposed })}`"
                     @click="undoType(column, $event.currentTarget as HTMLElement)"
                  >
                     <BaseIcon icon-name="undo" :size="16" />
                  </button>
                  <span v-else />
               </template>
            </fieldset>
         </template>
      </details>
   </div>
</template>

<script setup lang="ts">
import { ConversionChoices, ConversionPreview, Difference } from 'common/interfaces/conversion';
import { clientNames } from 'common/libs/clientNames';
import { convertSchema } from 'common/libs/conversion/convertSchema';
import { isTypeSize, TypeChooser } from 'common/libs/conversion/typeChoice';
import { computed, nextTick, PropType, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { columnTypeClass } from '@/libs/columnType';
import { DIFFERENCE_LEVELS, groupDifferences, groupText, itemText } from '@/libs/differences';

/** What is not the same in the engine a schema is copied to, with the choices of the user. Nothing was written yet */
const props = defineProps({
   preview: { type: Object as PropType<ConversionPreview>, required: true },
   disabled: { type: Boolean, default: false },
   modelValue: { type: Object as PropType<ConversionChoices>, required: true }
});
const emit = defineEmits(['update:modelValue', 'update:unresolved']);
const { t } = useI18n();

const ICONS = { lossy: 'alert-triangle', excluded: 'circle-minus', adapted: 'info' };

const root = ref<HTMLElement>(null);
const convert = (choices: ConversionChoices) => convertSchema(props.preview.model, props.preview.target, props.preview.facts, choices);

const sourceName = computed(() => clientNames.get(props.preview.model.client));
const targetName = computed(() => clientNames.get(props.preview.target.client));
const tablesCount = computed(() => props.preview.model.tables.length);

const solutions = computed(() => props.modelValue.solutions ?? {});
const converted = computed(() => convert(props.modelValue));
/** All the questions, also the ones already answered: they stay where they are */
const pending = computed(() => convert({ types: props.modelValue.types }).differences.filter(({ level }) => level === 'unresolved'));
const unresolvedKeys = computed(() => converted.value.differences.filter(({ level }) => level === 'unresolved').map(({ key }) => key));
watch(unresolvedKeys, keys => emit('update:unresolved', keys.length), { immediate: true });

const sections = computed(() => DIFFERENCE_LEVELS
   .map(level => ({ level, icon: ICONS[level], groups: groupDifferences(converted.value.differences, level) }))
   .filter(({ groups }) => groups.length));

const isSolved = ({ key }: Difference) => !unresolvedKeys.value.includes(key);
const solve = ({ key }: Difference, solution: string) =>
   emit('update:modelValue', { ...props.modelValue, solutions: { ...solutions.value, [key]: solution } });

const questionText = ({ code, table, column, name, count }: Difference) => {
   const place = [table, column].filter(Boolean).join('.');
   return code === 'invalidValues'
      ? t('database.differences.invalidValues', { place, n: count, engine: targetName.value }, count)
      : t('database.differences.nameNotAllowed', { name, place, engine: targetName.value });
};

/** Values typed, kept if the other answer is chosen */
const replacements = ref<Record<string, string>>({});
const isReplaced = ({ key }: Difference) => solutions.value[key] !== undefined && solutions.value[key] !== 'nullable';
const replaceWith = (difference: Difference, value: string) => {
   replacements.value[difference.key] = value;
   solve(difference, value);
};

// Types
const isTypesOpen = ref(false);
/** It's the last section: what it opens would be out of sight */
const toggleTypes = async (section: HTMLDetailsElement) => {
   isTypesOpen.value = section.open;
   await nextTick();
   if (section.open) section.scrollIntoView();
};
const typesTable = ref(props.preview.model.tables[0]?.name);
const tableOptions = computed(() => props.preview.model.tables.map(({ name }) => ({ value: name, label: name })));
const proposals = computed(() => convert({ solutions: props.modelValue.solutions }).tables);
const types = computed(() => new TypeChooser(props.preview.target));
const typedColumns = computed(() => {
   const model = props.preview.model.tables.find(({ name }) => name === typesTable.value);
   const proposed = proposals.value.find(({ source }) => source === typesTable.value);
   const chosen = props.modelValue.types?.[typesTable.value] ?? {};
   return (model?.columns ?? []).map(column => {
      const { name, type } = column;
      const proposal = proposed.columns.find(({ source }) => source === name).type;
      const choice = types.value.split(chosen[name] ?? proposal);
      return {
         name,
         column,
         from: type,
         proposed: proposal,
         type: chosen[name] ?? proposal,
         choice,
         takesSize: !!choice.size || types.value.takesSize(choice.name),
         options: types.value.isKnown(choice.name) ? types.value.groups : [{ name: choice.name }, ...types.value.groups],
         isChanged: !!chosen[name]
      };
   });
});
type TypedColumn = (typeof typedColumns.value)[number];

/** The proposed one is not a choice: it follows the other answers */
const setType = ({ name, proposed }: TypedColumn, type: string) => {
   const table = { ...props.modelValue.types?.[typesTable.value] };
   if (type === proposed) delete table[name];
   else table[name] = type;
   emit('update:modelValue', { ...props.modelValue, types: { ...props.modelValue.types, [typesTable.value]: table } });
};
const undoType = (typed: TypedColumn, button: HTMLElement) => {
   // The button goes away: who uses the keyboard goes on from the type
   const cells = [...button.parentElement.children];
   const select = cells[cells.indexOf(button) - 2];
   setType(typed, typed.proposed);
   if (isKeyboardModality()) select.querySelector('input').focus();
};
const changeType = (typed: TypedColumn, name: string) => {
   if (name === typed.choice.name) return;
   const isProposed = name === types.value.split(typed.proposed).name;
   setType(typed, isProposed ? typed.proposed : types.value.change(typed.type, name, typed.column, props.preview.facts[typesTable.value]?.[typed.name]));
};
/** Empty: back to the size of the type */
const changeSize = (typed: TypedColumn, input: HTMLInputElement) => {
   const { name } = typed.choice;
   const proposed = types.value.split(typed.proposed);
   const size = isTypeSize(input.value)
      ? input.value
      : input.value.trim()
         ? typed.choice.size
         : name === proposed.name ? proposed.size : types.value.suggestSize(name, typed.column, props.preview.facts[typesTable.value]?.[typed.name]);
   const type = types.value.join({ name, size });
   // Also when it doesn't change: what was typed is not there anymore
   input.value = types.value.split(type).size;
   setType(typed, type);
};

defineExpose({ focus: () => root.value?.focus() });
</script>

<style lang="scss" scoped>
.differences {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 0.4rem 0.4rem;
  overflow-wrap: anywhere;
  user-select: text;
}

.differences-target {
  margin-bottom: 0.8rem;
}

.differences-section {
  margin-bottom: 0.8rem;
}

.differences-title {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  margin-bottom: 0.2rem;
}

.differences-quiet {
  color: var(--text-muted);
}

.differences-group,
.differences-question {
  margin: 0 0 0 1.2rem;
}

.differences-group,
.differences-types {
  summary {
    cursor: pointer;
    padding: 0.1rem 0;
  }

  ul {
    margin: 0 0 0.3rem 1.8rem;
  }

  li {
    margin: 0;
  }
}

.differences-question {
  margin-bottom: 0.6rem;

  legend {
    font-size: inherit;
    margin-bottom: 0.1rem;
  }
}

.differences-replacement {
  display: flex;
  align-items: center;
  gap: 0.4rem;

  .form-input {
    width: 12rem;
  }
}

.differences-none {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}

.differences-types {
  // The content of a details element doesn't inherit it
  > * {
    box-sizing: border-box;
  }

  > .h6 {
    margin-bottom: 0;
  }
}

.differences-types-table {
  max-width: 50%;
  margin: 0.3rem 0 0.5rem;
}

.differences-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.4fr) 4rem 1.2rem;
  gap: 0.2rem 0.6rem;
  align-items: center;
}

.differences-undo {
  display: flex;
  align-items: center;
  padding: 0;
}

.differences-head {
  color: var(--text-muted);
}
</style>
