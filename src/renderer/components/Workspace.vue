<template>
   <div v-show="isSelected" class="workspace column columns col-gapless">
      <WorkspaceTabsContext
         v-if="isTabContext"
         :context-event="contextEvent"
         :selected-tab="selectedContextTab"
         :can-split="canSplit"
         :is-split="isSplitView"
         :tab-group="contextTabGroup"
         :ai-access="aiEnabled && selectedContextTab?.type === 'query' ? !!aiTabState(selectedContextTab)?.access : null"
         @toggle-ai-access="setTabAccess({ uid: connection.uid, tab: selectedContextTab.uid, access: !aiTabState(selectedContextTab)?.access })"
         @move-to-group="moveContextTab"
         @join-groups="joinTabGroups({ uid: connection.uid })"
         @close-tab="closeTab(selectedContextTab)"
         @close-all-tabs="closeAllTabs"
         @close-other-tabs="closeOtherTabs"
         @close-to-left="closeTabsToLeft"
         @close-to-right="closeTabsToRight"
         @close-context="closeContext"
      />
      <WorkspaceExploreBar
         v-if="workspace?.connectionStatus === 'connected'"
         :connection="connection"
         :is-selected="isSelected"
      />
      <div class="workspace-tabs column" role="main">
         <div
            v-if="workspace?.connectionStatus === 'connected'"
            ref="groupsWrap"
            class="workspace-groups"
            :class="{'is-split': splitLayout}"
            :style="groupsStyle"
         >
            <div
               v-if="isSplitView"
               class="workspace-groups-resizer"
               role="separator"
               aria-orientation="vertical"
               tabindex="0"
               :aria-label="t('application.resizeTabGroups')"
               aria-valuemin="20"
               aria-valuemax="80"
               :aria-valuenow="Math.round(groupsRatio * 100)"
               :style="{ insetInlineStart: `${groupsRatio * 100}%` }"
               @mousedown.left.prevent="startGroupsResize"
               @dblclick="setGroupsRatio(0.5)"
               @keydown="onGroupsResizerKeydown"
            />
            <div
               v-for="group in barGroups"
               :key="group"
               class="workspace-tab-bar-wrapper has-overlay-scrollbar"
               :class="`group-${group}`"
            >
               <Draggable
                  :ref="(el: unknown) => setTabWrap(group, el)"
                  :model-value="barTabs(group)"
                  tag="ul"
                  item-key="uid"
                  group="tabs"
                  class="tab tab-block workspace-tab-bar hide-scrollbar"
                  :class="[`group-${group}`, {'is-active-group': !isSplitView || group === currentGroup, 'is-inactive-group': isSplitView && group !== currentGroup}]"
                  draggable=".tab-draggable"
                  role="tablist"
                  :aria-label="barLabel(group)"
                  @update:model-value="setBarTabs(group, $event)"
                  @start="onTabDragStart"
                  @end="onTabDragEnd"
                  @mouseover="addWheelEvent(group)"
               >
                  <template #item="{element}">
                     <li
                        class="tab-item tab-draggable"
                        :draggable="true"
                        :class="{'active': isShownInBar(group, element), 'ai-working': aiChat.isWorking(connection.uid, element.uid)}"
                        role="tab"
                        :data-tab-uid="element.uid"
                        :aria-selected="isShownInBar(group, element)"
                        :tabindex="isShownInBar(group, element) ? 0 : -1"
                        @keydown="onTabKeydown($event, element, group)"
                        @mousedown.left="selectTab({uid: workspace.uid, tab: element.uid})"
                        @mousedown.middle.prevent
                        @mouseup.middle="closeTab(element)"
                        @contextmenu.prevent="contextMenu($event, element)"
                     >
                        <WorkspaceAiWaves v-if="aiChat.isWorking(connection.uid, element.uid)" />
                        <a
                           v-if="element.type === 'query'"
                           class="tab-link"
                           :class="{'badge': element.isChanged, 'ai-tab': element.ai}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="element.ai ? 'chat+spark' : element.filePath ? 'file+code' : 'code'"
                              :size="18"
                           />
                           <span>
                              <span :title="element.filePath && !element.ai && element.elementName?.length > 20 ? element.elementName : undefined">{{ cutText(element.ai?.title || element.elementName || element.content || 'Query', 20, true) }}<template v-if="!element.filePath"> #{{ element.index }}</template></span>
                              <span v-if="element.ai" class="text-assistive">{{ t('ai.aiTab') }}</span>
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'temp-data'"
                           class="tab-link"
                           @dblclick="openAsPermanentTab(element)"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="['view', 'materializedView'].includes(element.elementType) ? 'view' : 'table'"
                              :size="18"
                           />
                           <span :title="`${t('general.data').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              <span class=" text-italic">{{ cutText(element.elementName, 20, true) }}</span>
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a v-else-if="element.type === 'data'" class="tab-link">
                           <BaseIcon
                              class="mr-1"
                              :icon-name="['view', 'materializedView'].includes(element.elementType) ? 'view' : 'table'"
                              :size="18"
                           />
                           <span :title="`${t('general.data').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ cutText(element.elementName, 20, true) }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-table'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newTable') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'table-props'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'cog')"
                              :size="18"
                           />
                           <span :title="`${t('application.settings').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ cutText(element.elementName, 20, true) }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'view-props'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'cog')"
                              :size="18"
                           />
                           <span :title="`${t('application.settings').toUpperCase()}: ${t(`database.view`)}`">
                              {{ cutText(element.elementName, 20, true) }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'materialized-view-props'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'cog')"
                              :size="18"
                           />
                           <span :title="`${t('application.settings').toUpperCase()}: ${t(`database.view`)}`">
                              {{ cutText(element.elementName, 20, true) }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-view'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newView') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-materialized-view'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newMaterializedView') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-trigger'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newTrigger') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-routine'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newRoutine') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-function'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newFunction') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-trigger-function'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newTriggerFunction') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-scheduler'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ t('database.newScheduler') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type === 'new-user-type'"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'plus')"
                              :size="18"
                           />
                           <span :title="`${t('general.new').toUpperCase()}: ${t('database.userType', 1)}`">
                              {{ t('database.newUserType') }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a v-else-if="element.type === 'schema-diagram'" class="tab-link">
                           <BaseIcon
                              class="mr-1"
                              icon-name="diagram"
                              :size="18"
                           />
                           <span :title="`${t('database.schemaDiagram').toUpperCase()}: ${element.schema}`">
                              {{ cutText(element.schema, 20, true) }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else-if="element.type.includes('temp-')"
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                           @dblclick="openAsPermanentTab(element)"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'cog')"
                              :size="18"
                           />
                           <span :title="`${t('application.settings').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              <span class=" text-italic">{{ cutText(element.elementName, 20, true) }}</span>
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>

                        <a
                           v-else
                           class="tab-link"
                           :class="{'badge': element.isChanged}"
                        >
                           <BaseIcon
                              class="mr-1"
                              :icon-name="elementIcon(element.elementType, 'cog')"
                              :size="18"
                           />
                           <span :title="`${t('application.settings').toUpperCase()}: ${t(`database.${element.elementType}`)}`">
                              {{ cutText(element.elementName, 20, true) }}
                              <span
                                 class="btn btn-clear"
                                 :title="t('general.close')"
                                 aria-hidden="true"
                                 @mousedown.left.stop
                                 @click.stop="closeTab(element)"
                              />
                           </span>
                        </a>
                     </li>
                  </template>
                  <template #header>
                     <li
                        v-if="hasTools && group === 0"
                        class="tab-item dropdown tools-dropdown"
                        role="none"
                     >
                        <a
                           class="tab-link workspace-tools-link dropdown-toggle"
                           tabindex="0"
                           role="button"
                           aria-haspopup="menu"
                           :title="t('general.tools')"
                           :aria-label="t('general.tools')"
                        >
                           <BaseIcon icon-name="tools" :size="24" />
                        </a>
                        <ul class="menu text-left text-uppercase" role="menu">
                           <li v-if="workspace.customizations.usersManagement" class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand p-vcentered"
                                 @click="showUsersModal"
                              >
                                 <BaseIcon
                                    icon-name="users"
                                    :size="18"
                                    class="mr-1 tool-icon"
                                 />
                                 <span>{{ t('database.manageUsers') }}</span>
                              </a>
                           </li>
                           <li v-if="workspace.customizations.processesList" class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand p-vcentered"
                                 @click="showProcessesModal"
                              >
                                 <BaseIcon
                                    icon-name="chip"
                                    :size="18"
                                    class="mr-1 tool-icon"
                                 />
                                 <span>{{ t('database.processesList') }}</span>
                              </a>
                           </li>
                           <li class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand p-vcentered"
                                 @click="toggleConsole"
                              >
                                 <BaseIcon
                                    icon-name="terminal"
                                    :size="18"
                                    class="mr-1 tool-icon"
                                 />
                                 <span>{{ t('application.console') }}</span>
                              </a>
                           </li>
                           <li v-if="workspace.customizations.variables" class="menu-item">
                              <a
                                 v-button
                                 role="menuitem"
                                 tabindex="-1"
                                 class="c-hand p-vcentered"
                                 @click="showVariablesModal"
                              >
                                 <BaseIcon
                                    icon-name="shapes"
                                    :size="18"
                                    class="mr-1 tool-icon"
                                 />
                                 <span>{{ t('database.variables') }}</span>
                              </a>
                           </li>
                        </ul>
                     </li>
                  </template>
                  <template #footer>
                     <li class="tab-item tab-add-item" role="none">
                        <a
                           v-button="t('application.openNewTab')"
                           class="tab-add"
                           :title="t('application.openNewTab')"
                           @click="addQueryTab(group)"
                        >
                           <BaseIcon icon-name="plus" :size="24" />
                        </a>
                     </li>
                  </template>
               </Draggable>
               <BaseOverlayScrollbar :target="() => tabWraps[group]?.$el" />
            </div>
            <!-- While a tab is dragged: drop it on a group's content to move it there, on the right half to split -->
            <template v-if="draggedTab">
               <div
                  v-for="group in dropGroups"
                  :key="group"
                  class="workspace-drop-zone"
                  :class="`group-${group}`"
               >
                  <div
                     v-if="isDropTarget(group)"
                     class="workspace-drop-target"
                     :class="{'is-split-target': !isSplitView, 'is-over': dropOverGroup === group}"
                     @dragenter.prevent="dropOverGroup = group"
                     @dragover.prevent
                     @dragleave="onDropLeave($event, group)"
                     @drop.prevent="onTabDrop(group)"
                  />
               </div>
            </template>
            <WorkspaceEmptyState
               v-if="!draggableTabs.length"
               class="workspace-tab-pane"
               @new-tab="addQueryTab()"
            />
            <!-- One list for both groups: moving a tab to the other group doesn't remount it -->
            <div
               v-for="tab of draggableTabs"
               v-show="isTabVisible(tab)"
               :key="tab.uid"
               class="workspace-tab-pane columns col-gapless"
               :class="[`group-${paneGroup(tab)}`, {'is-active-group': isTabActive(tab)}]"
               @mousedown.capture="activateTab(tab)"
               @focusin="onPaneFocusin(tab)"
            >
               <WorkspaceTabQuery
                  v-if="tab.type ==='query'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :connection="connection"
               />
               <WorkspaceTabTable
                  v-else-if="['temp-data', 'data'].includes(tab.type)"
                  v-once
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :table="tab.elementName"
                  :schema="tab.schema"
                  :element-type="tab.elementType"
               />
               <WorkspaceTabNewTable
                  v-else-if="tab.type === 'new-table'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsTable
                  v-else-if="tab.type === 'table-props'"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :table="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewView
                  v-else-if="tab.type === 'new-view'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewMaterializedView
                  v-else-if="tab.type === 'new-materialized-view'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsView
                  v-else-if="tab.type === 'view-props'"
                  :tab-uid="tab.uid"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :connection="connection"
                  :view="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsMaterializedView
                  v-else-if="tab.type === 'materialized-view-props'"
                  :tab-uid="tab.uid"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :connection="connection"
                  :view="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewTrigger
                  v-else-if="tab.type === 'new-trigger'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :trigger="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsTrigger
                  v-else-if="['temp-trigger-props', 'trigger-props'].includes(tab.type)"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :trigger="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewTriggerFunction
                  v-else-if="tab.type === 'new-trigger-function'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :trigger="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsTriggerFunction
                  v-else-if="['temp-trigger-function-props', 'trigger-function-props'].includes(tab.type)"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :function="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewRoutine
                  v-else-if="tab.type === 'new-routine'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :trigger="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsRoutine
                  v-else-if="['temp-routine-props', 'routine-props'].includes(tab.type)"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :routine="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewFunction
                  v-else-if="tab.type === 'new-function'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :trigger="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsFunction
                  v-else-if="['temp-function-props', 'function-props'].includes(tab.type)"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :function="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabNewScheduler
                  v-else-if="tab.type === 'new-scheduler'"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :trigger="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsScheduler
                  v-else-if="['temp-scheduler-props', 'scheduler-props'].includes(tab.type)"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :scheduler="tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabPropsUserType
                  v-else-if="['new-user-type', 'temp-user-type-props', 'user-type-props'].includes(tab.type)"
                  :tab-uid="tab.uid"
                  :tab="tab"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :user-type="tab.type === 'new-user-type' ? null : tab.elementName"
                  :schema="tab.schema"
               />
               <WorkspaceTabSchemaDiagram
                  v-else-if="tab.type === 'schema-diagram'"
                  :tab-uid="tab.uid"
                  :connection="connection"
                  :is-visible="isTabVisible(tab)"
                  :is-active="isTabActive(tab)"
                  :schema="tab.schema"
               />
            </div>
         </div>
         <div v-else class="connection-panel-wrapper p-relative">
            <WorkspaceEditConnectionPanel :connection="connection" />
         </div>
         <DebugConsole v-if="isConsoleOpen" :uid="workspace.uid" />
      </div>
      <WorkspaceAiPanel v-if="isAiPanel" :connection="connection" />
      <ModalProcessesList
         v-if="isProcessesModal"
         :connection="connection"
         @close="hideProcessesModal"
      />
      <ModalServerVariables
         v-if="isVariablesModal"
         :connection="connection"
         @close="hideVariablesModal"
      />
      <ModalUsersManagement
         v-if="isUsersModal"
         :connection="connection"
         @close="hideUsersModal"
      />

      <ModalDiscardChanges
         v-if="unsavedTab"
         @confirm="closeTab(unsavedTab, true)"
         @close="unsavedTab = null"
      />
   </div>
</template>

<script setup lang="ts">
import { ConnectionParams } from 'common/interfaces/antares';
import { ipcRenderer } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onBeforeUnmount, Prop, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import * as Draggable from 'vuedraggable';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseOverlayScrollbar from '@/components/BaseOverlayScrollbar.vue';
import DebugConsole from '@/components/DebugConsole.vue';
import ModalDiscardChanges from '@/components/ModalDiscardChanges.vue';
import ModalProcessesList from '@/components/ModalProcessesList.vue';
import ModalServerVariables from '@/components/ModalServerVariables.vue';
import ModalUsersManagement from '@/components/ModalUsersManagement.vue';
import WorkspaceAiPanel from '@/components/WorkspaceAiPanel.vue';
import WorkspaceAiWaves from '@/components/WorkspaceAiWaves.vue';
import WorkspaceEditConnectionPanel from '@/components/WorkspaceEditConnectionPanel.vue';
import WorkspaceEmptyState from '@/components/WorkspaceEmptyState.vue';
import WorkspaceExploreBar from '@/components/WorkspaceExploreBar.vue';
import WorkspaceTabNewFunction from '@/components/WorkspaceTabNewFunction.vue';
import WorkspaceTabNewRoutine from '@/components/WorkspaceTabNewRoutine.vue';
import WorkspaceTabNewScheduler from '@/components/WorkspaceTabNewScheduler.vue';
import WorkspaceTabNewTable from '@/components/WorkspaceTabNewTable.vue';
import WorkspaceTabNewTrigger from '@/components/WorkspaceTabNewTrigger.vue';
import WorkspaceTabNewTriggerFunction from '@/components/WorkspaceTabNewTriggerFunction.vue';
import WorkspaceTabNewView from '@/components/WorkspaceTabNewView.vue';
import WorkspaceTabPropsFunction from '@/components/WorkspaceTabPropsFunction.vue';
import WorkspaceTabPropsRoutine from '@/components/WorkspaceTabPropsRoutine.vue';
import WorkspaceTabPropsScheduler from '@/components/WorkspaceTabPropsScheduler.vue';
import WorkspaceTabPropsTable from '@/components/WorkspaceTabPropsTable.vue';
import WorkspaceTabPropsTrigger from '@/components/WorkspaceTabPropsTrigger.vue';
import WorkspaceTabPropsTriggerFunction from '@/components/WorkspaceTabPropsTriggerFunction.vue';
import WorkspaceTabPropsUserType from '@/components/WorkspaceTabPropsUserType.vue';
import WorkspaceTabPropsView from '@/components/WorkspaceTabPropsView.vue';
import WorkspaceTabQuery from '@/components/WorkspaceTabQuery.vue';
import WorkspaceTabSchemaDiagram from '@/components/WorkspaceTabSchemaDiagram.vue';
import WorkspaceTabsContext from '@/components/WorkspaceTabsContext.vue';
import WorkspaceTabTable from '@/components/WorkspaceTabTable.vue';
import { useFilters } from '@/composables/useFilters';
import Connection from '@/ipc-api/Connection';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { aiTabState } from '@/libs/ai/tabActionsDeps';
import { getTabGroupsRatio } from '@/libs/resizePanels';
import { revealTab } from '@/libs/revealTab';
import { activeGroup, groupTabs, isSplit, isSplitLayout, shownTab, TabGroup, tabGroup } from '@/libs/tabGroups';
import { useAiChatStore } from '@/stores/aiChat';
import { useConsoleStore } from '@/stores/console';
import { useSettingsStore } from '@/stores/settings';
import { useWorkspacesStore, WorkspaceTab } from '@/stores/workspaces';

import WorkspaceTabNewMaterializedView from './WorkspaceTabNewMaterializedView.vue';
import WorkspaceTabPropsMaterializedView from './WorkspaceTabPropsMaterializedView.vue';

const { t } = useI18n();

const elementIcons: Record<string, string> = {
   table: 'table',
   view: 'view',
   materializedView: 'view',
   trigger: 'trigger-function',
   routine: 'routine',
   procedure: 'routine',
   function: 'function',
   triggerFunction: 'function',
   scheduler: 'scheduler',
   userType: 'shapes'
};

/**
 * Icon of a database element with a badge (e.g. `plus` for new, `cog` for settings).
 * New element tabs have kebab-case types (`trigger-function`), the others camelCase (`triggerFunction`)
 */
const elementIcon = (elementType: string, badge: string) => {
   const type = elementType?.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
   return `${elementIcons[type] ?? 'table'}+${badge}`;
};

const { cutText } = useFilters();
const workspacesStore = useWorkspacesStore();

const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const {
   getWorkspace,
   addWorkspace,
   connectWorkspace,
   selectTab,
   setTabAccess,
   newTab,
   removeTab,
   updateGroupTabs,
   moveTabToGroup,
   joinTabGroups,
   getActiveGroupTabs,
   selectNextTab,
   selectPrevTab
} = workspacesStore;

const consoleStore = useConsoleStore();
const settingsStore = useSettingsStore();
/** Tabs the AI agent works on in its running turn get an animated border */
const aiChat = useAiChatStore();

const { isConsoleOpen } = storeToRefs(consoleStore);
const { aiEnabled, aiPanelOpen } = storeToRefs(settingsStore);
const { toggleConsole } = consoleStore;

const props = defineProps({
   connection: Object as Prop<ConnectionParams>
});

const wheelBars = new WeakSet<HTMLElement>();
const isProcessesModal = ref(false);
const isVariablesModal = ref(false);
const isUsersModal = ref(false);
const unsavedTab = ref(null);
const groupsWrap = ref<HTMLElement>(null);
const draggedTabGroup = ref<TabGroup>(null);
/** Tab bar of each group (not reactive: set while rendering) */
const tabWraps: Partial<Record<TabGroup, { $el: HTMLElement }>> = {};
const contextEvent = ref(null);
const isTabContext = ref(false);
const selectedContextTab = ref<WorkspaceTab>(null);

const workspace = computed(() => getWorkspace(props.connection.uid));

/** Tabs of the current database (all the tabs for engines without databases) */
const draggableTabs = computed<WorkspaceTab[]>(() => {
   if (workspace.value.customizations.database)
      return workspace.value.tabs.filter(tab => tab.type === 'query' || tab.database === workspace.value.database);
   else
      return workspace.value.tabs;
});

/** AI chat sidebar: AI enabled in the settings, panel open, workspace connected */
const isAiPanel = computed(() => aiEnabled.value && aiPanelOpen.value && workspace.value?.connectionStatus === 'connected');

const isSelected = computed(() => {
   return selectedWorkspace.value === props.connection.uid;
});

const selectedTab = computed(() => {
   return workspace.value ? workspace.value.selectedTab : null;
});

const isSplitView = computed(() => isSplit(draggableTabs.value));

const splitLayout = computed(() => isSplitLayout(draggableTabs.value, draggedTabGroup.value));

const barGroups = computed<TabGroup[]>(() => splitLayout.value ? [0, 1] : [0]);

const dropGroups = computed<TabGroup[]>(() => isSplitView.value ? [0, 1] : [0]);

/** Group shown on the left or right: without split everything is in the left one */
const paneGroup = (tab: WorkspaceTab): TabGroup => isSplitView.value ? tabGroup(tab) : 0;

/** Group of the active tab */
const currentGroup = computed<TabGroup>(() => isSplitView.value ? activeGroup(draggableTabs.value, selectedTab.value) : 0);

const barTabsByGroup = computed<WorkspaceTab[][]>(() => isSplitView.value
   ? [groupTabs(draggableTabs.value, 0), groupTabs(draggableTabs.value, 1)]
   : [draggableTabs.value, []]);

const barTabs = (group: TabGroup) => barTabsByGroup.value[group];

/** New order of a tab bar, or a tab dropped there from the other one */
const setBarTabs = (group: TabGroup, tabs: WorkspaceTab[]) => {
   // Without split the bar can show the right group (the left one holds only tabs of other databases)
   const target = isSplitView.value ? group : tabGroup(draggableTabs.value[0]);
   updateGroupTabs({ uid: props.connection.uid, group: target, tabs });
};

/** Tab shown by each group */
const shownTabs = computed<string[]>(() => {
   if (!isSplitView.value) return [selectedTab.value, null];
   const selection = { selectedTab: selectedTab.value, inactiveGroupTab: workspace.value.inactiveGroupTab };
   return [shownTab(draggableTabs.value, 0, selection), shownTab(draggableTabs.value, 1, selection)];
});

const isShownInBar = (group: TabGroup, tab: WorkspaceTab) => shownTabs.value[group] === tab.uid;

/** The tab is shown: it is the tab shown by its group in the selected workspace */
const isTabVisible = (tab: WorkspaceTab) => isSelected.value && shownTabs.value.includes(tab.uid);

/** The shown tab in use, the one that gets shortcuts, saving and breadcrumbs */
const isTabActive = (tab: WorkspaceTab) => isSelected.value && selectedTab.value === tab.uid;

/** A click in the other group makes its tab the active one */
const activateTab = (tab: WorkspaceTab) => {
   if (tab.uid !== selectedTab.value)
      selectTab({ uid: props.connection.uid, tab: tab.uid });
};

/** The keyboard focus entering the other group (Tab, F6) activates it too; a pointer does it on mousedown */
const onPaneFocusin = (tab: WorkspaceTab) => {
   if (isKeyboardModality()) activateTab(tab);
};

const barLabel = (group: TabGroup) => isSplitView.value
   ? `${t('application.openTabs')}, ${t(group === 1 ? 'application.rightGroup' : 'application.leftGroup')}`
   : t('application.openTabs');

const setTabWrap = (group: TabGroup, el: unknown) => {
   if (el) tabWraps[group] = el as { $el: HTMLElement };
   else delete tabWraps[group];
};

const canSplit = computed(() => draggableTabs.value.length > 1);

const contextTabGroup = computed<TabGroup>(() => selectedContextTab.value && isSplitView.value
   ? tabGroup(draggableTabs.value.find(tab => tab.uid === selectedContextTab.value.uid))
   : 0);

/** "Split right" without split, "Move to the left/right group" with it */
const moveContextTab = () => {
   const group: TabGroup = isSplitView.value && contextTabGroup.value === 1 ? 0 : 1;
   moveTabToGroup({ uid: props.connection.uid, tab: selectedContextTab.value.uid, group });
};

const { tabGroupsRatio } = storeToRefs(settingsStore);
const { changeTabGroupsRatio } = settingsStore;

/** Width of the left group while the divider is dragged (saved on release) */
const draggedGroupsRatio = ref<number>(null);
const groupsRatio = computed(() => draggedGroupsRatio.value ?? tabGroupsRatio.value);
const clampGroupsRatio = (ratio: number) => Math.min(0.8, Math.max(0.2, ratio));

const groupsStyle = computed(() => splitLayout.value
   ? { gridTemplateColumns: `minmax(0, ${groupsRatio.value}fr) minmax(0, ${1 - groupsRatio.value}fr)` }
   : null);

const isRtl = () => document.documentElement.dir === 'rtl';

const setGroupsRatio = (ratio: number) => changeTabGroupsRatio(clampGroupsRatio(ratio));

const onGroupsResize = (event: MouseEvent) => {
   const rect = groupsWrap.value.getBoundingClientRect();
   draggedGroupsRatio.value = clampGroupsRatio(getTabGroupsRatio(event.clientX, rect, isRtl()));
};

const stopGroupsResize = () => {
   window.removeEventListener('mousemove', onGroupsResize);
   window.removeEventListener('mouseup', stopGroupsResize);
   document.body.classList.remove('is-resizing-tab-groups');
   if (draggedGroupsRatio.value !== null) changeTabGroupsRatio(draggedGroupsRatio.value);
   draggedGroupsRatio.value = null;
};

const startGroupsResize = () => {
   window.addEventListener('mousemove', onGroupsResize);
   window.addEventListener('mouseup', stopGroupsResize);
   document.body.classList.add('is-resizing-tab-groups');
};

/** Arrows move the divider by 5%, Home/End to the limits, Enter back to the middle */
const onGroupsResizerKeydown = (event: KeyboardEvent) => {
   const step = 0.05;
   switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
         setGroupsRatio(groupsRatio.value + ((event.key === 'ArrowRight') !== isRtl() ? step : -step));
         break;
      case 'Home':
         setGroupsRatio(0.2);
         break;
      case 'End':
         setGroupsRatio(0.8);
         break;
      case 'Enter':
         setGroupsRatio(0.5);
         break;
      default:
         return;
   }
   event.preventDefault();
};

