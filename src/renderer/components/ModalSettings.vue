<template>
   <Teleport to="#window-content">
      <div id="settings" class="modal active">
         <a
            class="modal-overlay c-hand"
            aria-hidden="true"
            @click="closeModal"
         />
         <div ref="trapRef" class="modal-container">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="cog"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('application.settings') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click="closeModal"
               />
            </div>
            <div class="modal-body p-0">
               <div class="panel">
                  <div class="panel-nav">
                     <ul v-tablist="t('application.settings')" class="tab tab-block">
                        <li
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'general'}"
                           @click="selectTab('general')"
                        >
                           <a class="tab-link">{{ t('application.general') }}</a>
                        </li>
                        <li
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'themes'}"
                           @click="selectTab('themes')"
                        >
                           <a class="tab-link">{{ t('application.themes') }}</a>
                        </li>
                        <li
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'shortcuts'}"
                           @click="selectTab('shortcuts')"
                        >
                           <a class="tab-link">{{ t('application.shortcuts') }}</a>
                        </li>
                        <li
                           v-if="showAiSettings"
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'ai'}"
                           @click="selectTab('ai')"
                        >
                           <a class="tab-link">{{ t('ai.agents') }}</a>
                        </li>
                        <li
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'data'}"
                           @click="selectTab('data')"
                        >
                           <a class="tab-link">{{ t('application.data') }}</a>
                        </li>
                        <li
                           v-if="updateStatus !== 'disabled'"
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'update'}"
                           @click="selectTab('update')"
                        >
                           <a class="tab-link" :class="{'badge badge-update': hasUpdates}">{{ t('application.update') }}</a>
                        </li>
                        <li
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'changelog'}"
                           @click="selectTab('changelog')"
                        >
                           <a class="tab-link">{{ t('application.changelog') }}</a>
                        </li>
                        <li
                           class="tab-item c-hand"
                           :class="{'active': selectedTab === 'about'}"
                           @click="selectTab('about')"
                        >
                           <a class="tab-link">{{ t('application.about') }}</a>
                        </li>
                     </ul>
                  </div>
                  <div v-show="selectedTab === 'general'" class="panel-body py-4">
                     <div class="container">
                        <form class="form-horizontal columns">
                           <div class="column col-12 h6 text-uppercase mb-1">
                              {{ t('application.application') }}
                           </div>
                           <div class="column col-12 col-sm-12 mb-2 columns">
                              <div class="form-group column col-12">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       <BaseIcon
                                          icon-name="translate"
                                          class="mr-1"
                                          :size="18"
                                       />
                                       {{ t('application.language') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <BaseSelect
                                       v-model="localLocale"
                                       class="form-select"
                                       :options="locales"
                                       option-track-by="code"
                                       option-label="name"
                                       @change="changeLocale(localLocale)"
                                    >
                                       <template #option="{ option }">
                                          <span class="locale-option">
                                             <img
                                                v-if="localeFlag(option.value)"
                                                class="locale-flag"
                                                :src="localeFlag(option.value)"
                                                alt=""
                                             >
                                             <span v-else class="locale-flag locale-flag--missing" />
                                             {{ option.label }}
                                          </span>
                                       </template>
                                    </BaseSelect>
                                 </div>
                                 <div class="col-4 col-sm-12 px-2 p-vcentered">
                                    <small class="d-block" :style="'line-height: 1.1; font-size: 70%;'">
                                       {{ t('application.missingOrIncompleteTranslation') }}<br>
                                       <a
                                          v-button
                                          role="link"
                                          class="text-bold c-hand"
                                          @click="openOutside('https://github.com/antares-sql/antares/wiki/Translate-Antares')"
                                       >{{ t('application.findOutHowToContribute') }}</a>
                                    </small>
                                 </div>
                              </div>
                              <div class="form-group column col-12">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.dataTabPageSize') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <BaseSelect
                                       v-model="localPageSize"
                                       class="form-select"
                                       :options="pageSizes"
                                       @change="changePageSize(+localPageSize)"
                                    />
                                 </div>
                              </div>
                              <div class="form-group column col-12">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.queryResultsLimit') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <BaseSelect
                                       v-model="localQueryResultsLimit"
                                       class="form-select"
                                       :options="queryResultsLimits"
                                       option-track-by="value"
                                       option-label="label"
                                       @change="changeQueryResultsLimit(+localQueryResultsLimit)"
                                    />
                                 </div>
                              </div>
                              <div class="form-group column col-12 mb-0">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.restorePreviousSession') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <label class="form-switch d-inline-block" @click.prevent="toggleRestoreSession">
                                       <input type="checkbox" :checked="restoreTabs">
                                       <i class="form-icon" />
                                    </label>
                                 </div>
                              </div>
                              <div class="form-group column col-12 mb-0">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.disableBlur') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <label class="form-switch d-inline-block" @click.prevent="toggleDisableBlur">
                                       <input type="checkbox" :checked="disableBlur">
                                       <i class="form-icon" />
                                    </label>
                                 </div>
                              </div>
                              <div class="form-group column col-12">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.notificationsTimeout') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <div class="input-group">
                                       <input
                                          v-model="localTimeout"
                                          class="form-input"
                                          type="number"
                                          min="1"
                                          @focusout="checkNotificationsTimeout"
                                       >
                                       <span class="input-group-addon">{{ t('general.seconds') }}</span>
                                    </div>
                                 </div>
                              </div>
                           </div>
                           <div class="column col-12 h6 mt-4 text-uppercase mb-1">
                              {{ t('application.editor') }}
                           </div>
                           <div class="column col-12 col-sm-12 columns">
                              <div class="form-group column col-12 mb-0">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.autoCompletion') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <label class="form-switch d-inline-block" @click.prevent="toggleAutoComplete">
                                       <input type="checkbox" :checked="selectedAutoComplete">
                                       <i class="form-icon" />
                                    </label>
                                 </div>
                              </div>
                              <div class="form-group column col-12 mb-0">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.wrapLongLines') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <label class="form-switch d-inline-block" @click.prevent="toggleLineWrap">
                                       <input type="checkbox" :checked="selectedLineWrap">
                                       <i class="form-icon" />
                                    </label>
                                 </div>
                              </div>
                              <div class="form-group column col-12 mb-0">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('database.executeSelectedQuery') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <label class="form-switch d-inline-block" @click.prevent="toggleExecuteSelected">
                                       <input type="checkbox" :checked="selectedExecuteSelected">
                                       <i class="form-icon" />
                                    </label>
                                 </div>
                              </div>
                           </div>
                           <div class="column col-12 h6 mt-4 text-uppercase mb-1">
                              {{ t('database.resultsTable') }}
                           </div>
                           <div class="column col-12 col-sm-12 columns">
                              <div class="form-group column col-12">
                                 <div class="col-5 col-sm-12">
                                    <label class="form-label">
                                       {{ t('application.defaultCopyType') }}
                                    </label>
                                 </div>
                                 <div class="col-3 col-sm-12">
                                    <BaseSelect
                                       v-model="defaultCopyType"
                                       class="form-select"
                                       :options="copyTypes"
                                       option-track-by="code"
                                       option-label="name"
                                       @change="changeDefaultCopyType(defaultCopyType)"
                                    />
                                 </div>
                              </div>
                           </div>
                        </form>
                     </div>
                  </div>

                  <div v-show="selectedTab === 'themes'" class="panel-body py-4">
                     <ModalSettingsThemes />
                  </div>

                  <div v-show="selectedTab === 'shortcuts'" class="panel-body py-4">
                     <ModalSettingsShortcuts />
                  </div>
                  <div
                     v-if="showAiSettings"
                     v-show="selectedTab === 'ai'"
                     class="panel-body py-4"
                  >
                     <ModalSettingsAi />
                  </div>
                  <div v-show="selectedTab === 'data'" class="panel-body py-4">
                     <ModalSettingsData />
                  </div>
                  <div v-show="selectedTab === 'update'" class="panel-body py-4">
                     <ModalSettingsUpdate />
                  </div>
                  <div
                     v-show="selectedTab === 'changelog'"
                     class="panel-body py-4"
                     tabindex="0"
                     role="region"
                     :aria-label="t('application.changelog')"
                  >
                     <ModalSettingsChangelog />
                  </div>

                  <div v-show="selectedTab === 'about'" class="panel-body py-4">
                     <div class="text-center">
                        <img :src="appLogo" width="128">
                        <h4>{{ appName }}</h4>
                        <p class="mb-2">
                           {{ t('general.version') }} {{ appVersion }}<br>
                           <a
                              v-button
                              role="link"
                              class="c-hand"
                              :style="'align-items: center; display: inline-flex;'"
                              @click="openOutside('https://github.com/antares-sql/antares')"
                           ><BaseIcon
                              icon-name="brand:github"
                              class="d-inline mr-1"
                              :size="16"
                           /> GitHub</a> • <a
                              v-button
                              role="link"
                              class="c-hand"
                              :style="'align-items: center; display: inline-flex;'"
                              @click="openOutside('https://fosstodon.org/@AntaresSQL')"
                           ><BaseIcon
                              icon-name="brand:mastodon"
                              class="d-inline mr-1"
                              :size="16"
                           /> Mastodon</a> • <a
                              v-button
                              role="link"
                              class="c-hand"
                              :style="'align-items: center; display: inline-flex;'"
                              @click="openOutside('https://antares-sql.app/')"
                           ><BaseIcon
                              icon-name="globe"
                              class="d-inline mr-1"
                              :size="16"
                           /> Website</a><br>
                           <small>{{ t('general.author') }} <a
                              v-button
                              role="link"
                              class="c-hand"
                              @click="openOutside('https://fabiodistasio.it')"
                           >{{ appAuthor }}</a></small><br>
                        </p>
                        <div class="mb-2">
                           <small class="d-block text-uppercase">{{ t('general.contributors') }}:</small>
                           <div class="d-block py-1">
                              <small v-for="(contributor, i) in otherContributors" :key="i">{{ i !== 0 ? ', ' : '' }}{{ contributor }}</small>
                           </div>
                           <small>{{ t('application.madeWithJS') }}</small>
                        </div>
                     </div>
                  </div>
               </div>
            </div>
         </div>
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { shell } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalSettingsAi from '@/components/ModalSettingsAi.vue';
import ModalSettingsChangelog from '@/components/ModalSettingsChangelog.vue';
import ModalSettingsData from '@/components/ModalSettingsData.vue';
import ModalSettingsShortcuts from '@/components/ModalSettingsShortcuts.vue';
import ModalSettingsThemes from '@/components/ModalSettingsThemes.vue';
import ModalSettingsUpdate from '@/components/ModalSettingsUpdate.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { AvailableLocale } from '@/i18n';
import { localeFlag } from '@/i18n/locale-flags';
import { localesNames } from '@/i18n/supported-locales';
import { isAiSettingsVisible } from '@/libs/ai/agentSettings';
import { useApplicationStore } from '@/stores/application';
import { useSettingsStore } from '@/stores/settings';

const { t } = useI18n();

const applicationStore = useApplicationStore();
const settingsStore = useSettingsStore();

const { trapRef } = useFocusTrap({ disableAutofocus: true });

const {
   selectedSettingTab,
   updateStatus
} = storeToRefs(applicationStore);
const {
   locale: selectedLocale,
   dataTabLimit: pageSize,
   queryResultsLimit,
   autoComplete: selectedAutoComplete,
   lineWrap: selectedLineWrap,
   executeSelected: selectedExecuteSelected,
   defaultCopyType: selectedCopyType,
   notificationsTimeout,
   restoreTabs,
   disableBlur
} = storeToRefs(settingsStore);

const {
   changeLocale,
   changePageSize,
   changeQueryResultsLimit,
   changeRestoreTabs,
   changeDisableBlur,
   changeAutoComplete,
   changeLineWrap,
   changeExecuteSelected,
   updateNotificationsTimeout,
   changeDefaultCopyType
} = settingsStore;
const {
   hideSettingModal: closeModal,
   appName,
   appVersion
} = applicationStore;

const appAuthor = 'Fabio Di Stasio';
const pageSizes = [30, 40, 100, 250, 500, 1000];
const queryResultsLimits = computed(() => [1000, 10000, 100000, 1000000, 0].map(value => ({
   value,
   label: value ? value.toLocaleString(selectedLocale.value) : t('application.noLimit')
})));
const contributors = process.env.APP_CONTRIBUTORS;
const appLogo = require('../images/logo.svg');

const localLocale: Ref<AvailableLocale> = ref(null);
const defaultCopyType: Ref<string> = ref(null);
const localPageSize: Ref<number> = ref(null);
const localQueryResultsLimit: Ref<number> = ref(null);
const localTimeout: Ref<number> = ref(null);
const selectedTab: Ref<string> = ref('general');
const showAiSettings = isAiSettingsVisible(appVersion, process.env.NODE_ENV === 'development');

const locales = computed(() => {
   const locales = [];
   for (const locale of Object.keys(localesNames))
      locales.push({ code: locale, name: localesNames[locale] });

   return locales.sort((a, b) => (a.name.localeCompare(b.name)));
});

const copyTypes = computed(() => [
   { code: 'cell', name: t('database.cell') },
   { code: 'html', name: t('database.table') },
   { code: 'json', name: 'JSON' },
   { code: 'csv', name: 'CSV' },
   { code: 'sql', name: 'SQL insert' }
]);

const hasUpdates = computed(() => ['available', 'downloading', 'downloaded', 'link'].includes(updateStatus.value));

const otherContributors = computed(() => {
   return contributors
      .split(',')
      .filter(c => !c.includes(appAuthor))
      .sort((a, b) => a.toLowerCase().trim().localeCompare(b.toLowerCase()));
});

const selectTab = (tab: string) => {
   selectedTab.value = tab;
};

const openOutside = (link: string) => {
   shell.openExternal(link);
};

const checkNotificationsTimeout = () => {
   if (!localTimeout.value)
      localTimeout.value = 10;

   updateNotificationsTimeout(+localTimeout.value);
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   // A dialog opened from the settings (agent editor, theme gallery...) closes first
   if (e.key === 'Escape' && document.querySelectorAll('.modal.active').length <= 1)
      closeModal();
};

const toggleRestoreSession = () => {
   changeRestoreTabs(!restoreTabs.value);
};

const toggleDisableBlur = () => {
   changeDisableBlur(!disableBlur.value);
};

const toggleAutoComplete = () => {
   changeAutoComplete(!selectedAutoComplete.value);
};

const toggleLineWrap = () => {
   changeLineWrap(!selectedLineWrap.value);
};

const toggleExecuteSelected = () => {
   changeExecuteSelected(!selectedExecuteSelected.value);
};

localLocale.value = selectedLocale.value;
defaultCopyType.value = selectedCopyType.value;
localPageSize.value = pageSize.value as number;
localQueryResultsLimit.value = queryResultsLimit.value as number;
localTimeout.value = notificationsTimeout.value as number;
selectedTab.value = selectedSettingTab.value;
window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});
</script>

<style lang="scss">
.locale-option {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;

  .locale-flag {
    width: 20px;
    height: 15px;
    border-radius: 2px;
    flex-shrink: 0;

    // language without a flag yet: keep the labels aligned
    &--missing {
      display: inline-block;
      border: 1px dashed currentColor;
      opacity: 0.3;
    }
  }
}

#settings {
  .modal-container {
    position: absolute;
    top: 17.5vh;

    .modal-body {
      overflow: hidden;

      .tab-item {
         max-width: 20%;

         .tab-link {
           overflow: hidden;
           white-space: nowrap;
           text-overflow: ellipsis;
         }
      }

      .panel-body {
        min-height: calc(25vh - 70px);
        max-height: 65vh;
        overflow: auto;
      }

      .badge::after {
        background: var(--success);
      }

      .badge-update::after {
        bottom: initial;
        background: var(--primary-color);
      }

      .form-label {
        display: flex;
        align-items: center;
      }
    }
  }
}
</style>
