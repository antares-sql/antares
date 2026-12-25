<template>
   <div class="workspace-tabs-menu">
      <button
         class="workspace-tabs-menu-toggle"
         type="button"
         :title="withChanges(t('application.openTabs'))"
         :aria-label="withChanges(label)"
         aria-haspopup="menu"
         :aria-expanded="isOpen"
         :aria-controls="id"
         @click="toggleMenu"
      >
         <span class="tabs-menu-icon" :class="{'badge': hasChanges}">
            <BaseIcon icon-name="chevron-down" :size="20" />
         </span>
      </button>
      <ul
         v-if="isOpen"
         :id="id"
         ref="popover"
         class="menu"
         role="menu"
         :aria-label="label"
         :style="{ marginInlineStart: `${offset}px` }"
         @keydown="onKeydown"
      >
         <li
            v-if="tabs.length"
            class="tabs-menu-section"
            role="none"
         >
            <div class="tabs-menu-heading" aria-hidden="true">
               {{ t('application.openTabs') }}
            </div>
            <ul role="group" :aria-label="t('application.openTabs')">
               <li
                  v-for="tab of tabs"
                  :key="tab.uid"
                  class="menu-item"
                  :class="{'is-current': tab.uid === shownTab}"
                  role="none"
                  @mousedown.middle.prevent
                  @mouseup.middle="emit('close-tab', tab)"
               >
                  <a
                     class="tabs-menu-item c-hand"
                     role="menuitem"
                     tabindex="-1"
                     :data-menu-tab="tab.uid"
                     :aria-current="tab.uid === shownTab ? 'true' : undefined"
                     :title="labels[tab.uid]?.title"
                     @click="selectTab(tab)"
                  >
                     <span class="tabs-menu-icon" :class="{'badge': tab.isChanged}">
                        <BaseIcon :icon-name="labels[tab.uid]?.icon" :size="18" />
                     </span>
                     <span
                        class="tabs-menu-name"
                        :class="{'text-italic is-temp': labels[tab.uid]?.isTemp}"
                        dir="auto"
                     >{{ labels[tab.uid]?.name }}</span>
                     <span v-if="labels[tab.uid]?.index">#{{ labels[tab.uid].index }}</span>
                  </a>
                  <!-- For the mouse: from the keyboard Delete closes the focused tab, as in the tab bar -->
                  <button
                     class="btn btn-clear"
                     type="button"
                     tabindex="-1"
                     aria-hidden="true"
                     :title="t('application.closeTab')"
                     @click="emit('close-tab', tab)"
                  />
               </li>
            </ul>
         </li>
         <li
            v-if="closedTabs.length"
            class="tabs-menu-section tabs-menu-closed"
            role="none"
         >
            <div class="tabs-menu-heading" aria-hidden="true">
               {{ t('application.recentlyClosed') }}
            </div>
            <ul role="group" :aria-label="t('application.recentlyClosed')">
               <li
                  v-for="tab of closedTabs"
                  :key="tab.uid"
                  class="menu-item"
                  role="none"
               >
                  <a
                     class="tabs-menu-item c-hand"
                     role="menuitem"
                     tabindex="-1"
                     :title="labels[tab.uid]?.title"
                     @click="reopenTab(tab)"
                  >
                     <span class="tabs-menu-icon">
                        <BaseIcon :icon-name="labels[tab.uid]?.icon" :size="18" />
                     </span>
                     <span class="tabs-menu-name" dir="auto">{{ labels[tab.uid]?.name }}</span>
                     <span v-if="labels[tab.uid]?.index">#{{ labels[tab.uid].index }}</span>
                  </a>
               </li>
            </ul>
         </li>
      </ul>
   </div>
</template>

<script setup lang="ts">
import { computed, nextTick, PropType, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useAnchoredPopover } from '@/composables/useAnchoredPopover';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { WorkspaceTab } from '@/stores/workspaces';

/** List of the open tabs of a tab bar, to reach the ones out of sight without scrolling it, and of the closed ones */
const { t } = useI18n();

const props = defineProps({
   tabs: { type: Array as PropType<WorkspaceTab[]>, required: true },
   /** Closed tabs of the connection, newest first */
   closedTabs: { type: Array as PropType<WorkspaceTab[]>, required: true },
   /** Icon, name and tooltip of the tabs, by uid */
   labels: { type: Object as PropType<Record<string, { icon: string; name: string; index?: number; isTemp: boolean; title: string }>>, required: true },
   /** Tab shown by the bar */
   shownTab: String,
   label: String
});

const emit = defineEmits(['select-tab', 'close-tab', 'reopen-tab']);

// Not a `.dropdown`: it stays open while tabs are closed one after the other
const { id, isOpen, popover, open, close } = useAnchoredPopover('tabs-menu');

/** Unsaved changes in a tab of the bar, maybe one out of sight */
const hasChanges = computed(() => props.tabs.some(tab => tab.isChanged));
/** The dot of the button, in words */
const withChanges = (text: string) => hasChanges.value ? `${text} (${t('application.unsavedChanges').toLowerCase()})` : text;

/** Shift that keeps the menu inside the tabs area, from a group narrower than it */
const offset = ref(0);

const menuEl = () => popover.value as HTMLElement;
const menuItems = () => [...menuEl().querySelectorAll<HTMLElement>('[role="menuitem"]')];

