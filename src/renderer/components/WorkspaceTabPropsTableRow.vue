<template>
   <div
      class="tr"
      :class="{ 'is-added': marks?.isAdded, 'has-removed-above': marks?.removedAbove, 'has-removed-below': marks?.removedBelow }"
      :title="removedFields.length ? t('database.removedFields', { names: removedFields.join(', ') }, removedFields.length) : undefined"
      role="row"
      @contextmenu.prevent="!editingField ? emit('contextmenu', $event, localRow._antares_id) : null"
   >
      <div
         class="td p-0"
         :class="{ 'is-changed': isMarked('order') }"
         role="cell"
         tabindex="0"
      >
         <div :class="customizations.sortableFields ? 'row-draggable' : 'text-center'">
            <BaseIcon
               v-if="customizations.sortableFields"
               icon-name="grip"
               :size="22"
               class="row-draggable-icon"
            />
            {{ localRow.order }}
         </div>
      </div>
      <div
         class="td td-keys p-0"
         :class="{ 'is-changed': isMarked('keys') }"
         role="cell"
         tabindex="0"
      >
         <div class="text-center" :style="'display: flex; justify-content: center; align-items: center'">
            <div
               v-for="(index, i) in indexes"
               :key="`${index.name}-${i}`"
               :title="index.type"
               class="p-vcentered"
            >
               <BaseIcon
                  icon-name="key"
                  :size="14"
                  class="d-inline-block column-key c-help"
                  :class="`key-${index.type}`"
               />
            </div>
            <div
               v-for="foreign in foreigns"
               :key="foreign"
               :title="foreign"
               class="p-vcentered"
            >
               <BaseIcon
                  class="d-inline-block c-help"
                  icon-name="key+arrow"
                  :size="14"
               />
            </div>
         </div>
      </div>
      <div
         class="td p-0"
         :class="{ 'is-changed': isMarked('name') }"
         role="cell"
         tabindex="0"
         @keydown="editFromKeyboard($event, localRow.name, 'name')"
      >
         <span
            v-if="!isInlineEditor.name"
            class="cell-content"
            @dblclick="editON($event, localRow.name , 'name')"
         >
            {{ localRow.name }}
         </span>
         <input
            v-else
            ref="editField"
            v-model="editingContent"
            type="text"
            autofocus
            class="editable-field form-input input-sm px-1"
            :aria-label="t('general.name')"
            @keydown.enter.prevent="closeEditor"
            @keydown.esc.stop.prevent="cancelEditor"
            @blur="editOFF"
         >
      </div>
      <div
         class="td p-0"
         :class="{ 'text-uppercase': !isUserType, 'is-changed': isMarked('type') }"
         role="cell"
         tabindex="0"
         @keydown="editFromKeyboard($event, typeOption(localRow.type), 'type')"
      >
         <span
            v-if="!isInlineEditor.type"
            class="cell-content text-left"
            :class="columnTypeClass(localRow.type)"
            @dblclick="editON($event, typeOption(localRow.type), 'type')"
         >
            {{ localRow.type }}
         </span>
         <BaseSelect
            v-else
            ref="editField"
            v-model="editingContent"
            :options="types"
            group-label="group"
            group-values="types"
            option-label="name"
            option-track-by="name"
            class="form-select editable-field pl-1 pr-4 small-select text-uppercase"
            :aria-label="t('database.type')"
            @blur="editOFF"
         />
      </div>
      <div
         v-if="customizations.tableArray"
         class="td p-0"
         :class="{ 'is-changed': isMarked('array') }"
         role="cell"
         tabindex="0"
      >
         <label class="form-checkbox">
            <input
               v-model="localRow.isArray"
               type="checkbox"
               :aria-label="t('database.array')"
            >
            <i class="form-icon" />
         </label>
      </div>
      <div
         class="td p-0 type-int"
         :class="{ 'is-changed': isMarked('length') }"
         role="cell"
         tabindex="0"
         @keydown="fieldType?.length && editFromKeyboard($event, localLength, 'length')"
      >
         <template v-if="fieldType?.length">
            <span
               v-if="!isInlineEditor.length"
               class="cell-content"
               @dblclick="editON($event, localLength, 'length')"
            >
               <span v-if="localRow.enumValues">
                  {{ localRow.enumValues }}
               </span>
               <span v-else-if="localRow.numScale">
                  {{ localLength }}, {{ localRow.numScale }}
               </span>
               <span v-else>
                  {{ localLength }}
               </span>
            </span>
            <input
               v-else-if="localRow.enumValues"
               ref="editField"
               v-model="editingContent"
               type="text"
               autofocus
               class="editable-field form-input input-sm px-1"
               :aria-label="t('database.length')"
               @keydown.enter.prevent="closeEditor"
               @keydown.esc.stop.prevent="cancelEditor"
               @blur="editOFF"
            >
            <input
               v-else-if="fieldType.scale"
               ref="editField"
               v-model="editingContent"
               type="text"
               autofocus
               class="editable-field form-input input-sm px-1"
               :aria-label="t('database.length')"
               @keypress="checkLengthScale"
               @keydown.enter.prevent="closeEditor"
               @keydown.esc.stop.prevent="cancelEditor"
               @blur="editOFF"
            >
            <input
               v-else
               ref="editField"
               v-model="editingContent"
               type="number"
               autofocus
               class="editable-field form-input input-sm px-1"
               :aria-label="t('database.length')"
               @keydown.enter.prevent="closeEditor"
               @keydown.esc.stop.prevent="cancelEditor"
               @blur="editOFF"
            >
         </template>
      </div>
      <div
         v-if="customizations.unsigned"
         class="td p-0"
         :class="{ 'is-changed': isMarked('unsigned') }"
         role="cell"
         tabindex="0"
      >
         <label class="form-checkbox">
            <input
               v-model="localRow.unsigned"
               type="checkbox"
               :disabled="!fieldType?.unsigned"
               :aria-label="t('database.unsigned')"
            >
            <i class="form-icon" />
         </label>
      </div>
      <div
         v-if="customizations.nullable"
         class="td p-0"
         :class="{ 'is-changed': isMarked('nullable') }"
         role="cell"
         tabindex="0"
      >
         <label class="form-checkbox">
            <input
               v-model="localRow.nullable"
               type="checkbox"
               :disabled="!isNullable"
               :aria-label="t('database.allowNull')"
            >
            <i class="form-icon" />
         </label>
      </div>
      <div
         v-if="customizations.zerofill"
         class="td p-0"
         :class="{ 'is-changed': isMarked('zerofill') }"
         role="cell"
         tabindex="0"
      >
         <label class="form-checkbox">
            <input
               v-model="localRow.zerofill"
               type="checkbox"
               :disabled="!fieldType.zerofill"
               :aria-label="t('database.zeroFill')"
            >
            <i class="form-icon" />
         </label>
      </div>
      <div
         class="td p-0"
         :class="{ 'is-changed': isMarked('default') }"
         role="cell"
         tabindex="0"
         @keydown="editFromKeyboard($event, localRow.default, 'default')"
      >
         <span class="cell-content" @dblclick="editON($event, localRow.default, 'default')">
            {{ fieldDefault }}
         </span>
      </div>
      <div
         v-if="customizations.comment"
         class="td p-0 type-varchar"
         :class="{ 'is-changed': isMarked('comment') }"
         role="cell"
         tabindex="0"
         @keydown="editFromKeyboard($event, localRow.comment, 'comment')"
      >
         <span
            v-if="!isInlineEditor.comment"
            class="cell-content"
            @dblclick="editON($event, localRow.comment , 'comment')"
         >
            {{ localRow.comment }}
         </span>
         <input
            v-else
            ref="editField"
            v-model="editingContent"
            type="text"
            autofocus
            class="editable-field form-input input-sm px-1"
            :aria-label="t('database.comment')"
            @keydown.enter.prevent="closeEditor"
            @keydown.esc.stop.prevent="cancelEditor"
            @blur="editOFF"
         >
      </div>
      <div
         v-if="customizations.collation"
         class="td p-0"
         :class="{ 'is-changed': isMarked('collation') }"
         role="cell"
         tabindex="0"
         @keydown="fieldType.collation && editFromKeyboard($event, localRow.collation, 'collation')"
      >
         <template v-if="fieldType.collation">
            <span
               v-if="!isInlineEditor.collation"
               class="cell-content"
               @dblclick="editON($event, localRow.collation, 'collation')"
            >
               {{ localRow.collation }}
            </span>
            <BaseSelect
               v-else
               ref="editField"
               v-model="editingContent"
               :options="collations"
               option-label="collation"
               option-track-by="collation"
               :max-visible-options="1000"
               class="form-select small-select pl-1 pr-4 editable-field"
               :aria-label="t('database.collation')"
               @blur="editOFF"
            />
         </template>
      </div>
      <WorkspaceTabPropsTableDefaultModal
         v-if="isDefaultModal"
         :field="localRow"
         :group="fieldType.group"
         :customizations="customizations"
         :can-autoincrement="canAutoincrement"
         :storages="generatedStorages"
         @confirm="applyDefault"
         @hide="hideDefaultModal"
      />
   </div>
