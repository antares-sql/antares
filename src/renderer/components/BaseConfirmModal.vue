<template>
   <div class="dummy-wrapper">
      <Teleport to="#window-content">
         <div class="modal active" :class="modalSizeClass">
            <a
               class="modal-overlay"
               aria-hidden="true"
               @click="hideModal"
            />
            <div ref="trapRef" class="modal-container">
               <div v-if="hasHeader" class="modal-header pl-2">
                  <div class="modal-title h6">
                     <slot name="header" />
                  </div>
                  <a
                     v-button="t('general.close')"
                     class="btn btn-clear"
                     @click="hideModal"
                  />
               </div>
               <div v-if="hasDefault" class="modal-header">
                  <div class="modal-title h6">
                     <slot />
                  </div>
                  <a
                     v-button="t('general.close')"
                     class="btn btn-clear"
                     @click="hideModal"
                  />
               </div>
               <!-- With a sidebar: list on the left for the whole height, body and footer on the right -->
               <div :class="hasSidebar ? 'modal-split' : 'modal-contents'" :style="hasSidebar && splitHeight ? { height: `min(${splitHeight}, 60vh)` } : null">
                  <div v-if="hasSidebar" class="modal-sidebar">
                     <slot name="sidebar" />
                  </div>
                  <div :class="hasSidebar ? 'modal-main' : 'modal-contents'">
                     <div v-if="hasBody" class="modal-body pb-0">
                        <a
                           v-if="!hasHeader && !hasDefault"
                           v-button="t('general.close')"
                           class="btn btn-clear"
                           @click="hideModal"
                        />
                        <div class="content">
                           <slot name="body" />
                           <p v-if="irreversible" class="text-error mb-2">
                              {{ t('general.cannotBeUndone') }}
                           </p>
                        </div>
                     </div>
                     <div v-if="!hideFooter" class="modal-footer">
                        <button
                           class="btn mr-2"
                           :class="destructive ? 'btn-error' : 'btn-primary'"
                           :disabled="confirmDisabled"
                           @click.stop="confirmModal"
                        >
                           {{ confirmText || t('general.confirm') }}
                        </button>
                        <button
                           class="btn btn-link"
                           @click="hideModal"
                        >
                           {{ cancelText || t('general.cancel') }}
                        </button>
                     </div>
                  </div>
               </div>
            </div>
         </div>
      </Teleport>
   </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, PropType, useSlots } from 'vue';
import { useI18n } from 'vue-i18n';

import { useFocusTrap } from '@/composables/useFocusTrap';

const { t } = useI18n();

const props = defineProps({
   size: {
      type: String as PropType<'small' | 'medium' | '400' | 'large' | 'resize'>,
      validator: (prop: string) => ['small', 'medium', '400', 'large', 'resize'].includes(prop),
      default: 'small'
   },
   hideFooter: {
      type: Boolean,
      default: false
   },
   confirmText: String,
   cancelText: String,
   disableAutofocus: {
      type: Boolean,
      default: false
   },
   closeOnConfirm: {
      type: Boolean,
      default: true
   },
   /** With a sidebar: height of the dialog content when the default one (60vh, which stays the maximum) is too much */
   splitHeight: String,
   /** It deletes something: red confirm button. Its text must name the action, not just "Confirm" */
   destructive: {
      type: Boolean,
      default: false
   },
   /** Says that the action can't be undone (what is lost is in the database) */
   irreversible: {
      type: Boolean,
      default: false
   },
   /** The confirm button is disabled (e.g. until a confirmation is typed) */
   confirmDisabled: {
      type: Boolean,
      default: false
   }
});
const emit = defineEmits(['confirm', 'hide']);
const slots = useSlots();

const { trapRef } = useFocusTrap({ disableAutofocus: props.disableAutofocus });

const hasHeader = computed(() => !!slots.header);
const hasBody = computed(() => !!slots.body);
const hasDefault = computed(() => !!slots.default);
const hasSidebar = computed(() => !!slots.sidebar);
const modalSizeClass = computed(() => {
   if (props.size === 'small')
      return 'modal-sm';
   if (props.size === '400')
      return 'modal-400';
   if (props.size === 'resize')
      return 'modal-resize';
   else if (props.size === 'large')
      return 'modal-lg';
   else return '';
});

const confirmModal = () => {
   if (props.confirmDisabled) return;
   emit('confirm');
   if (props.closeOnConfirm) hideModal();
};

const hideModal = () => {
   emit('hide');
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (e.key === 'Escape')
      hideModal();
};

window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});
</script>

<style scoped>
.modal-400 .modal-container {
  max-width: 400px;
}

.modal-resize .modal-container {
  max-width: 95vw;
  max-height: 95vh;
  width: auto;
}

.modal.modal-sm .modal-container {
  padding: 0;
}

/* Without a sidebar the wrappers don't exist for the layout */
.modal-contents {
  display: contents;
}

/* Fixed height, so the dialog doesn't change size when another item of the sidebar is selected */
.modal-split {
  display: flex;
  height: 60vh;
  min-height: 0;
}

.modal-sidebar {
  display: flex;
  flex: 0 0 40%;
  flex-direction: column;
  min-width: 0;
  padding: 0.8rem 0.4rem 0.8rem 0.8rem;
  border-right: var(--border-width) solid var(--border-subtle);

  /* The list of the sidebar scrolls, its toolbar stays */
  :slotted(.modal-sidebar-list) {
    flex: 1 1 auto;
    min-height: 0;
    overflow: auto;
  }
}

.modal-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;

  .modal-body {
    flex: 1 1 auto;
  }
}
</style>
