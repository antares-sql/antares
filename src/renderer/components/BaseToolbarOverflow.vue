<template>
   <div class="toolbar-overflow">
      <div v-show="!collapsed" class="toolbar-overflow-items">
         <slot />
      </div>
      <div
         v-if="collapsed"
         class="dropdown toolbar-overflow-more"
         :class="{'dropdown-right': alignRight}"
      >
         <button
            class="btn btn-dark btn-sm dropdown-toggle"
            :title="t('general.moreActions')"
            :aria-label="t('general.moreActions')"
            tabindex="0"
            @focus="alignMenu"
         >
            <BaseIcon icon-name="dots" :size="24" />
         </button>
         <ul v-if="slots.menu" class="menu text-left toolbar-overflow-menu">
            <slot name="menu" />
         </ul>
         <div v-else class="menu toolbar-overflow-menu toolbar-overflow-buttons">
            <slot />
         </div>
      </div>
   </div>
</template>

<script setup lang="ts">
import { computed, inject, ref, useSlots } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { TOOLBAR_LEVEL } from '@/libs/toolbar';

/**
 * Secondary actions of a `BaseToolbar`: when they don't fit even as icons, they go into a "more actions" (⋯) dropdown.
 * The dropdown shows the default slot again as a menu (buttons restyled as menu items: a button with an icon only needs
 * its text in a `toolbar-menu-label`), or the `menu` slot (`<li class="menu-item">` elements) when the actions need a custom menu.
 * Slot content is rendered twice while collapsed: don't put template refs in it.
 */
const { t } = useI18n();
const slots = useSlots();

const level = inject(TOOLBAR_LEVEL, ref(0));
const collapsed = computed(() => level.value === 2);
const alignRight = ref(false);

/** Opens the menu towards the left when it would overflow the window on the right */
const alignMenu = (e: FocusEvent) => {
   const toggle = e.target as HTMLElement;
   const menu = toggle.nextElementSibling as HTMLElement;
   const rect = toggle.getBoundingClientRect();
   const width = menu?.offsetWidth || 0;
   // `dropdown-right` aligns the menu to the end side of the toggle (mirrored in RTL)
   alignRight.value = document.documentElement.dir === 'rtl'
      ? rect.right - width < 0
      : rect.left + width > document.documentElement.clientWidth;
};
</script>

<style lang="scss">
.toolbar-overflow,
.toolbar-overflow-items {
  display: contents;
}

.toolbar-menu-label {
  display: none;

  .toolbar-overflow-menu & {
    display: inline;
    margin-left: 0.2rem; // As the icons followed by a text
  }
}

.toolbar-overflow-more {
  display: flex;
}

.toolbar-overflow-menu {
  min-width: 180px;

  .menu-item > a {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    white-space: nowrap;

    &.disabled {
      opacity: 0.5;
      pointer-events: none;
    }
  }

  // Toolbar buttons shown as menu items
  &.toolbar-overflow-buttons {
    padding: 0.2rem;

    .btn {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      width: 100%;
      height: auto;
      margin: 0 !important;
      padding: 0.2rem 0.4rem;
      border-color: transparent;
      background: transparent;
      color: inherit;
      white-space: nowrap;

      &:hover:not(:disabled) {
        background: var(--bg-hover-strong);
      }

      &:disabled {
        opacity: 0.5;
      }
    }

    .divider-vert {
      display: block;
      height: 0;
      margin: 0.2rem 0;
      padding: 0 !important;
      border-top: 1px solid var(--divider);

      &::before {
        display: none;
      }
    }
  }
}
</style>