</template>

<script setup lang="ts">
import { TableField, TableIndex, TypesGroup } from 'common/interfaces/antares';
import { Customizations } from 'common/interfaces/customizations';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onMounted, Prop, PropType, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import WorkspaceTabPropsTableDefaultModal from '@/components/WorkspaceTabPropsTableDefaultModal.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { DefaultPatch } from '@/libs/columnDefault';
import { columnTypeClass } from '@/libs/columnType';
import { FieldMarks } from '@/libs/tableChanges';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   row: Object as Prop<TableField>,
   dataTypes: {
      type: Array as PropType<TypesGroup[]>,
      default: (): TypesGroup[] => []
   },
   indexes: Array as Prop<TableIndex[]>,
   foreigns: Array as Prop<string[]>,
   customizations: Object as Prop<Customizations>,
   /** Unsaved changes of the field, if any */
   marks: { type: Object as PropType<FieldMarks>, default: undefined }
});

const emit = defineEmits(['contextmenu', 'rename-field']);

const workspacesStore = useWorkspacesStore();

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const { getWorkspace } = workspacesStore;

const localRow: Ref<TableField> = ref({} as TableField);
const isInlineEditor: Ref<TableField> = ref({} as TableField);
const isDefaultModal = ref(false);
const editingContent: Ref<string | number> = ref(null);
const originalContent = ref(null);
const editingField: Ref<keyof TableField> = ref(null);