/** Tab dragged from a tab bar */
const draggedTab = ref<WorkspaceTab>(null);
/** Group whose drop target the dragged tab is over */
const dropOverGroup = ref<TabGroup>(null);

const onTabDragStart = (event: { item: HTMLElement }) => {
   const uid = event.item?.dataset.tabUid;
   draggedTab.value = draggableTabs.value.find(tab => tab.uid === uid) || null;
   draggedTabGroup.value = draggedTab.value ? tabGroup(draggedTab.value) : null;
};

/** Group a tab was dropped on (content drop zones), applied when the drag ends */
let pendingDrop: { tab: string; group: TabGroup } = null;

/**
 * The move of a drop on the contents is applied only now: Sortable may have moved the tab
 * to the other bar on the way, and changing the bars before it ends would leave its element behind
 */
const onTabDragEnd = () => {
   draggedTab.value = null;
   draggedTabGroup.value = null;
   dropOverGroup.value = null;

   const drop = pendingDrop;
   pendingDrop = null;
   if (drop) moveTabToGroup({ uid: props.connection.uid, tab: drop.tab, group: drop.group });
};

/**
 * Without split the right half of the content splits (when other tabs are left); with split
 * the content of the other group takes the tab
 */
const isDropTarget = (group: TabGroup) => isSplitView.value
   ? group !== tabGroup(draggedTab.value)
   : canSplit.value;

