<template>
   <div
      v-show="isVisible"
      ref="root"
      class="workspace-query-tab column col-12 columns col-gapless"
   >
      <div class="workspace-query-runner column col-12">
         <BaseToolbar class="workspace-query-runner-footer">
            <div class="workspace-query-buttons">
               <button
                  class="btn btn-primary btn-sm"
                  :disabled="!isChanged || isReadonly"
                  :class="{'loading':isSaving}"
                  :title="t('general.save')"
                  @click="saveChanges"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="save"
                     :size="24"
                  />
                  <span>{{ t('general.save') }}</span>
               </button>
               <button
                  :disabled="!isChanged"
                  class="btn btn-link btn-sm mr-0"
                  :title="t('database.discardChanges')"
                  @click="clearChanges"
               >
                  <BaseIcon
                     class="mr-1"
                     icon-name="restore"
                     :size="24"
                  />
                  <span>{{ t('general.restore') }}</span>
               </button>

               <template v-if="items">
                  <div class="divider-vert py-3" />

                  <button
                     class="btn btn-dark btn-sm"
                     :disabled="isSaving || isReadonly"
                     :title="addLabel"
                     @click="addItem()"
                  >
                     <BaseIcon
                        class="mr-1"
                        icon-name="list+plus"
                        :size="24"
                     />
                     <span>{{ t('general.add') }}</span>
                  </button>
               </template>
            </div>
         </BaseToolbar>
         <div v-if="localType" class="container">
            <div class="columns mb-4">
               <div class="column col-auto">
                  <div class="form-group" :class="{'has-error': hasProblem(localType, 'name')}">
                     <label class="form-label">{{ t('general.name') }}</label>
                     <input
                        ref="firstInput"
                        v-model="localType.name"
                        class="form-input"
                        :class="{'is-changed': isMarked('name')}"
                        type="text"
                        :aria-invalid="hasProblem(localType, 'name') || null"
                     >
                     <p v-if="hasProblem(localType, 'name')" class="form-input-hint mb-0">
                        {{ t('users.nameRequired') }}
                     </p>
                  </div>
               </div>
               <div class="column col-auto">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.kind') }}</label>
                     <BaseSelect
                        v-model="localType.kind"
                        :options="kinds"
                        option-label="label"
                        option-track-by="value"
                        :disabled="!isNew"
                        class="form-select"
                        :class="{'is-changed': isMarked('kind')}"
                     />
                  </div>
               </div>
               <div v-if="['domain', 'range'].includes(localType.kind)" class="column col-auto">
                  <div class="form-group" :class="{'has-error': hasProblem(localType, 'baseType')}">
                     <label class="form-label">{{ localType.kind === 'domain' ? t('database.baseType') : t('database.subtype') }}</label>
                     <BaseSelect
                        v-model="baseTypeName"
                        :options="subtypeOptions"
                        group-label="group"
                        group-values="types"
                        option-label="name"
                        option-track-by="name"
                        :disabled="!isNew"
                        :title="!isNew ? t('database.typeNotChangeable') : ''"
                        class="form-select subtype-select"
                        :class="{'text-uppercase': !isIdentifierSubtype}"
                     />
                     <p v-if="hasProblem(localType, 'baseType')" class="form-input-hint mb-0">
                        {{ t('database.chooseType') }}
                     </p>
                  </div>
               </div>
               <div v-if="localType.kind === 'domain' && baseTypeInfo?.length" class="column col-auto">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.length') }}</label>
                     <input
                        :value="baseTypeLength"
                        class="form-input type-length"
                        type="text"
                        :placeholder="isNew ? (baseTypeInfo.scale ? '10, 2' : '50') : ''"
                        :disabled="!isNew"
                        :title="!isNew ? t('database.typeNotChangeable') : ''"
                        @input="setBaseTypeLength"
                     >
                  </div>
               </div>
               <template v-if="localType.kind === 'domain'">
                  <div class="column col-12 p-0" />
                  <div class="column col-auto">
                     <div class="form-group">
                        <label class="form-label">{{ t('database.default') }}</label>
                        <input
                           v-model="localType.default"
                           class="form-input"
                           :class="{'is-changed': isMarked('default')}"
                           type="text"
                           :placeholder="t('database.expression')"
                        >
                     </div>
                  </div>
                  <div class="column col-auto">
                     <div class="form-group">
                        <label class="form-label">&nbsp;</label>
                        <label class="form-checkbox" :class="{'is-changed': isMarked('notNull')}">
                           <input v-model="localType.notNull" type="checkbox"><i class="form-icon" /> NOT NULL
                        </label>
                     </div>
                  </div>
               </template>
               <div class="column type-comment">
                  <div class="form-group">
                     <label class="form-label">{{ t('database.comment') }}</label>
                     <input
                        v-model="localType.comment"
                        class="form-input"
                        :class="{'is-changed': isMarked('comment')}"
                        type="text"
                     >
                  </div>
               </div>
            </div>
         </div>
      </div>
      <!-- As the fields of a new table -->
      <div
         ref="itemsWrapper"
         class="workspace-query-results column col-12 p-relative"
         :style="{ height: `${itemsHeight}px` }"
      >
         <BaseLoader v-if="isLoading" />
         <div v-if="items && !items.length" class="empty">
            <p class="h6 empty-subtitle">
               {{ emptyLabel }}
            </p>
            <div v-if="!isReadonly" class="empty-action">
               <button class="btn btn-gray d-flex" @click="addItem()">
                  <BaseIcon
                     class="mr-2"
                     icon-name="list+plus"
                     :size="24"
                  />
                  {{ addLabel }}
               </button>
            </div>
         </div>
         <template v-else-if="items">
            <p v-if="itemsProblem" class="user-type-info text-error">
               {{ itemsProblem }}
            </p>
            <p v-else-if="itemsInfo" class="user-type-info">
               {{ itemsInfo }}
            </p>
            <div
               ref="itemsTable"
               class="table table-hover"
               :class="{ 'fixed-columns': isFixed }"
               role="table"
               :aria-label="itemsLabel"
            >
               <div class="thead" role="rowgroup">
                  <div class="tr" role="row">
                     <div class="th" role="columnheader">
                        <div class="text-right">
                           {{ t('database.order') }}
                        </div>
                     </div>
                     <div
                        v-for="column in columns"
                        :key="column.field"
                        class="th"
                        role="columnheader"
                        tabindex="0"
                        :title="column.label"
                        @contextmenu.prevent="headerContext = { event: $event, column: column.field }"
                     >
                        <div
                           class="column-resizable"
                           :class="{'min-100': !['isArray', 'length'].includes(column.field), 'column-clause': column.field === 'clause'}"
                           :style="{ width: columnWidths[column.field] ? `${columnWidths[column.field]}px` : undefined }"
                        >
                           <div class="table-column-title">
                              <span class="table-column-name">{{ column.label }}</span>
                           </div>
                        </div>
                        <BaseColumnResizer
                           @resize="setColumnWidth(column.field, $event)"
                           @fit="fitColumn(column.field)"
                        />
                     </div>
                  </div>
               </div>
               <Draggable
                  :key="localType.kind"
                  :list="items"
                  class="tbody"
                  role="rowgroup"
                  :item-key="itemKey"
                  handle=".row-draggable"
                  :move="canDrop"
               >
                  <template #item="{element, index}">
                     <WorkspaceTabPropsUserTypeRow
                        :item="element"
                        :order="index + 1"
                        :columns="columns"
                        :data-types="columnTypes"
                        :is-sortable="isSortable(element)"
                        :edit-on-mount="itemKey(element) === addedKey"
                        :problem="itemProblem(index)"
                        :marks="itemMarks[index]"
                        @change="Object.assign(element, $event)"
                        @contextmenu="openContext($event, element)"
                     />
                  </template>
               </Draggable>
            </div>
         </template>
      </div>
      <p class="text-assistive m-0" role="alert">
         {{ alertText }}
      </p>
      <HeaderContext
         v-if="headerContext"
         :context-event="headerContext.event"
         :can-choose-columns="false"
         :can-hide="false"
         :has-hidden="false"
         @action="fitColumn(headerContext.column)"
         @close-context="headerContext = null"
      />
      <BaseContextMenu
         v-if="contextItem"
         :context-event="contextEvent"
         @close-context="contextItem = null"
      >
         <template v-if="localType.kind !== 'domain'">
            <div
               class="context-element"
               :class="{'disabled': !canMove(-1)}"
               @click="moveItem(-1)"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="arrow-up"
                     :size="18"
                  /> {{ t('general.moveUp') }}</span>
            </div>
            <div
               class="context-element"
               :class="{'disabled': !canMove(1)}"
               @click="moveItem(1)"
            >
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="arrow-down"
                     :size="18"
                  /> {{ t('general.moveDown') }}</span>
            </div>
            <div class="context-separator" role="separator" />
         </template>
         <template v-if="localType.kind !== 'enum'">
            <div class="context-element" @click="duplicateItem">
               <span class="d-flex">
                  <BaseIcon
                     class="mt-1 mr-1"
                     icon-name="copy+plus"
                     :size="18"
                  /> {{ t('general.duplicate') }}</span>
            </div>
            <div class="context-separator" role="separator" />
         </template>
         <div
            class="context-element is-danger"
            :class="{'disabled': !canDelete}"
            @click="deleteItem"
         >
            <span class="d-flex">
               <BaseIcon
                  class="mt-1 mr-1"
                  icon-name="trash"
                  :size="18"
               /> {{ t('general.delete') }}</span>
         </div>
      </BaseContextMenu>
   </div>