const isMarked = (column: string) => !!props.marks?.cells.has(column);
const removedFields = computed(() => [...props.marks?.removedAbove ?? [], ...props.marks?.removedBelow ?? []]);

const localLength = computed(() => {
   const localLength = localRow.value.numLength || localRow.value.charLength || localRow.value.datePrecision || localRow.value.numPrecision || 0 as number | true;
   return localLength === true ? null : localLength;
});

/** Built-in types are upper case, user-defined ones can be quoted or schema-qualified: they are matched as they are */
const typeMatches = (name: string, type: string) => !!type && (name === type || name === type.toUpperCase());

const fieldType = computed(() => {
   const fieldType = props.dataTypes.reduce((acc, group) => [...acc, ...group.types], []).filter(type =>
      typeMatches(type.name, localRow.value.type)
   );
   const group = props.dataTypes.filter(group => group.types.some(type =>
      typeMatches(type.name, localRow.value.type))
   );

   return fieldType.length ? { ...fieldType[0], group: group[0].group } : {};
});

/** Storages of generated columns the server supports: the first is the default */
const generatedStorages = computed<string[]>(() => props.customizations.generatedStorages ?? []);

const fieldDefault = computed(() => {
   if (localRow.value.generated) {
      const storage = generatedStorages.value.length > 1 ? ` ${localRow.value.generatedStorage || generatedStorages.value[0]}` : '';
      return `AS (${localRow.value.generated})${storage}`;
   }
   if (localRow.value.autoIncrement) return 'AUTO_INCREMENT';
   if (localRow.value.default === 'NULL') return 'NULL';
   return localRow.value.default;
});

const collations = computed(() => getWorkspace(selectedWorkspace.value).collations);
/** Only some engines number just the fields with a key: in SQL Server an identity needs none */
const autoIncrementNeedsKey = computed(() => ['key', 'primaryKey'].includes(props.customizations.conversion?.autoIncrement));
const canAutoincrement = computed(() => !autoIncrementNeedsKey.value || props.indexes.some(index => ['PRIMARY', 'UNIQUE'].includes(index.type)));
const isNullable = computed(() => props.customizations.nullablePrimary || !props.indexes.some(index => ['PRIMARY'].includes(index.type)));