const onDropLeave = (event: DragEvent, group: TabGroup) => {
   const target = event.currentTarget as HTMLElement;
   if (!target.contains(event.relatedTarget as Node) && dropOverGroup.value === group)
      dropOverGroup.value = null;
};

const onTabDrop = (group: TabGroup) => {
   dropOverGroup.value = null;
   if (draggedTab.value)
      pendingDrop = { tab: draggedTab.value.uid, group: isSplitView.value ? group : 1 };
};

/** Tabs the "close others/to the left/to the right" actions act on: the ones of the same group */
const contextGroupTabs = () => isSplitView.value
   ? groupTabs(draggableTabs.value, contextTabGroup.value)
   : draggableTabs.value;

const queryTabs = computed(() => {
   return workspace.value ? workspace.value.tabs.filter(tab => tab.type === 'query') : [];
});

const hasTools = computed(() => {
   if (!workspace.value.customizations) return false;
   else {
      return workspace.value.customizations.processesList ||
      workspace.value.customizations.usersManagement ||
      workspace.value.customizations.variables;
   }
});

// The tab shown by each bar stays in sight: one opened in the middle of the bar (a table) or chosen from the
// keyboard or the command palette can be hidden by the scroll of the bar
// (read only once the workspace is open and selected: before, it doesn't exist yet)
watch(() => isSelected.value && workspace.value?.connectionStatus === 'connected' ? shownTabs.value.join() : null, shown => {
   if (!shown) return;
   nextTick(() => {
      shownTabs.value.forEach((uid, group) => {
         const bar = tabWraps[group as TabGroup]?.$el;
         if (bar && uid) revealTab(bar, uid);
      });
   });
});