const placeMenu = () => {
   const menu = menuEl().getBoundingClientRect();
   const area = menuEl().closest('.workspace-tabs').getBoundingClientRect();
   const margin = 4;
   const isRtl = document.documentElement.dir === 'rtl';
   const overflow = isRtl ? area.left + margin - menu.left : menu.right - (area.right - margin);
   offset.value = overflow > 0 ? -overflow : 0;
};

const toggleMenu = async () => {
   if (isOpen.value) {
      close();
      return;
   }
   offset.value = 0;
   open();
   await nextTick();
   placeMenu();
   const current = menuItems().find(item => item.dataset.menuTab === props.shownTab) || menuItems()[0];
   current?.scrollIntoView({ block: 'nearest' });
   if (isKeyboardModality()) current?.focus();
};

const selectTab = (tab: WorkspaceTab) => {
   close();
   emit('select-tab', tab);
};

const reopenTab = (tab: WorkspaceTab) => {
   close();
   emit('reopen-tab', tab);
};

const closeFocused = async (index: number) => {
   const tab = props.tabs[index];
   emit('close-tab', tab);
   // Tabs with unsaved changes ask before closing
   if (tab.isChanged) return;
   await nextTick();
   if (!menuEl()) return;
   // Among the open tabs, so Delete can be pressed again; the closed ones follow them
   menuItems()[Math.max(0, Math.min(index, props.tabs.length - 1))]?.focus();
};

const onKeydown = (event: KeyboardEvent) => {
   const items = menuItems();
   const index = items.indexOf(event.target as HTMLElement);

   switch (event.key) {
      case 'ArrowDown':
         items[(index + 1) % items.length]?.focus();
         break;
      case 'ArrowUp':
         items[(index - 1 + items.length) % items.length]?.focus();
         break;
      case 'Home':
         items[0]?.focus();
         break;
      case 'End':
         items[items.length - 1]?.focus();
         break;
      case 'Enter':
      case ' ':
         items[index]?.click();
         break;
      case 'Delete':
         if (props.tabs[index]) closeFocused(index); // not a closed one
         break;
      case 'Escape':
         close();
         break;
      case 'Tab':
         close();
         return;
      default:
         return;
   }
   event.preventDefault();
   event.stopPropagation();
};
</script>

<style lang="scss">
.workspace-tabs-menu {
  position: relative;
  flex: none;
  // As the tab bar beside it
  background: var(--bg-tabbar);
  border-bottom: var(--border-width) solid var(--border-subtle);

  .tabs-menu-icon {
    position: relative;
    display: flex;
    flex: none;

    // Unsaved changes dot on the corner of the icon, as in the tabs
    &.badge::after {
      position: absolute;
      top: -2px;
      right: -4px;
      transform: none;
    }
  }

  .workspace-tabs-menu-toggle {
    display: flex;
    align-items: center;
    height: 100%;
    padding: 0 0.35rem;
    border: 0;
    background: transparent;
    color: var(--text);
    opacity: 0.7;
    cursor: pointer;
    transition: opacity 0.2s;

    &:hover,
    &[aria-expanded="true"] {
      opacity: 1;
    }
  }

  .menu {
    position: absolute;
    top: 100%;
    inset-inline-start: 0;
    z-index: 400; // as the context menus: over the buttons floating on the editors
    min-width: 11rem;
    max-width: 18rem;
    max-height: 50vh;
    overflow-y: auto;

    .tabs-menu-section {
      margin: 0;

      &:not(:first-child) {
        margin-top: 0.3rem;
        border-top: var(--border-width) solid var(--divider);
      }

      ul {
        margin: 0;
        list-style: none;
      }
    }

    .tabs-menu-heading {
      padding: 0.3rem 0.8rem 0.1rem;
      color: var(--text-muted);
      font-size: 0.6rem;
    }

    .tabs-menu-closed .menu-item .tabs-menu-item {
      padding-right: 0.4rem; // no close button
    }

    .menu-item {
      position: relative;
      display: flex;
      align-items: center;
      margin: 0;

      .tabs-menu-item {
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        min-width: 0;
        margin: 0;
        height: 1.4rem; // the close button (1rem) has the same room above, below and beside it
        padding: 0 1.4rem 0 0.4rem;
        border-radius: $border-radius;
        color: inherit;
        text-decoration: none;
        white-space: nowrap;
      }

      &.is-current .tabs-menu-item {
        font-weight: bold;
      }

      .tabs-menu-icon {
        margin-right: 0.35rem;
      }

      .tabs-menu-name {
        min-width: 0;
        margin-inline-end: 0.35rem;
        overflow: hidden;
        text-overflow: ellipsis;

        // Temporary tab: dashed line, as in the tab bar
        &.is-temp {
          text-decoration: underline dashed var(--border-width);
          text-underline-offset: 3px;
        }
      }

      .btn-clear {
        position: absolute;
        right: 0.6rem; // 0.4rem are the padding of the row, outside the box of its item
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0;
        font-size: 0.6rem; // as in the tabs
        line-height: 1;
        opacity: 0;
        transition: opacity 0.2s;
      }

      // The whole row, also with the mouse on its close button
      &:hover {
        .tabs-menu-item {
          color: var(--menu-hover-text);
          background: var(--menu-hover-bg);
        }

        .btn-clear {
          color: var(--menu-hover-text);
          opacity: 1;
        }
      }
    }
  }
}
</style>