const isInDataTypes = computed(() => {
   let typeNames: string[] = [];
   for (const group of props.dataTypes) {
      const groupTypeNames = group.types.reduce((acc, curr) => {
         acc.push(curr.name);
         return acc;
      }, []);

      typeNames = [...groupTypeNames, ...typeNames];
   }
   return typeNames.includes(props.row.type);
});

const types = computed(() => {
   const types = [...props.dataTypes];
   if (!isInDataTypes.value)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (types as any).unshift({ name: props.row.type });

   return types;
});

/** Name of the select option of a type: user-defined types are not upper case */
const typeOption = (type: string) => {
   const isOption = types.value.some(group => (group as { name?: string }).name === type || (group.types || []).some(_type => _type.name === type));
   return isOption ? type : type.toUpperCase();
};

const isUserType = computed(() => fieldType.value.group === 'user-defined' || localRow.value.type?.includes('"'));

const initLocalRow = () => {
   Object.keys(localRow.value).forEach(key => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (isInlineEditor as any).value[key] = false;
   });
};

/** Cell whose inline editor is open: it gets the focus back when the editor is closed with Enter or Escape */
let editorCell: HTMLElement = null;
let returnFocusToCell = false;

/** Enter or F2 on a focused cell opens its editor, like a double click */
const editFromKeyboard = (event: KeyboardEvent, content: string | number, field: keyof TableField) => {
   if (!['Enter', 'F2'].includes(event.key) || event.target !== event.currentTarget || editingField.value) return;
   event.preventDefault();
   editON(event, content, field);
};

/** Enter in an inline editor confirms, Escape restores the previous value */
const closeEditor = () => {
   returnFocusToCell = true;
   (document.activeElement as HTMLElement)?.blur();
};

const cancelEditor = () => {
   editingContent.value = originalContent.value;
   closeEditor();
};

const editON = async (event: MouseEvent | KeyboardEvent, content: string | number, field: keyof TableField) => {
   editorCell = (event.target as HTMLElement).closest<HTMLElement>('.td');

   if (field === 'length') {
      if (['integer', 'float', 'binary', 'spatial'].includes(fieldType.value.group)) editingField.value = 'numLength';
      else if (['string', 'unknown'].includes(fieldType.value.group)) editingField.value = 'charLength';
      else if (['other'].includes(fieldType.value.group)) editingField.value = 'enumValues';
      else if (['time'].includes(fieldType.value.group)) editingField.value = 'datePrecision';
   }
   else
      editingField.value = field;

   if (localRow.value.enumValues && field === 'length') {
      editingContent.value = localRow.value.enumValues;
      originalContent.value = localRow.value.enumValues;
   }
   else if (fieldType.value.scale && field === 'length') {
      const scale = localRow.value.numScale !== null ? localRow.value.numScale : 0;
      editingContent.value = `${content}, ${scale}`;
      originalContent.value = `${content}, ${scale}`;
   }
   else {
      editingContent.value = content;
      originalContent.value = content;
   }

   const obj = { [field]: true };
   isInlineEditor.value = { ...isInlineEditor.value, ...obj };

   if (field === 'default')
      isDefaultModal.value = true;
   else {
      await nextTick();
      (event.target as HTMLElement).blur();
      await nextTick();
      document.querySelector<HTMLInputElement>('.editable-field').focus();
   }
};

