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
               <div class="settings-layout">
                  <ul
                     v-tablist="t('application.settings')"
                     aria-orientation="vertical"
                     class="settings-nav"
                  >
                     <li
                        v-for="tab in visibleTabs"
                        :key="tab.tab"
                        class="tab-item side-item c-hand p-vcentered"
                        :class="{'active': selectedTab === tab.tab}"
                        :title="t(tab.i18n)"
                        @click="selectTab(tab.tab)"
                     >
                        <BaseIcon
                           :icon-name="tab.icon"
                           class="mr-2"
                           :size="18"
                        />
                        <span class="tab-link cut-text">{{ t(tab.i18n) }}</span>
                        <span
                           v-if="tab.tab === 'update' && hasUpdates"
                           class="settings-nav-dot ml-1"
                           aria-hidden="true"
                        />
                     </li>
                  </ul>
                  <div class="panel settings-content">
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
                                                <span class="locale-coverage">{{ localesCoverage[option.value] }}%</span>
                                             </span>
                                          </template>
                                       </BaseSelect>
                                    </div>
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block" :style="'line-height: 1.1; font-size: 70%;'">
                                          {{ t(partiallyAutomaticLocales.includes(localLocale) ? 'application.partiallyAutomaticTranslation' : 'application.missingOrIncompleteTranslation') }}<br>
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
                                          {{ t('database.queryHistory') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <BaseSelect
                                          :model-value="queryHistorySize"
                                          class="form-select"
                                          :options="queryHistorySizes"
                                          option-track-by="value"
                                          option-label="label"
                                          @update:model-value="changeQueryHistorySize"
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
                                 <div class="form-group column col-12 mb-0">
                                    <div class="col-5 col-sm-12">
                                       <label class="form-label">
                                          {{ t('application.keepErrorNotifications') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <label class="form-switch d-inline-block" @click.prevent="changeKeepErrorNotifications(!keepErrorNotifications)">
                                          <input type="checkbox" :checked="keepErrorNotifications">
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
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.dataTabPageSizeHint') }}</small>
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
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.queryResultsLimitHint') }}</small>
                                    </div>
                                 </div>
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
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.defaultCopyTypeHint') }}</small>
                                    </div>
                                 </div>
                                 <div class="form-group column col-12">
                                    <div class="col-5 col-sm-12">
                                       <label class="form-label">
                                          {{ t('application.confirmRowEdits') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <label class="form-switch d-inline-block" @click.prevent="changeConfirmRowEdits(!confirmRowEdits)">
                                          <input type="checkbox" :checked="confirmRowEdits">
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.confirmRowEditsHint') }}</small>
                                    </div>
                                 </div>
                                 <div class="form-group column col-12">
                                    <div class="col-5 col-sm-12">
                                       <label class="form-label">
                                          {{ t('application.showRowNumbers') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <label class="form-switch d-inline-block" @click.prevent="changeShowRowNumbers(!showRowNumbers)">
                                          <input type="checkbox" :checked="showRowNumbers">
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.showRowNumbersHint') }}</small>
                                    </div>
                                 </div>
                                 <div class="form-group column col-12">
                                    <div class="col-5 col-sm-12">
                                       <label class="form-label">
                                          {{ t('application.showColumnTypes') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <label class="form-switch d-inline-block" @click.prevent="changeShowColumnTypes(!showColumnTypes)">
                                          <input type="checkbox" :checked="showColumnTypes">
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.showColumnTypesHint') }}</small>
                                    </div>
                                 </div>
                                 <div class="form-group column col-12">
                                    <div class="col-5 col-sm-12">
                                       <label class="form-label">
                                          {{ t('application.dataTypeColors') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <label class="form-switch d-inline-block" @click.prevent="changeDataTypeColors(!dataTypeColors)">
                                          <input type="checkbox" :checked="dataTypeColors">
                                          <i class="form-icon" />
                                       </label>
                                    </div>
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.dataTypeColorsHint') }}</small>
                                    </div>
                                 </div>
                                 <div class="form-group column col-12 mb-0">
                                    <div class="col-5 col-sm-12">
                                       <label class="form-label">
                                          {{ t('application.numberAlignment') }}
                                       </label>
                                    </div>
                                    <div class="col-3 col-sm-12">
                                       <BaseSelect
                                          :model-value="numberAlignment"
                                          class="form-select"
                                          :options="numberAlignments"
                                          option-track-by="code"
                                          option-label="name"
                                          @update:model-value="changeNumberAlignment"
                                       />
                                    </div>
                                    <div class="col-4 col-sm-12 px-2 p-vcentered">
                                       <small class="d-block text-gray settings-hint">{{ t('application.numberAlignmentHint') }}</small>
                                    </div>
                                 </div>
                              </div>
                           </form>
                        </div>
                     </div>

                     <div v-show="selectedTab === 'editor'" class="panel-body py-4">
                        <ModalSettingsEditor />
                     </div>

                     <div v-show="selectedTab === 'appearance'" class="panel-body py-4">
                        <ModalSettingsThemes />
                     </div>

                     <div v-show="selectedTab === 'shortcuts'" class="panel-body py-4">
                        <ModalSettingsShortcuts />
                     </div>
                     <div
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
                           <button
                              class="about-logo"
                              :class="{'about-logo--shake': logoShaking}"
                              :aria-label="appName"
                              @click="onLogoClick"
                              @animationend="logoShaking = false"
                           >
                              <img
                                 :src="appLogo"
                                 width="128"
                                 alt=""
                              >
                           </button>
                           <ModalSettingsAboutExtra v-if="showExtra" @close="showExtra = false" />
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
      </div>
   </Teleport>
</template>

<script setup lang="ts">
import { shell } from 'electron';
import { storeToRefs } from 'pinia';
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import ModalSettingsAi from '@/components/ModalSettingsAi.vue';
import ModalSettingsChangelog from '@/components/ModalSettingsChangelog.vue';
import ModalSettingsData from '@/components/ModalSettingsData.vue';
import ModalSettingsEditor from '@/components/ModalSettingsEditor.vue';
import ModalSettingsShortcuts from '@/components/ModalSettingsShortcuts.vue';
import ModalSettingsThemes from '@/components/ModalSettingsThemes.vue';
import ModalSettingsUpdate from '@/components/ModalSettingsUpdate.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { AvailableLocale, i18n } from '@/i18n';
import { translationCoverage } from '@/i18n/coverage';
import { localeFlag } from '@/i18n/locale-flags';
import { localesNames, partiallyAutomaticLocales } from '@/i18n/supported-locales';
import { SETTINGS_TABS } from '@/libs/settingsTabs';
import { useApplicationStore } from '@/stores/application';
import { NumberAlignment, useSettingsStore } from '@/stores/settings';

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
   queryHistorySize,
   defaultCopyType: selectedCopyType,
   notificationsTimeout,
   keepErrorNotifications,
   dataTypeColors,
   confirmRowEdits,
   showRowNumbers,
   showColumnTypes,
   numberAlignment,
   restoreTabs
} = storeToRefs(settingsStore);

const {
   changeLocale,
   changePageSize,
   changeQueryResultsLimit,
   changeQueryHistorySize,
   changeRestoreTabs,
   updateNotificationsTimeout,
   changeKeepErrorNotifications,
   changeDefaultCopyType,
   changeDataTypeColors,
   changeConfirmRowEdits,
   changeShowRowNumbers,
   changeShowColumnTypes,
   changeNumberAlignment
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
const queryHistorySizes = computed(() => [0, 100, 1000, 5000].map(value => ({
   value,
   label: value ? t('application.queriesCount', { count: value.toLocaleString(selectedLocale.value) }) : t('general.disabled')
})));
const contributors = process.env.APP_CONTRIBUTORS;
const appLogo = require('../images/logo.svg');

const ModalSettingsAboutExtra = defineAsyncComponent(() => import('@/components/ModalSettingsAboutExtra.vue'));
const showExtra = ref(false);
const logoShaking = ref(false);
let logoClicks = 0;
let lastLogoClick = 0;

const onLogoClick = async () => {
   if (showExtra.value) return;
   logoShaking.value = false;
   await nextTick();
   logoShaking.value = true;

   const now = Date.now();
   logoClicks = now - lastLogoClick <= 1000 ? logoClicks + 1 : 1;
   lastLogoClick = now;
   if (logoClicks >= 7) {
      logoClicks = 0;
      showExtra.value = true;
   }
};

const localLocale: Ref<AvailableLocale> = ref(null);
const defaultCopyType: Ref<string> = ref(null);
const localPageSize: Ref<number> = ref(null);
const localQueryResultsLimit: Ref<number> = ref(null);
const localTimeout: Ref<number> = ref(null);
const selectedTab: Ref<string> = ref('general');

const locales = computed(() => {
   const locales = [];
   for (const locale of Object.keys(localesNames))
      locales.push({ code: locale, name: localesNames[locale] });

   return locales.sort((a, b) => (a.name.localeCompare(b.name)));
});

/** Percentage of the interface translated in each language, rounded down: 100% only when nothing is missing */
const localesCoverage = Object.fromEntries(Object.keys(localesNames).map(locale => [
   locale,
   Math.floor(translationCoverage(i18n.global.messages.value['en-US'] as Record<string, object>, i18n.global.messages.value[locale as AvailableLocale] as Record<string, object>).percentage)
]));

const copyTypes = computed(() => [
   { code: 'cell', name: t('database.cell') },
   { code: 'html', name: t('database.table') },
   { code: 'json', name: 'JSON' },
   { code: 'csv', name: 'CSV' },
   { code: 'sql', name: 'SQL insert' }
]);

const numberAlignments = computed<{ code: NumberAlignment; name: string }[]>(() => [
   { code: 'left', name: t('application.alignLeft') },
   { code: 'right', name: t('application.alignRight') }
]);

const hasUpdates = computed(() => ['available', 'downloading', 'downloaded', 'link'].includes(updateStatus.value));

const visibleTabs = computed(() => SETTINGS_TABS.filter(({ tab }) => tab !== 'update' || updateStatus.value !== 'disabled'));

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
  display: flex;
  align-items: center;
  gap: 0.4rem;

  .locale-coverage {
    margin-left: auto;
    padding-left: 0.4rem;
    font-size: 85%;
    opacity: 0.7;
  }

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
    top: 12.5vh;
    max-width: 880px;
    // Fixed height, so the dialog does not jump between sections
    height: 75vh;

    .modal-body {
      display: flex;
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;

      .badge::after {
        background: var(--success);
      }

      .form-label {
        display: flex;
        align-items: center;
      }
    }
  }

  .about-logo {
    display: inline-block;
    padding: 0;
    border: 0;
    background: none;
    cursor: default;

    img {
      display: block;
    }

    &--shake {
      animation: about-logo-shake 0.3s ease-in-out;
    }
  }

  // Sections on the left, the selected one on the right
  .settings-layout {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
  }

  .settings-nav {
    flex: 0 0 11rem;
    margin: 0;
    padding: 0.4rem;
    list-style: none;
    overflow-y: auto;
    border-right: var(--border-width) solid var(--border-subtle);

    .tab-item {
      margin: 0 0 0.1rem;
      padding: 0.3rem 0.4rem;
      color: var(--text);

      .tab-link {
        min-width: 0;
      }
    }
  }

  // Short explanation on the right of a setting
  // Same size as the invite to contribute translations, so a hint does not make its row taller
  .settings-hint {
    line-height: 1.1;
    font-size: 70%;
  }

  .settings-nav-dot {
    flex: 0 0 auto;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--primary-color);
  }

  .settings-content {
    flex: 1 1 auto;
    min-width: 0;

    .panel-body {
      height: 100%;
      overflow: auto;
    }
  }
}

@keyframes about-logo-shake {
  20% { transform: translateX(-4px) rotate(-3deg); }
  40% { transform: translateX(4px) rotate(3deg); }
  60% { transform: translateX(-3px) rotate(-2deg); }
  80% { transform: translateX(2px) rotate(1deg); }
}

:root[data-reduced-motion] #settings .about-logo--shake {
  animation: none;
}
</style>
