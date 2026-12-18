<template>
   <div class="column col-12 empty">
      <div class="empty-icon">
         <img
            :src="logos[appearance]"
            width="200"
            draggable="false"
         >
      </div>
      <p class="h6 empty-subtitle">
         {{ t('application.noOpenTabs') }}
      </p>
      <div class="empty-action">
         <button class="btn btn-primary d-flex" @click="emit('new-tab')">
            <BaseIcon
               icon-name="tab+plus"
               :size="24"
               class="mr-2"
            />
            {{ t('application.openNewTab') }}
         </button>
         <template v-if="customizations?.dataFiles">
            <button class="btn btn-gray d-flex mt-2" @click="emit('open-data-file')">
               <BaseIcon
                  icon-name="file-text+arrow"
                  :size="24"
                  class="mr-2"
               />
               {{ t('database.openDataFile') }}
            </button>
            <p class="empty-drop-hint">
               {{ t('database.dropDataFileHint') }}
            </p>
         </template>
      </div>
   </div>
</template>
<script setup lang="ts">
import { Customizations } from 'common/interfaces/customizations';
import { storeToRefs } from 'pinia';
import { computed, PropType } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import { useThemesStore } from '@/stores/themes';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

/** Of the connection of this workspace, which stays mounted while another one is selected */
defineProps({ customizations: Object as PropType<Customizations> });

const emit = defineEmits(['new-tab', 'open-data-file']);

const logos = {
   light: require('../images/logo-light.svg') as string,
   dark: require('../images/logo-dark.svg') as string
};

const workspacesStore = useWorkspacesStore();

const { appearance } = storeToRefs(useThemesStore());
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const { getWorkspace, changeBreadcrumbs } = workspacesStore;

const workspace = computed(() => {
   return getWorkspace(selectedWorkspace.value);
});

changeBreadcrumbs({ schema: workspace.value.breadcrumbs.schema });
</script>

<style lang="scss" scoped>
  .empty {
    height: 100%;
    border-radius: 0;
    background: transparent;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    margin-left: auto;
    margin-right: auto;

    .empty-action {
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .empty-drop-hint {
      margin: 0.4rem 0 0;
      opacity: 0.8;
    }
  }
</style>