const editOFF = () => {
   if (editingField.value === 'name')
      emit('rename-field', { old: localRow.value[editingField.value], new: editingContent.value });

   if (editingField.value === 'numLength' && fieldType.value.scale) {
      const [length, scale] = (editingContent.value as string).split(',');
      localRow.value.numLength = +length;
      localRow.value.numScale = scale ? +scale : null;
   }
   else
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (localRow.value as any)[editingField.value] = editingContent.value;

   if (editingField.value === 'type' && editingContent.value !== originalContent.value) {
      localRow.value.numLength = null;
      localRow.value.numScale = null;
      localRow.value.charLength = null;
      localRow.value.datePrecision = null;
      localRow.value.enumValues = '';

      if (fieldType.value.length) {
         if (['integer', 'float', 'binary', 'spatial'].includes(fieldType.value.group)) localRow.value.numLength = 10;
         if (['string'].includes(fieldType.value.group)) localRow.value.charLength = 20;
         if (['time'].includes(fieldType.value.group)) localRow.value.datePrecision = 0;
         if (['other'].includes(fieldType.value.group)) localRow.value.enumValues = '\'valA\',\'valB\'';
      }

      if (!fieldType.value.collation)
         localRow.value.collation = null;

      if (!fieldType.value.unsigned)
         localRow.value.unsigned = false;

      if (!fieldType.value.zerofill)
         localRow.value.zerofill = false;
   }
   closeEditing();
};

/** Closes the editor of the row, giving the focus back to its cell when it was opened from the keyboard */
const closeEditing = () => {
   Object.keys(isInlineEditor.value).forEach(key => {
      isInlineEditor.value = { ...isInlineEditor.value, [key]: false };
   });

   editingContent.value = null;
   originalContent.value = null;
   editingField.value = null;

   // Back to the cell after Enter/Escape, or when the editor closed leaving the focus nowhere (e.g. a type chosen with Enter)
   if (isKeyboardModality() && editorCell?.isConnected) {
      const cell = editorCell;
      const force = returnFocusToCell;
      nextTick(() => {
         if (force || !document.activeElement || document.activeElement === document.body) cell.focus();
      });
   }
   returnFocusToCell = false;
};

const checkLengthScale = (e: KeyboardEvent & { target: HTMLInputElement }) => {
   e = (e) || window.event as KeyboardEvent & { target: HTMLInputElement };
   const charCode = (e.which) ? e.which : Number(e.code);

   if (((charCode > 31 && (charCode < 48 || charCode > 57)) && charCode !== 44) || (charCode === 44 && e.target.value.includes(',')))
      e.preventDefault();
   else
      return true;
};

const applyDefault = (patch: DefaultPatch) => {
   Object.assign(localRow.value, patch);
};

/** Also when closed without confirming: the editing state is reset, or the cells could not be edited again */
const hideDefaultModal = () => {
   isDefaultModal.value = false;
   closeEditing();
};

watch(localRow, () => {
   initLocalRow();
});

watch(() => props.row, () => {
   localRow.value = props.row;
});

// Only when the indexes change: they come after the fields, and a row without its key yet would lose its AUTO_INCREMENT
watch(canAutoincrement, can => {
   if (!can) localRow.value.autoIncrement = false;
});

watch(isNullable, can => {
   if (!can) localRow.value.nullable = false;
});

onMounted(() => {
   localRow.value = props.row;
   initLocalRow();
   isInlineEditor.value.length = false;
});
</script>

<style lang="scss" scoped>
.editable-field {
  margin: 0;
  border: none;
  line-height: 1;
  width: 100%;
  position: absolute;
  left: 0;
  right: 0;
  max-height: 21px;
  border-radius: calc(var(--radius) / 2);
  font-size: 0.7rem;
}

// Text at the top of the cell, where the input that edits it starts (WorkspaceTabQueryTableRow), and not on the
// baseline of the row, that can be a fraction of a pixel lower
.td {
  vertical-align: top;
}

.row-draggable {
  position: relative;
  text-align: right;
  padding-left: 28px;
  padding-right: 2px;
  cursor: grab;

  .row-draggable-icon {
    position: absolute;
    left: 0;
    font-size: 22px;
  }
}

// Icons only: on the row baseline they would sit above the text, centered they follow the row
.td-keys {
  vertical-align: middle;
}

.table-column-title {
  display: flex;
  align-items: center;
}

// As tall as a line of text and centered in it, so it doesn't depend on how the cell is aligned
.form-checkbox {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 1lh;
  min-height: auto;
  padding: 0;
  margin: 0;
  line-height: inherit;

  .form-icon {
    position: relative;
    top: auto;
    left: auto;
    flex: none;
  }
}

.cell-content {
  display: block;
  padding: 0 0.2rem;
  min-height: 0.8rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
</style>