watch(queryTabs, (newVal, oldVal) => {
   if (newVal.length > oldVal.length) {
      setTimeout(() => {
         const scroller = tabWraps[currentGroup.value];
         if (scroller) scroller.$el.scrollLeft = scroller.$el.scrollWidth;
      }, 0);
   }
});

/** New query tab in the active group, or in `group` (the bar whose "+" was clicked) */
const addQueryTab = (group?: TabGroup) => {
   if (group !== undefined && isSplitView.value && group !== currentGroup.value && shownTabs.value[group])
      selectTab({ uid: props.connection.uid, tab: shownTabs.value[group] });

   newTab({ uid: props.connection.uid, type: 'query', schema: workspace.value.breadcrumbs.schema });
};

const getSelectedTab = () => {
   return workspace.value.tabs.find(tab => tab.uid === selectedTab.value);
};

const openAsPermanentTab = (tab: WorkspaceTab) => {
   const permanentTabs = {
      table: 'data',
      view: 'data',
      materializedView: 'data',
      trigger: 'trigger-props',
      triggerFunction: 'trigger-function-props',
      function: 'function-props',
      routine: 'routine-props',
      procedure: 'routine-props',
      scheduler: 'scheduler-props',
      userType: 'user-type-props'
   } as Record<string, string>;

   newTab({
      uid: props.connection.uid,
      schema: tab.schema,
      elementName: tab.elementName,
      type: permanentTabs[tab.elementType],
      elementType: tab.elementType
   });
};

