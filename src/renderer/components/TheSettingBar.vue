<template>
   <nav
      id="settingbar"
      ref="settingbar"
      :class="{ 'is-expanded': isExpanded }"
      :aria-label="t('application.mainNavigation')"
   >
      <!-- Tab on the right edge, shown on hover (and on keyboard focus): widens the bar to show the full names -->
      <button
         ref="expandToggle"
         type="button"
         class="settingbar-expand-tab"
         :style="{ top: `${sidebarConnectionsHeight / 2}px` }"
         :aria-label="isExpanded ? t('connection.collapseConnections') : t('connection.expandConnections')"
         :aria-expanded="isExpanded"
         @click="toggleExpanded"
      >
         <BaseIcon icon-name="chevron-right" :size="16" />
      </button>
      <div
         ref="sidebarConnections"
         class="settingbar-top-elements"
         @scroll.passive="hideAllPoppers()"
      >
         <SettingBarContext
            v-if="isContext"
            :context-event="contextEvent"
            :context-connection="contextConnection"
            @close-context="isContext = false"
         />
         <ul class="settingbar-elements">
            <SettingBarConnections
               v-model="connectionsArr"
               @context="contextMenu"
            />
         </ul>
      </div>

      <div class="settingbar-middle-elements">
         <ul class="settingbar-elements">
            <li
               v-if="isScrollable"
               v-tooltip="{
                  strategy: 'fixed',
                  placement: 'right',
                  popperClass: 'settingbar-tooltip',
                  content: t('connection.allConnections'),
                  disabled: isExpanded
               }"
               v-button="t('connection.allConnections')"
               class="settingbar-element btn btn-link"
               @click="emit('show-connections-modal'); collapse()"
            >
               <div class="settingbar-element-icon-wrapper">
                  <BaseIcon
                     icon-name="dots"
                     class="settingbar-element-icon"
                     :size="24"
                  />
               </div>
               <span class="settingbar-element-label">{{ t('connection.allConnections') }}</span>
            </li>
            <li
               v-tooltip="{
                  strategy: 'fixed',
                  placement: 'right',
                  popperClass: 'settingbar-tooltip',
                  content: t('connection.addConnection'),
                  disabled: isExpanded
               }"
               v-button="t('connection.addConnection')"
               class="settingbar-element btn btn-link"
               :class="{ 'selected': 'NEW' === selectedWorkspace }"
               :aria-pressed="'NEW' === selectedWorkspace"
               @click="selectWorkspace('NEW')"
            >
               <div class="settingbar-element-icon-wrapper">
                  <BaseIcon
                     icon-name="plus"
                     class="settingbar-element-icon"
                     :size="24"
                  />
               </div>
               <span class="settingbar-element-label">{{ t('connection.addConnection') }}</span>
            </li>
         </ul>
      </div>

      <div class="settingbar-bottom-elements">
         <ul class="settingbar-elements">
            <!-- Background tasks: shown from the first one until the list is emptied, on top so the others don't move -->
            <li
               v-if="tasks.length"
               v-tooltip="{
                  strategy: 'fixed',
                  placement: 'right',
                  popperClass: 'settingbar-tooltip',
                  content: tasksLabel,
                  disabled: isExpanded
               }"
               v-button="tasksLabel"
               class="settingbar-element btn btn-link settingbar-tasks"
               @click="showTasksModal(); collapse()"
            >
               <div class="settingbar-element-icon-wrapper">
                  <div
                     class="settingbar-element-icon"
                     :class="{ 'badge badge-failed': hasFailedTasks }"
                  >
                     <svg
                        v-if="runningTasks.length"
                        class="settingbar-tasks-ring"
                        :class="{ 'is-indeterminate': overallProgress === null }"
                        viewBox="0 0 36 36"
                        aria-hidden="true"
                     >
                        <circle
                           class="ring-track"
                           cx="18"
                           cy="18"
                           r="16"
                        />
                        <circle
                           class="ring-value"
                           cx="18"
                           cy="18"
                           r="16"
                           pathLength="100"
                           :stroke-dasharray="`${overallProgress ?? 25} 100`"
                        />
                     </svg>
                     <BaseIcon
                        icon-name="tasks"
                        :size="20"
                     />
                  </div>
               </div>
               <span class="settingbar-element-label">{{ t('tasks.tasks') }}</span>
            </li>
            <li
               v-tooltip="{
                  strategy: 'fixed',
                  placement: 'right',
                  popperClass: 'settingbar-tooltip',
                  content: t('application.note', 2),
                  disabled: isExpanded
               }"
               v-button="t('application.note', 2)"
               class="settingbar-element btn btn-link"
               @click="showScratchpad(); collapse()"
            >
               <div class="settingbar-element-icon-wrapper">
                  <BaseIcon
                     icon-name="notebook"
                     class="settingbar-element-icon"
                     :size="24"
                  />
               </div>
               <span class="settingbar-element-label">{{ t('application.note', 2) }}</span>
            </li>
            <li
               v-tooltip="{
                  strategy: 'fixed',
                  placement: 'right',
                  popperClass: 'settingbar-tooltip',
                  content: t('application.settings'),
                  disabled: isExpanded
               }"
               v-button="t('application.settings')"
               class="settingbar-element btn btn-link"
               @click="showSettingModal('general'); collapse()"
            >
               <div class="settingbar-element-icon-wrapper">
                  <div
                     class="settingbar-element-icon"
                     :class="{ 'badge badge-update': hasUpdates }"
                  >
                     <BaseIcon
                        icon-name="cog"
                        :size="24"
                     />
                  </div>
               </div>
               <span class="settingbar-element-label">{{ t('application.settings') }}</span>
            </li>
         </ul>
      </div>
   </nav>
