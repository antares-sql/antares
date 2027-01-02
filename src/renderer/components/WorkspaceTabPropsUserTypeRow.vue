<template>
   <div
      ref="root"
      class="tr"
      :class="{ 'is-added': marks?.isAdded, 'has-removed-above': marks?.removedAbove, 'has-removed-below': marks?.removedBelow }"
      :title="removedItems.length ? t('database.removedItems', { names: removedItems.join(', ') }) : undefined"
      role="row"
      @contextmenu.prevent="!editing ? emit('contextmenu', $event) : null"
   >
      <div
         class="td p-0"
         role="cell"
         tabindex="0"
      >
         <div :class="isSortable ? 'row-draggable' : 'row-fixed'">
            <BaseIcon
               v-if="isSortable"
               icon-name="grip"
               :size="22"
               class="row-draggable-icon"
            />
            {{ order }}
         </div>
      </div>
      <template v-for="column in columns" :key="column.field">
         <div
            v-if="column.field === 'isArray'"
            class="td p-0"
            :class="{ 'is-changed': marks?.cells.has('isArray') }"
            role="cell"
            tabindex="0"
         >
            <label class="form-checkbox">
               <input
                  type="checkbox"
                  :checked="type.isArray"
                  :aria-label="column.label"
                  @change="changeType({ isArray: ($event.target as HTMLInputElement).checked })"
               >
               <i class="form-icon" />
            </label>
         </div>
         <div
            v-else
            class="td p-0"
            :class="{
               'text-uppercase': column.field === 'type' && !isIdentifier,
               'type-int': column.field === 'length',
               'is-error': problem === column.field,
               'is-changed': marks?.cells.has(column.field)
            }"
            role="cell"
            tabindex="0"
            :data-field="column.field"
            @keydown="editFromKeyboard($event, column.field)"
         >
            <span
               v-if="editing !== column.field"
               class="cell-content"
               :class="[
                  column.field === 'type' ? columnTypeClass(type.name) : '',
                  {'cell-placeholder': !cellValue(column.field) && column.placeholder}
               ]"
               :title="cellValue(column.field)"
               @dblclick="edit(column.field)"
            >{{ cellValue(column.field) || column.placeholder }}</span>
            <BaseSelect
               v-else-if="column.field === 'type'"
               v-model="editingContent"
               :options="typeOptions"
               group-label="group"
               group-values="types"
               option-label="name"
               option-track-by="name"
               class="form-select editable-field pl-1 pr-4 small-select"
               :class="{'text-uppercase': !isIdentifier}"
               :aria-label="column.label"
               @blur="editOFF"
            />
            <input
               v-else
               v-model="editingContent"
               type="text"
               class="editable-field form-input input-sm px-1"
               :aria-label="column.label"
               :placeholder="column.placeholder"
               :aria-invalid="problem === column.field || null"
               @input="column.field === 'length' && cleanEditedLength()"
               @keydown.enter.prevent="closeEditor"
               @keydown.esc.stop.prevent="cancelEditor"
               @blur="editOFF"
            >
         </div>
      </template>
   </div>
</template>