const closeTab = (tab: WorkspaceTab, force = false) => {
   unsavedTab.value = null;
   // if (tab.type === 'query' && this.queryTabs.length === 1) return;
   if (!force && tab.isChanged) {
      unsavedTab.value = tab;
      return;
   }

   removeTab({ uid: props.connection.uid, tab: tab.uid });
};

const focusTab = (uid: string) => {
   const el = groupsWrap.value?.querySelector(`[data-tab-uid="${uid}"]`) as HTMLElement;
   if (el) {
      el.tabIndex = 0;
      // The scroll of the browser could leave it under the tools menu or the "+"
      el.focus({ preventScroll: true });
      revealTab(el.closest('.workspace-tab-bar'), uid);
   }
};

/**
 * Keyboard navigation of a tab bar (ARIA tabs pattern, manual activation):
 * arrows/Home/End move the focus, Enter/Space select the focused tab, Delete closes it.
 */
const onTabKeydown = (event: KeyboardEvent, tab: WorkspaceTab, group: TabGroup) => {
   if (event.target !== event.currentTarget) return;
   const tabs = barTabs(group);
   const index = tabs.findIndex(t => t.uid === tab.uid);
   const isRtl = getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl';
   let target: WorkspaceTab;

   switch (event.key) {
      case 'ArrowRight':
      case 'ArrowLeft': {
         const step = (event.key === 'ArrowRight') !== isRtl ? 1 : -1;
         target = tabs[(index + step + tabs.length) % tabs.length];
         break;
      }
      case 'Home':
         target = tabs[0];
         break;
      case 'End':
         target = tabs[tabs.length - 1];
         break;
      case 'Enter':
      case ' ':
         event.preventDefault();
         // Enter on the tab already open does what a double click does: a temporary tab becomes permanent
         if (event.key === 'Enter' && selectedTab.value === tab.uid && tab.type.includes('temp-')) openAsPermanentTab(tab);
         else selectTab({ uid: props.connection.uid, tab: tab.uid });
         return;
      case 'Delete':
         event.preventDefault();
         closeTab(tab);
         if (!tab.isChanged && tabs.length > 1) {
            const next = tabs[index + 1] || tabs[index - 1];
            nextTick(() => focusTab(next.uid));
         }
         return;
      default:
         return;
   }

   event.preventDefault();
   (event.currentTarget as HTMLElement).tabIndex = -1;
   focusTab(target.uid);
};