</template>

<script setup lang="ts">
import { useElementBounding, useEventListener } from '@vueuse/core';
import { ipcRenderer } from 'electron';
import { hideAllPoppers } from 'floating-vue';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, provide, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import SettingBarConnections from '@/components/SettingBarConnections.vue';
import SettingBarContext from '@/components/SettingBarContext.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { useApplicationStore } from '@/stores/application';
import { SidebarElement, useConnectionsStore } from '@/stores/connections';
import { useTasksStore } from '@/stores/tasks';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();
localStorage.setItem('opened-folders', '[]');

const applicationStore = useApplicationStore();
const connectionsStore = useConnectionsStore();
const workspacesStore = useWorkspacesStore();
const tasksStore = useTasksStore();

const { updateStatus } = storeToRefs(applicationStore);
const { tasks, running: runningTasks, overallProgress } = storeToRefs(tasksStore);
const { showTasksModal } = tasksStore;
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);
const { connectionsOrder } = storeToRefs(connectionsStore);

const { showSettingModal, showScratchpad } = applicationStore;
const { updateConnectionsOrder, initConnectionsOrder } = connectionsStore;
const { selectWorkspace } = workspacesStore;

const emit = defineEmits(['show-connections-modal']);

const sidebarConnections: Ref<HTMLDivElement> = ref(null);
const isContext: Ref<boolean> = ref(false);
const isScrollable: Ref<boolean> = ref(false);
const contextEvent: Ref<MouseEvent> = ref(null);
const contextConnection: Ref<SidebarElement> = ref(null);
const sidebarConnectionsHeight = ref(useElementBounding(sidebarConnections)?.height);

const connectionsArr = computed({
   get: () => connectionsOrder.value,
   set: (value: SidebarElement[]) => {
      updateConnectionsOrder(value);
   }
});

const hasFailedTasks = computed(() => tasks.value.some(task => task.status === 'error'));
/** Name and state for the tooltip and screen readers, e.g. "Tasks: one task running" */
const tasksLabel = computed(() => `${t('tasks.tasks')}: ${t('tasks.runningCount', { count: runningTasks.value.length }, runningTasks.value.length)}`);