<script setup lang="ts">
import { TypesGroup } from 'common/interfaces/antares';
import { computed, nextTick, onMounted, PropType, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { columnTypeClass } from '@/libs/columnType';
import { cleanLength, joinFullType, splitFullType } from '@/libs/typeLength';
import { UserTypeItemMarks } from '@/libs/userTypeChanges';
import { UserTypeColumn, UserTypeField, UserTypeItem } from '@/libs/userTypeItems';

const { t } = useI18n();

const props = defineProps({
   item: { type: Object as PropType<UserTypeItem>, required: true },
   order: Number,
   columns: { type: Array as PropType<UserTypeColumn[]>, required: true },
   dataTypes: { type: Array as PropType<TypesGroup[]>, default: (): TypesGroup[] => [] },
   isSortable: Boolean,
   /** Row just added: its name is edited at once */
   editOnMount: Boolean,
   /** Cell that prevents saving, once the save has been refused */
   problem: String as PropType<UserTypeField>,
   /** Unsaved changes of the item, if any */
   marks: { type: Object as PropType<UserTypeItemMarks>, default: undefined }
});

/** `change` has the changed fields of the item */
const emit = defineEmits(['contextmenu', 'change']);

const removedItems = computed(() => [...props.marks?.removedAbove ?? [], ...props.marks?.removedBelow ?? []]);

const root = ref<HTMLElement>(null);
const editing: Ref<UserTypeField> = ref(null);
const editingContent = ref('');
let originalContent = '';
let returnFocusToCell = false;

const type = computed(() => splitFullType(props.item.type || ''));

/** The server returns the types in lower case, the catalog has the built-in ones in upper case */
const catalogType = (name: string) => props.dataTypes
   .flatMap(group => group.types.map(type => ({ ...type, group: group.group })))
   .find(type => type.name === name || (type.group !== 'user-defined' && type.name === name.toUpperCase()));

const typeInfo = computed(() => catalogType(type.value.name));
const typeName = computed(() => typeInfo.value?.name ?? type.value.name);
/** User-defined types can be quoted or schema-qualified: shown as they are */
const isIdentifier = computed(() => typeInfo.value?.group === 'user-defined' || /[".]/.test(type.value.name));
/** A type missing from the catalog (e.g. `timestamp(3) without time zone`) is kept as first option */
const typeOptions = computed(() => typeInfo.value || !typeName.value
   ? props.dataTypes
   : [{ group: '', types: [{ name: typeName.value }] } as TypesGroup, ...props.dataTypes]);

const cellValue = (field: UserTypeField): string => {
   if (field === 'type') return typeName.value;
   if (field === 'length') return type.value.length.replace(/,\s*/, ', ');
   return (field === 'isArray' ? '' : props.item[field]) || '';
};

/** Written as the server does, so choosing the same type again is not a change */
const changeType = (patch: Partial<ReturnType<typeof splitFullType>>) => {
   emit('change', { type: joinFullType({ ...type.value, ...patch }) });
};

const cleanEditedLength = () => {
   editingContent.value = cleanLength(editingContent.value, !!typeInfo.value?.scale);
};

const cellOf = (field: UserTypeField) => root.value?.querySelector<HTMLElement>(`[data-field="${field}"]`);

const edit = async (field: UserTypeField) => {
   if (field === 'length' && !typeInfo.value?.length) return;
   originalContent = editingContent.value = cellValue(field);
   editing.value = field;
   await nextTick();
   cellOf(field)?.querySelector<HTMLElement>('.editable-field')?.focus();
};

/** Enter or F2 on a focused cell opens its editor, like a double click */
const editFromKeyboard = (event: KeyboardEvent, field: UserTypeField) => {
   if (!['Enter', 'F2'].includes(event.key) || event.target !== event.currentTarget || editing.value) return;
   event.preventDefault();
   edit(field);
};

/** Enter in an inline editor confirms, Escape restores the previous value */
const closeEditor = () => {
   returnFocusToCell = true;
   (document.activeElement as HTMLElement)?.blur();
};

const cancelEditor = () => {
   editingContent.value = originalContent;
   closeEditor();
};

const editOFF = () => {
   const field = editing.value;
   if (!field) return;
   editing.value = null;

   const content = editingContent.value;
   if (content !== originalContent) {
      if (field === 'type') {
         const chosen = catalogType(content);
         // The length is kept only between types that write it in the same way
         const isSameForm = !!chosen?.length && !!chosen.scale === !!typeInfo.value?.scale;
         changeType({
            name: chosen && chosen.group !== 'user-defined' && !content.includes('"') ? content.toLowerCase() : content,
            length: isSameForm ? type.value.length : ''
         });
      }
      else if (field === 'length')
         changeType({ length: content.replace(/\s/g, '').replace(/,+$/, '') });
      else
         emit('change', { [field]: content });
   }

   // Back to the cell after Enter/Escape, or when the editor closed leaving the focus nowhere (e.g. a type chosen with Enter)
   if (isKeyboardModality()) {
      const force = returnFocusToCell;
      nextTick(() => {
         if (force || !document.activeElement || document.activeElement === document.body) cellOf(field)?.focus();
      });
   }
   returnFocusToCell = false;
};

onMounted(() => {
   if (props.editOnMount) edit('name');
});
</script>

<style lang="scss" scoped>
// As the rows of the table editor (WorkspaceTabPropsTableRow)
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

.td {
  vertical-align: top;
}

.td.is-error:not(:focus) {
  box-shadow: inset 0 0 0 1px var(--error);
}

.row-draggable,
.row-fixed {
  position: relative;
  text-align: right;
  padding-left: 28px;
  padding-right: 2px;
}

.row-draggable {
  cursor: grab;

  .row-draggable-icon {
    position: absolute;
    left: 0;
    font-size: 22px;
  }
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

.cell-placeholder {
  color: var(--text-muted);
}
</style>