</template>

<script setup lang="ts">
import { ConnectionParams, TypesGroup, UserTypeDetails, UserTypeKind } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { ipcRenderer } from 'electron';
import { computed, nextTick, onBeforeUnmount, onMounted, Prop, Ref, ref, toRaw, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import * as Draggable from 'vuedraggable';

import BaseColumnResizer from '@/components/BaseColumnResizer.vue';
import BaseContextMenu from '@/components/BaseContextMenu.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseToolbar from '@/components/BaseToolbar.vue';
import WorkspaceTabPropsUserTypeRow from '@/components/WorkspaceTabPropsUserTypeRow.vue';
import HeaderContext from '@/components/WorkspaceTabQueryTableHeaderContext.vue';
import { useConfirmValidation } from '@/composables/useConfirmValidation';
import { useFieldMarks } from '@/composables/useFieldMarks';
import { useFillHeight } from '@/composables/useFillHeight';
import { useRenderedColumnWidths } from '@/composables/useRenderedColumnWidths';
import UserTypes from '@/ipc-api/UserTypes';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { canMoveInList, moveInList, refocusCell } from '@/libs/moveInList';
import { cleanLength, joinTypeLength, splitTypeLength, tidyTypeLength } from '@/libs/typeLength';
import { userTypeMarks } from '@/libs/userTypeChanges';
import { UserTypeColumn, UserTypeField, UserTypeItem } from '@/libs/userTypeItems';
import { userTypeProblems } from '@/libs/userTypeProblems';
import { useConnectionsStore } from '@/stores/connections';
import { useNotificationsStore } from '@/stores/notifications';
import { useWorkspacesStore, WorkspaceTab } from '@/stores/workspaces';

const { t } = useI18n();

const props = defineProps({
   tabUid: String,
   tab: Object as Prop<WorkspaceTab>,
   connection: Object as Prop<ConnectionParams>,
   /** The tab is shown (its group shows it and the workspace is selected) */
   isVisible: Boolean,
   /** The tab is the one in use: it gets shortcuts, saving and breadcrumbs */
   isActive: Boolean,
   /** Name of the type to edit, null to create a new one */
   userType: String,
   schema: String
});

const { addNotification } = useNotificationsStore();
const workspacesStore = useWorkspacesStore();
const { getConnectionByUid } = useConnectionsStore();

const {
   getDataTypes,
   refreshStructure,
   renameTabs,
   changeBreadcrumbs,
   setUnsavedChanges,
   newTab,
   removeTab
} = workspacesStore;

const root: Ref<HTMLDivElement> = ref(null);
const itemsWrapper: Ref<HTMLDivElement> = ref(null);
const itemsTable: Ref<HTMLDivElement> = ref(null);
const headerContext: Ref<{ event: MouseEvent; column: string }> = ref(null);
const firstInput: Ref<HTMLInputElement> = ref(null);
const isLoading = ref(false);
const isSaving = ref(false);
const itemsHeight = ref(300);
const originalType: Ref<UserTypeDetails> = ref(null);
const localType: Ref<UserTypeDetails> = ref(null);
const lastUserType = ref(null);

const isNew = computed(() => !props.userType);
const isReadonly = computed(() => !!getConnectionByUid(props.connection.uid)?.readonly);
const isChanged = computed(() => JSON.stringify(originalType.value) !== JSON.stringify(localType.value));
const { isMarked } = useFieldMarks(originalType, localType, () => !isNew.value);

const kinds: { value: UserTypeKind; label: string }[] = [
   { value: 'enum', label: 'ENUM' },
   { value: 'composite', label: 'COMPOSITE' },
   { value: 'domain', label: 'DOMAIN' },
   { value: 'range', label: 'RANGE' }
];

/** Catalog entry of a type name, written in lower case by format_type() and in upper case in the catalog */
const catalogType = (name: string) => getDataTypes(props.connection.uid, props.schema)
   .filter(group => group.group !== 'user-defined')
   .flatMap(group => group.types)
   .find(type => type.name === name.toUpperCase());

/** `baseType` holds the length too (`numeric(8,3)`): the type and its length are edited in two fields */
const baseTypeName = computed({
   get: () => {
      const { name } = splitTypeLength(localType.value?.baseType || '');
      return catalogType(name)?.name ?? name;
   },
   set: name => {
      // The length is kept only between types that write it in the same way
      const isSameForm = !!catalogType(name)?.length && !!catalogType(name).scale === !!baseTypeInfo.value?.scale;
      localType.value.baseType = joinTypeLength(name, isSameForm ? baseTypeLength.value : '');
   }
});
const baseTypeInfo = computed(() => catalogType(baseTypeName.value));
const baseTypeLength = computed(() => splitTypeLength(localType.value?.baseType || '').length);

const setBaseTypeLength = (event: Event) => {
   const input = event.target as HTMLInputElement;
   const length = cleanLength(input.value, baseTypeInfo.value.scale);
   if (input.value !== length) input.value = length;
   localType.value.baseType = joinTypeLength(baseTypeName.value, length);
};

/** Types of a column, without the SERIAL ones: they are only a shorthand of column definitions, not real types */
const columnTypes = computed(() => getDataTypes(props.connection.uid, props.schema)
   .map(group => ({ ...group, types: group.types.filter(type => !type.name.endsWith('SERIAL')) })));

/** Types of the subtype select, grouped like the column types of the table editor */
const subtypeOptions = computed(() => {
   const groups = columnTypes.value;
   const subtype = baseTypeName.value;
   const isOption = !subtype || groups.some(group => group.types.some(type => type.name === subtype));

   // A subtype missing from the catalog (e.g. a type of a schema not loaded) is kept as first option
   return isOption ? groups : [{ group: '', types: [{ name: subtype }] } as TypesGroup, ...groups];
});

/** Quoted or schema-qualified subtypes are shown as they are, not in upper case */
const isIdentifierSubtype = computed(() => /[".]/.test(baseTypeName.value));

/** Subtypes are read in lower case (format_type()): catalog types are matched with the upper case options */
const normalizeSubtype = (type: UserTypeDetails) => {
   if (type.kind !== 'range') return type;
   return { ...type, baseType: catalogType(type.baseType)?.name ?? type.baseType };
};

const emptyType = (): UserTypeDetails => ({
   schema: props.schema,
   name: '',
   kind: 'enum',
   comment: '',
   values: [],
   attributes: [],
   baseType: '',
   notNull: false,
   default: '',
   checks: []
});

const getTypeData = async () => {
   if (isNew.value) {
      originalType.value = emptyType();
      localType.value = emptyType();
      return;
   }

   isLoading.value = true;
   lastUserType.value = props.userType;

   try {
      const { status, response } = await UserTypes.getUserTypeInformations({
         uid: props.connection.uid,
         schema: props.schema,
         userType: props.userType
      });

      if (status === 'success') {
         originalType.value = normalizeSubtype(response);
         localType.value = JSON.parse(JSON.stringify(originalType.value));
      }
      else
         addNotification({ status: 'error', message: String(response) });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isLoading.value = false;
};

/** The list of the type, edited in the grid: enum values, composite attributes or domain checks (a range has none) */
const items = computed<UserTypeItem[]>(() => ({
   enum: localType.value?.values,
   composite: localType.value?.attributes,
   domain: localType.value?.checks,
   range: null as UserTypeItem[]
})[localType.value?.kind]);

/** Unsaved changes of each item: a new type has nothing to compare with */
const itemMarks = computed(() => isNew.value || !items.value
   ? []
   : userTypeMarks({
      enum: originalType.value.values,
      composite: originalType.value.attributes,
      domain: originalType.value.checks,
      range: [] as UserTypeItem[]
   }[localType.value.kind], items.value));

const columns = computed<UserTypeColumn[]>(() => {
   switch (localType.value?.kind) {
      case 'enum': return [{ field: 'name', label: t('general.value') }];
      case 'composite': return [
         { field: 'name', label: t('general.name') },
         { field: 'type', label: t('database.type') },
         { field: 'isArray', label: t('database.array') },
         { field: 'length', label: t('database.length') }
      ];
      case 'domain': return [
         { field: 'name', label: t('general.name'), placeholder: t('database.automatic') },
         { field: 'clause', label: t('database.checkClause'), placeholder: 'VALUE > 0' }
      ];
      default: return [];
   }
});

const { columnWidths, isFixed, setColumnWidth, fitColumn } = useRenderedColumnWidths({
   table: itemsTable,
   columns: computed(() => columns.value.map(({ field }) => field))
});

const itemsLabel = computed(() => ({
   enum: t('database.enumValues'),
   composite: t('database.attribute', 2),
   domain: t('database.checkConstraints'),
   range: ''
})[localType.value?.kind]);

const addLabel = computed(() => ({
   enum: t('database.addValue'),
   composite: t('database.addAttribute'),
   domain: t('database.createNewCheck'),
   range: ''
})[localType.value?.kind]);

const emptyLabel = computed(() => ({
   enum: t('database.thereAreNoEnumValues'),
   composite: t('database.thereAreNoAttributes'),
   domain: t('database.thereAreNoCheckConstraints'),
   range: ''
})[localType.value?.kind]);

/** What PostgreSQL doesn't allow on an existing type */
const itemsInfo = computed(() => {
   if (isNew.value) return '';
   if (localType.value?.kind === 'enum') return t('database.enumValuesInfo');
   return localType.value?.kind === 'composite' ? t('database.attributesInfo') : '';
});

const problems = computed(() => localType.value && userTypeProblems(localType.value));

const itemsMessage = computed(() => {
   const { empty, repeated } = problems.value;
   const emptyMessage = empty.length && {
      enum: t('database.emptyEnumValues'),
      composite: t('database.emptyAttributeNames'),
      domain: t('database.writeCheckClause'),
      range: ''
   }[localType.value.kind];
   const names = [...new Set(repeated.map(i => items.value[i].name))].join(', ');
   return [emptyMessage, names && t('database.repeatedNames', { names })].filter(Boolean).join(' · ');
});

/** Shown after a refused save, as in the dialogs of the table structure, and updated while the user fixes them */
const { hasProblem, firstIncomplete, hideProblems, alertText } = useConfirmValidation(
   computed(() => localType.value ? [localType.value] : []),
   () => [
      problems.value.name && 'name',
      problems.value.baseType && 'baseType',
      itemsMessage.value && 'items'
   ].filter(Boolean) as string[],
   () => [
      problems.value.name && t('users.nameRequired'),
      problems.value.baseType && t('database.chooseType'),
      itemsMessage.value
   ].filter(Boolean).join('. ')
);

const itemsProblem = computed(() => hasProblem(localType.value, 'items') ? itemsMessage.value : '');

/** Cell to fix in a row, if any */
const itemProblem = (index: number): UserTypeField => {
   if (!itemsProblem.value) return null;
   if (problems.value.empty.includes(index)) return localType.value.kind === 'domain' ? 'clause' : 'name';
   return problems.value.repeated.includes(index) ? 'name' : null;
};

/** From the keyboard the focus goes to the first thing to fix */
const focusFirstProblem = async () => {
   if (!isKeyboardModality()) return;
   await nextTick();
   root.value?.querySelector<HTMLElement>('.has-error input, .td.is-error')?.focus();
};

/** Keys of the rows, kept out of the items: these are compared with the original ones and sent to the server */
const itemKeys = new WeakMap<object, string>();
const itemKey = (item: UserTypeItem) => {
   const raw = toRaw(item);
   if (!itemKeys.has(raw)) itemKeys.set(raw, uidGen());
   return itemKeys.get(raw);
};

/** Row just added, that opens with its name in edit */
const addedKey = ref<string>(null);

const addItem = (item?: UserTypeItem) => {
   items.value.push(item ?? {
      enum: { name: '' },
      composite: { name: '', type: 'text' },
      domain: { name: '', clause: '' },
      range: null
   }[localType.value.kind]);
   addedKey.value = itemKey(items.value[items.value.length - 1]);
};

/** The server can't move what already exists; the order of the checks means nothing */
const isSortable = (item: UserTypeItem) => localType.value.kind !== 'domain' && item.oldName === undefined;

/** First position a row can be moved to: new values go anywhere, new attributes only after the existing ones */
const firstFreeIndex = computed(() => localType.value?.kind === 'composite'
   ? items.value.filter(item => item.oldName !== undefined).length
   : 0);

const canDrop = ({ draggedContext }: { draggedContext: { futureIndex: number } }) => draggedContext.futureIndex >= firstFreeIndex.value;

const contextEvent = ref<MouseEvent>(null);
const contextItem = ref<UserTypeItem>(null);

const openContext = (event: MouseEvent, item: UserTypeItem) => {
   contextEvent.value = event;
   contextItem.value = item;
};

const canMove = (direction: number) => isSortable(contextItem.value) &&
   canMoveInList(items.value, contextItem.value, direction, firstFreeIndex.value);

const moveItem = (direction: number) => {
   if (canMove(direction)) {
      moveInList(items.value, contextItem.value, direction, firstFreeIndex.value);
      refocusCell(contextEvent.value);
   }
   contextItem.value = null;
};

const duplicateItem = () => {
   const { name, type, clause } = contextItem.value;
   const copy = name ? `${name}_copy` : '';
   addItem(localType.value.kind === 'composite' ? { name: copy, type } : { name: copy, clause });
   contextItem.value = null;
};

/** Values of an existing enum can't be removed */
const canDelete = computed(() => localType.value.kind !== 'enum' || contextItem.value.oldName === undefined);

const deleteItem = () => {
   if (canDelete.value) items.value.splice(items.value.indexOf(contextItem.value), 1);
   contextItem.value = null;
};

const saveChanges = async () => {
   if (isSaving.value || isReadonly.value) return;
   if (firstIncomplete()) {
      focusFirstProblem();
      return;
   }
   hideProblems();
   isSaving.value = true;

   try {
      const { status, response } = isNew.value
         ? await UserTypes.createUserType({ uid: props.connection.uid, userType: { ...localType.value, baseType: tidyTypeLength(localType.value.baseType) } })
         : await UserTypes.alterUserType({ uid: props.connection.uid, type: localType.value, original: originalType.value });

      if (status === 'success') {
         await refreshStructure(props.connection.uid);
         const name = localType.value.name;

         if (isNew.value) {
            newTab({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: name,
               elementType: 'userType',
               type: 'user-type-props'
            });
            removeTab({ uid: props.connection.uid, tab: props.tab.uid });
         }
         else if (originalType.value.name !== name) {
            renameTabs({
               uid: props.connection.uid,
               schema: props.schema,
               elementName: originalType.value.name,
               elementNewName: name,
               elementType: 'userType'
            });
         }
         else
            await getTypeData();

         changeBreadcrumbs({ schema: props.schema, userType: name });
      }
      else
         addNotification({ status: 'error', message: response });
   }
   catch (err) {
      addNotification({ status: 'error', message: err.stack });
   }

   isSaving.value = false;
};

const clearChanges = () => {
   hideProblems();
   localType.value = JSON.parse(JSON.stringify(originalType.value));
};

useFillHeight(itemsWrapper, height => {
   itemsHeight.value = height;
});

const saveContentListener = () => {
   const hasModalOpen = !!document.querySelectorAll('.modal.active').length;
   // A cell still in edit is confirmed first
   if (props.isActive) itemsWrapper.value?.querySelector<HTMLElement>('.editable-field:focus')?.blur();
   if (props.isActive && !hasModalOpen && isChanged.value)
      saveChanges();
};

// The kind of a new type can change: the fields of the other kinds are reset
watch(() => localType.value?.kind, (kind, oldKind) => {
   if (!isNew.value || !oldKind || kind === oldKind) return;
   hideProblems();
   localType.value = { ...emptyType(), name: localType.value.name, comment: localType.value.comment, kind, baseType: kind === 'range' ? 'INTEGER' : '' };
});

watch(() => props.userType, async () => {
   if (props.isVisible && props.userType && lastUserType.value !== props.userType)
      await getTypeData();
});

watch(() => props.isActive, (val) => {
   if (val) changeBreadcrumbs({ schema: props.schema, userType: props.userType });
});

watch(() => props.isVisible, async (val) => {
   if (val) {
      if (!isNew.value && lastUserType.value !== props.userType)
         await getTypeData();
   }
});

watch(isChanged, (val) => {
   setUnsavedChanges({ uid: props.connection.uid, tUid: props.tabUid, isChanged: val });
});

onMounted(async () => {
   await getTypeData();
   await nextTick();

   if (props.isActive)
      changeBreadcrumbs({ schema: props.schema, userType: props.userType });

   ipcRenderer.on('save-content', saveContentListener);

   if (isNew.value)
      setTimeout(() => firstInput.value?.focus(), 100);
});

onBeforeUnmount(() => {
   ipcRenderer.removeListener('save-content', saveContentListener);
});
</script>

<style lang="scss" scoped>
.subtype-select {
  min-width: 10.5rem;
}

// Goes to a new line when there is no room for it
.type-comment {
  min-width: 10rem;
}

.type-length {
  width: 5rem;
}

.empty {
  border-radius: 0;
  background: transparent;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
}

.user-type-info {
  margin: 0.4rem;
  font-size: 0.65rem;
  color: var(--text-muted);
}

.min-100 {
  min-width: 100px !important;
}

// Expressions need more room than names
.column-clause {
  width: 16rem;
}
</style>