const hasUpdates = computed(() => ['available', 'downloading', 'downloaded', 'link'].includes(updateStatus.value));

const contextMenu = (event: MouseEvent, connection: SidebarElement) => {
   contextEvent.value = event;
   contextConnection.value = connection;
   isContext.value = true;
};

watch(sidebarConnectionsHeight, (value) => {
   isScrollable.value = value < sidebarConnections.value.scrollHeight;
});

watch(selectedWorkspace, (newVal, oldVal) => {
   if (newVal !== oldVal) {
      setTimeout(() => {
         const element = document.querySelector<HTMLElement>('.settingbar-element.selected');
         if (element) {
            element.setAttribute('tabindex', '-1');
            element.focus();
            element.removeAttribute('tabindex');
         }
      }, 150);
   }
});

// Expanded bar: drawn over the explorer with the full names of the connections, icons stay where they are.
// It's a quick look: it closes when a connection is chosen, on a click outside the bar and with Esc
const settingbar = ref<HTMLElement>(null);
const expandToggle = ref<HTMLElement>(null);
const isExpanded = ref(false);
provide('settingbarExpanded', isExpanded);

const collapse = () => {
   isExpanded.value = false;
};

const toggleExpanded = () => {
   hideAllPoppers();
   isExpanded.value = !isExpanded.value;
};

watch(selectedWorkspace, collapse);

// Modals opened from the bar (connection appearance, delete confirm...) are teleported out of it, and context menus
// handle their own Esc: while one is open the bar stays as it is, also when it closes
const isOverlayOpen = () => !!document.querySelector('.modal.active, .context .context-container');

useEventListener(document, 'pointerdown', (e: PointerEvent) => {
   if (!isExpanded.value || settingbar.value?.contains(e.target as Node)) return;
   if (isOverlayOpen() || (e.target as Element).closest?.('.modal, .context')) return;
   collapse();
}, { capture: true });

// Capture phase: checked before a modal handles the same Esc and closes
useEventListener(window, 'keydown', (e: KeyboardEvent) => {
   if (!isExpanded.value || e.key !== 'Escape' || isOverlayOpen()) return;
   // Close the bar only when the focus is in it or nowhere (an editor may use Esc for itself)
   const active = document.activeElement;
   if (active && active !== document.body && !settingbar.value?.contains(active)) return;
   collapse();
   if (isKeyboardModality() && settingbar.value?.contains(active))
      expandToggle.value?.focus();
}, { capture: true });

// From the command palette: the tab is visible only on hover
const showConnectionNames = () => {
   isExpanded.value = true;
   if (isKeyboardModality()) // after the palette has given the focus back
      setTimeout(() => expandToggle.value?.focus(), 50);
};
ipcRenderer.on('show-connection-names', showConnectionNames);
onBeforeUnmount(() => ipcRenderer.removeListener('show-connection-names', showConnectionNames));

// At startup, open the folder holding the selected connection (once: later the user decides which folders are open).
// The selection resolves when the workspaces are loaded, so wait for the first real one
const revealedFolder = ref<string>(null);
provide('revealedFolder', revealedFolder);
let isRevealDone = false;
const stopReveal = watch(selectedWorkspace, uid => {
   if (isRevealDone || !uid || uid === 'NEW') return;
   isRevealDone = true;
   revealedFolder.value = connectionsStore.getFolders.find(folder => folder.connections.includes(uid))?.uid ?? null;
   stopReveal?.();
}, { immediate: true });

if (!connectionsArr.value.length)
   initConnectionsOrder();
</script>