const closeAllTabs = () => {
   for (const tab of draggableTabs.value)
      removeTab({ uid: props.connection.uid, tab: tab.uid });
};

const closeOtherTabs = () => {
   const otherTabs = contextGroupTabs().filter(t => t.uid !== selectedContextTab.value.uid);

   for (const tab of otherTabs)
      removeTab({ uid: props.connection.uid, tab: tab.uid });
};

const closeTabsToLeft = () => {
   const tabs = contextGroupTabs();
   const tabIndex = tabs.findIndex(t => t.uid === selectedContextTab.value.uid);
   const leftTabs = tabs.filter((t, i) => i < tabIndex);

   for (const tab of leftTabs)
      removeTab({ uid: props.connection.uid, tab: tab.uid });
};

const closeTabsToRight = () => {
   const tabs = contextGroupTabs();
   const tabIndex = tabs.findIndex(t => t.uid === selectedContextTab.value.uid);
   const leftTabs = tabs.filter((t, i) => i > tabIndex);

   for (const tab of leftTabs)
      removeTab({ uid: props.connection.uid, tab: tab.uid });
};

const showProcessesModal = () => {
   isProcessesModal.value = true;
};

const hideProcessesModal = () => {
   isProcessesModal.value = false;
};

const showVariablesModal = () => {
   isVariablesModal.value = true;
};

const hideVariablesModal = () => {
   isVariablesModal.value = false;
};

const showUsersModal = () => {
   isUsersModal.value = true;
};

const hideUsersModal = () => {
   isUsersModal.value = false;
};

/** The mouse wheel scrolls a tab bar horizontally */
const addWheelEvent = (group: TabGroup) => {
   const bar = tabWraps[group]?.$el;
   if (!bar || wheelBars.has(bar)) return;

   bar.addEventListener('wheel', (e: WheelEvent) => {
      if (e.deltaX !== 0) return; // If trackpad horizontal scroll

      if (e.deltaY > 0) bar.scrollLeft += 50;
      else bar.scrollLeft -= 50;
   });
   wheelBars.add(bar);
};

const contextMenu = (event: MouseEvent, tab: WorkspaceTab) => {
   selectedContextTab.value = tab;
   contextEvent.value = event;
   isTabContext.value = true;
};

const closeContext = () => {
   isTabContext.value = false;
};

(async () => {
   await addWorkspace(props.connection.uid);
   const isInitiated = await Connection.checkConnection(props.connection.uid);
   if (isInitiated)
      connectWorkspace(props.connection);
})();

const onCloseTab = () => {
   const currentTab = getSelectedTab();
   if (currentTab)
      closeTab(currentTab);
};

// Tab shortcuts act on the selected workspace only
const tabShortcutListeners: [string, () => void][] = [
   ['open-new-tab', () => addQueryTab()],
   ['close-tab', onCloseTab],
   ['next-tab', () => selectNextTab({ uid: props.connection.uid })],
   ['prev-tab', () => selectPrevTab({ uid: props.connection.uid })],
   // Emitted by the command palette
   ['open-users-management', showUsersModal],
   ['open-processes-list', showProcessesModal],
   ['open-variables', showVariablesModal],
   ...Array.from({ length: 9 }, (_, i): [string, () => void] => [`select-tab-${i + 1}`, () => {
      const tabs = getActiveGroupTabs(props.connection.uid);
      if (tabs[i])
         selectTab({ uid: props.connection.uid, tab: tabs[i].uid });
   }])
];

// One Workspace is mounted per saved connection: listening only while selected keeps a single
// listener per event (instead of one per connection, which exceeded the EventEmitter limit)
const toggleTabShortcuts = (enabled: boolean) => {
   for (const [event, listener] of tabShortcutListeners) {
      ipcRenderer.removeListener(event, listener);
      if (enabled) ipcRenderer.on(event, listener);
   }
};

watch(isSelected, toggleTabShortcuts, { immediate: true });

// A workspace is unmounted when its connection is deleted: its listeners must go with it
onBeforeUnmount(() => {
   toggleTabShortcuts(false);
   stopGroupsResize();
});
</script>

<style lang="scss">
// The cursor stays the resize one while the tab groups divider is dragged over the contents
body.is-resizing-tab-groups {
  cursor: ew-resize;
  user-select: none;
}