<style lang="scss">
#settingbar {
   width: $settingbar-width;
   height: calc(100vh - #{$excluding-size});
   display: flex;
   flex-direction: column;
   //  justify-content: space-between;
   align-items: stretch; // groups anchored to the left edge: they must not move when the bar expands
   flex-shrink: 0;
   position: relative; // for the expand tab
   padding: 0;
   z-index: 9;

   // Over the tab bar tools (z-index 9 too) while the expand tab or the expanded bar can be on top of them
   &:hover,
   &:focus-within,
   &.is-expanded {
      z-index: 10;
   }

   // Expanded, the bar grows over the explorer: the negative margin keeps its place in the layout unchanged.
   // The width changes at once, so every element is already where it ends up, and the reveal is animated by
   // clipping: icons can't move, not even during the animation. In the expanded bar each element keeps the
   // width it has in the narrow one by subtracting $settingbar-expansion from its own (also when the
   // connections scroll and their scrollbar takes some pixels)
   &.is-expanded {
      width: $settingbar-expanded-width;
      margin-right: -$settingbar-expansion;
      box-shadow: 4px 0 16px 0 var(--shadow-color);
      animation: settingbar-reveal 0.2s ease-out;

      .settingbar-elements {
         width: $settingbar-expanded-width;
      }

      .settingbar-elements .settingbar-element {
         justify-content: flex-start;

         .settingbar-element-icon-wrapper {
            flex: 0 0 calc(100% - #{$settingbar-expansion});
         }
      }

      .settingbar-element-name {
         opacity: 0;
      }

      .settingbar-element-label {
         opacity: 1;
         transform: none;
      }

      .settingbar-expand-tab {
         opacity: 1;
         pointer-events: auto;
         transition-delay: 0s;

         svg {
            transform: rotate(180deg);
         }
      }

      .folder-element-name {
         opacity: 0;
      }

      // A connection dragged out of a folder: icon and name where they will be once dropped
      .folder-element.ghost:not(.folder-container > *) {
         padding-right: calc(#{$settingbar-expansion} + 4px); // its own padding

         .settingbar-element-label {
            left: calc(#{$settingbar-width} - 4px); // its margin
            bottom: 0.57rem;
            height: auto;
         }
      }

      // Folders: the closed one keeps its size (its label is on the right), the open one widens
      // with its icons anchored to the column they have in the narrow bar
      .folder-container:not(.opened) {
         width: calc(100% - #{$settingbar-expansion});
         flex: none;
      }

      // Centered in the narrow column as in the narrow bar (icons are 36px)
      .folder-container.opened {
         .folder-element {
            justify-content: flex-start;

            .folder-element-icon {
               margin: 0 0 0 calc((100% - #{$settingbar-expansion} - 36px) / 2);
            }
         }

         .folder-icon {
            justify-content: flex-start;
            padding-left: calc((100% - #{$settingbar-expansion} - 36px) / 2);
         }
      }
   }

   @keyframes settingbar-reveal {
      from { clip-path: inset(0 $settingbar-expansion 0 0); }
      to { clip-path: inset(0 -2rem 0 0); } // room for the shadow
   }

   :root[data-reduced-motion] &.is-expanded {
      animation: none;
   }

   // RTL: postcss-rtlcss mirrors margins and positions, not clip paths and rotations
   :root[dir="rtl"] &.is-expanded {
      animation-name: settingbar-reveal-rtl;
   }

   @keyframes settingbar-reveal-rtl {
      from { clip-path: inset(0 0 0 $settingbar-expansion); }
      to { clip-path: inset(0 0 0 -2rem); }
   }

   :root[dir="rtl"] & .settingbar-expand-tab svg {
      transform: rotate(180deg);
   }

   :root[dir="rtl"] &.is-expanded .settingbar-expand-tab svg {
      transform: none;
   }

   // Tab on the right edge, halfway down the connections: shown after a short hover on the bar (not while the mouse only crosses it),
   // on keyboard focus and while the bar is expanded
   .settingbar-expand-tab {
      position: absolute;
      top: 50%; // set inline to the middle of the connections section
      transform: translateY(-50%);
      left: 100%;
      z-index: 2;
      width: 1.1rem;
      height: 2.8rem;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      border: none;
      border-radius: 0 var(--radius-lg) var(--radius-lg) 0;
      // The accent of the connection, muted like the background of an open folder (opaque: it lies over the explorer)
      background: color-mix(in srgb, var(--primary-color) 28%, var(--bg-settingbar));
      color: var(--settingbar-text);
      box-shadow: 1px 0 3px 0 color-mix(in srgb, var(--shadow-color) 30%, transparent);
      cursor: pointer;
      opacity: 0;
      pointer-events: none;
      // It lingers a moment after the pointer leaves the bar, so it can still be reached from a little farther away
      transition:
         opacity 0.18s ease-in 0.12s, // gone 0.3s after the pointer left, wait included
         pointer-events 0s 0.25s allow-discrete, // clickable until it is almost gone
         background-color 0.25s, // also when the accent changes with the connection
         color 0.25s;

      svg {
         transition: transform 0.2s;
      }

      &:hover {
         background: color-mix(in srgb, var(--primary-color) 45%, var(--bg-settingbar));
      }

      &:focus-visible {
         opacity: 1;
         pointer-events: auto;
         transition-delay: 0s;
      }
   }

   &:hover .settingbar-expand-tab {
      opacity: 1;
      pointer-events: auto;
      transition-delay: 0.15s, 0.15s, 0s, 0s; // only the appearance waits, not the color
      transition-duration: 0.12s, 0s, 0.25s, 0.25s; // and it appears quickly
   }

   // Expanded: an open folder (tinted with its color in both states) gets a stripe in its color, its name as a heading
   // and its connections indented under it, so what is inside a folder is clear at a glance (icons don't move)
   &.is-expanded .folder-container.opened {
      box-shadow: inset 3px 0 0 var(--folder-color, var(--settingbar-text));

      .folder-icon .settingbar-element-label {
         font-weight: 600;
      }

      .folder-element .settingbar-element-label {
         padding-left: 0.6rem;
      }
   }

   // Labels inside a folder: their box starts after the folder and container paddings
   .settingbar-element-label.settingbar-element-label--nested {
      left: calc(#{$settingbar-width} - 0.2rem - 4px);
   }

   // Next to the icon of a connection in a folder (the name under it is hidden)
   .settingbar-element-label.settingbar-element-label--icon {
      bottom: auto;
      height: 36px;
   }

   // Next to the icon of a top-level connection, which shares its cell with the name under it
   .settingbar-element-label.settingbar-element-label--named {
      bottom: 0.57rem;
   }

   // Full name on the right of the icon, shown only when the bar is expanded
   .settingbar-element-label {
      position: absolute;
      left: $settingbar-width;
      right: 0.5rem;
      top: 0;
      bottom: 0;
      display: flex;
      align-items: center;
      gap: 0.4rem;
      overflow: hidden;
      white-space: nowrap;
      text-align: left;
      font-size: 0.75rem;
      color: var(--settingbar-text);
      opacity: 0;
      transform: translateX(-0.4rem);
      transition: opacity 0.15s 0.05s, transform 0.2s 0.03s;
      pointer-events: none;

      .settingbar-element-label-text {
         overflow: hidden;
         text-overflow: ellipsis;
      }

      // Name over where the connection points (host:port or file name), quieter
      .settingbar-element-label-body {
         display: flex;
         flex-direction: column;
         gap: 0.2rem;
         min-width: 0;
         line-height: 1.15;
      }

      .settingbar-element-label-sub {
         overflow: hidden;
         text-overflow: ellipsis;
         font-size: 0.6rem;
         opacity: 0.6;
      }

      .settingbar-element-label-flag {
         flex-shrink: 0;
         margin-left: auto;
         opacity: 0.6;
      }

      .settingbar-element-count {
         flex-shrink: 0;
         margin-left: auto;
         font-size: 0.65rem;
         line-height: 1rem;
         padding: 0 0.35rem;
         border-radius: 0.5rem;
         background: color-mix(in srgb, var(--settingbar-text) 18%, transparent);
      }
   }

   .settingbar-top-elements {
      overflow-x: hidden;
      overflow-y: overlay;
      width: 100%;

      &::-webkit-scrollbar {
         width: 3px;
      }
   }

   .settingbar-bottom-elements {
      z-index: 1;
      margin-top: auto;
   }

   .settingbar-elements {
      list-style: none;
      text-align: center;
      width: $settingbar-width; // fixed: the scrollbar of the connections overlaps it without shrinking it
      padding: 0;
      margin: 0;

      li {
         margin: 0;
         background: var(--bg-settingbar);

         &.ghost {
            border-radius: $border-radius;

            .settingbar-element {
               &.selected::before {
                  height: 0;
                  width: 0;
               }
            }
         }
      }

      .settingbar-element {
         height: $settingbar-width;
         width: 100%;
         margin: 0;
         opacity: 0.6;
         transition: opacity 0.2s;
         display: flex;
         align-items: center;
         justify-content: center;
         border-radius: 0;
         padding: 0;
         position: relative;
         border: none;

         &:hover {
            opacity: 1;
         }

         &.selected {
            opacity: 1;

            &::before {
               height: 2.5rem; // same as connections inside folders
            }
         }

         &::before {
            content: "";
            position: absolute; // out of the flow, as in folders: it must not push the icon off the center
            left: 0;
            top: 50%;
            transform: translateY(-50%); // grows from the center
            height: 0;
            width: 3px;
            transition: height 0.2s;
            background-color: color-mix(in srgb, var(--settingbar-text) 80%, transparent);
            border-radius: $border-radius;
         }

         .settingbar-element-icon-wrapper {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            width: 100%;

            .settingbar-element-icon {
               &.badge::after {
                  top: 10px;
                  right: -3px;
                  position: absolute;
               }

               &.badge-update::after {
                  bottom: initial;
               }
            }

            .settingbar-element-name {
               font-size: 65%;
               max-width: 90%;
               font-style: normal;
               display: block;
               overflow: hidden;
               white-space: nowrap;
               text-overflow: ellipsis;
               width: calc($settingbar-width - 15px);
               line-height: 1.1;
               color: color-mix(in srgb, var(--settingbar-text) 80%, transparent);
               text-align: center;
               transition: opacity 0.12s;
            }
         }
      }
   }
}

// Tooltips of the setting bar (popperClass): they only show a name, and must not catch the mouse on its way to the expand tab
.settingbar-tooltip {
   pointer-events: none;
}
.settingbar-tasks .settingbar-element-icon {
   position: relative;
   display: flex;
   align-items: center;
   justify-content: center;
   width: 30px;
   height: 30px;
}

// Progress of the running tasks around the icon: an arc that turns when no percentage is known
.settingbar-tasks-ring {
   position: absolute;
   inset: 0;
   width: 100%;
   height: 100%;
   transform: rotate(-90deg);

   circle {
      fill: none;
      stroke-width: 2.5;
   }

   .ring-track {
      stroke: var(--border-subtle);
   }

   .ring-value {
      stroke: var(--primary-color);
      stroke-linecap: round;
      transition: stroke-dasharray 0.3s;
   }

   &.is-indeterminate {
      animation: settingbar-tasks-spin 1.2s linear infinite;
   }
}

@keyframes settingbar-tasks-spin {
   from {
      transform: rotate(-90deg);
   }

   to {
      transform: rotate(270deg);
   }
}

:root[data-reduced-motion] .settingbar-tasks-ring {
   animation: none;

   .ring-value {
      transition: none;
   }
}
</style>