.workspace {
  padding: 0;
  margin: 0;

  // Tabs and console share the height, like the panel of VS Code: the console is below the tabs, not over them
  .workspace-tabs {
    overflow-y: hidden;
    height: calc(100vh - #{$excluding-size});
    position: relative;
    display: flex;
    flex-direction: column;

    > .workspace-groups,
    > .connection-panel-wrapper {
      flex: 1 1 auto;
      min-height: 0;
    }

    > .console-wrapper {
      position: relative;
      bottom: auto;
      flex: none;
    }

    // Tab bars on the first row, tab contents on the second: one column per group
    // As tall as the space above the console: the drop zones reach it even over contents shorter
    // than the window, like the query tabs
    .workspace-groups {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      position: relative;

      // Positioned with inset-inline-start (inline style): it follows the direction like the grid columns.
      // It also draws the line between the groups
      .workspace-groups-resizer {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 4px;
        margin-inline-start: -2px;
        cursor: ew-resize;
        z-index: 10;
        transition: background 0.2s;

        &::before {
          content: "";
          position: absolute;
          top: 0;
          bottom: 0;
          left: 1.5px;
          width: 1px;
          background: var(--border);
        }

        // Highlighted as a whole: the line would split it in two
        &:hover,
        body.is-resizing-tab-groups & {
          background: var(--primary-color-dark);

          &::before {
            display: none;
          }
        }
      }

      &.is-split {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);

        // A narrow group cuts its contents instead of drawing them over the other group.
        // Only horizontally: dropdowns of the toolbars still open downward. The tab bars scroll on their own
        .workspace-tab-pane {
          overflow-x: clip;
        }
      }

      .workspace-tab-bar-wrapper,
      .workspace-tab-pane {
        min-width: 0;
        grid-column: 1;

        &.group-1 {
          grid-column: 2;
        }
      }

      .workspace-tab-bar-wrapper {
        grid-row: 1;
      }

      // Drop zones: over the contents (same grid cells), only while a tab is dragged
      .workspace-drop-zone {
        grid-row: 2;
        grid-column: 1;
        position: relative;
        z-index: 20;
        min-width: 0;

        &.group-1 {
          grid-column: 2;
        }

        .workspace-drop-target {
          position: absolute;
          inset: 0;
          transition: background 0.15s;

          // Without split: the right half, where the new group would appear
          &.is-split-target {
            inset-inline-start: 50%;
          }

          &.is-over {
            background: color-mix(in srgb, var(--primary-color) 20%, transparent);
          }
        }
      }

      // The pane fills its cell, so its size follows the space left to the tab (useFillHeight);
      // its rows stay at the top instead of spreading apart
      .workspace-tab-pane {
        grid-row: 2;
        align-content: flex-start;

        // A chart keeps a lowest height (the grid shrinks instead): in a short window the pane scrolls
        // to reach it. Only there, so the dropdowns of the other tabs still open over the bottom
        &:has(.workspace-query-chart) {
          overflow-y: auto;
        }
      }

      // The tab shown by the other group: its underline is dimmed
      .workspace-tab-bar.is-inactive-group .tab-item.active::after {
        opacity: 0.35;
      }
    }

    .tab-block {
      margin-top: 0;
      flex-direction: row;
      align-items: flex-start;
      flex-wrap: nowrap;
      overflow: auto;
      margin-bottom: 0;

      &::-webkit-scrollbar {
        width: 2px;
        height: 2px;
      }

      .tab-item {
        width: fit-content;
        flex: initial;

        > a {
          padding: 0.2rem 0.6rem;
          cursor: pointer;
          display: flex;
          align-items: center;
          opacity: 0.7;
          transition: opacity 0.2s;

          &.badge::after {
            position: absolute;
            right: 35px;
            top: 25px;
          }

          .btn-clear {
            margin-left: 0.5rem;
            opacity: 0;
            transition: opacity 0.2s;
          }

          &:hover {
            opacity: 1;

            .btn-clear {
              opacity: 1;
            }
          }

          &.tab-add {
            padding: 0.2rem 0.4rem;
            margin-top: 2px;
            border: 0;

            // Spectre's a:focus shadow shows after a click too: the keyboard ring comes from main.scss
            &:focus {
              box-shadow: none;
            }
          }

          > span {
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            padding: 0 0.2rem;
          }
        }

        &.active a {
          opacity: 1;

          .btn-clear {
            opacity: 1;
          }
        }

        &.tools-dropdown {
          height: 34px;

          .tab-link:focus {
            opacity: 1;
            outline: 0;
            box-shadow: none;
          }

          .menu {
            min-width: 100%;

            .menu-item a {
              border-radius: $border-radius;
              color: inherit;
              display: block;
              margin: 0 -0.4rem;
              padding: 0.2rem 0.4rem;
              text-decoration: none;
              white-space: nowrap;
              border: 0;

              .tool-icon {
                line-height: 1;
                display: inline-block;
                font-size: 20px;
              }
            }
          }

          z-index: 9;
          position: absolute;
        }

        &.tools-dropdown + .tab-item {
          margin-left: 56px;
        }

        // After the last tab while there is room, then fixed on the end of the bar with the tabs passing under it
        &.tab-add-item {
          flex: none;
          position: sticky;
          right: 0;
          z-index: 8;

          // The tabs fade out before it (over the padding of the last one when nothing is under it)
          &::before {
            content: "";
            position: absolute;
            top: 0;
            bottom: var(--border-width-lg); // not over the underline of the active tab
            right: 100%;
            width: 10px;
            background: linear-gradient(to left, var(--bg-tabbar), transparent);
            pointer-events: none;
          }
        }

        .workspace-tools-link {
          padding-bottom: 0;
          padding-top: 0.3rem;
        }
      }
    }
  }
}

// Query tabs written by the AI agent
.workspace-tab-bar .tab-link.ai-tab svg {
  color: var(--primary-color);
}
</style>
