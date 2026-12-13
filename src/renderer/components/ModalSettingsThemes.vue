<template>
   <div class="container">
      <div v-radiogroup="t('application.applicationTheme')" class="columns">
         <div class="column col-12 p-vcentered mb-2 themes-toolbar">
            <div class="h6 text-uppercase mr-2">
               {{ t('application.applicationTheme') }}
            </div>
            <div class="p-vcentered">
               <button class="btn btn-dark btn-sm p-vcentered mr-2" @click="importTheme">
                  <BaseIcon
                     icon-name="file+down"
                     class="mr-1"
                     :size="18"
                  />
                  <span>{{ t('application.importTheme') }}</span>
               </button>
               <button class="btn btn-link btn-sm p-vcentered" @click="isGallery = true">
                  <BaseIcon
                     icon-name="palette"
                     class="mr-1"
                     :size="18"
                  />
                  <span>{{ t('application.themeGallery') }}</span>
               </button>
            </div>
         </div>
         <div class="column col-12 text-gray mb-2">
            {{ t('application.themesHint') }}
         </div>

         <div
            v-for="theme in allThemes"
            :key="theme.id"
            class="column col-4 mb-3"
         >
            <div
               class="theme-card c-hand"
               :class="{ selected: theme.id === activeTheme.id }"
               role="radio"
               :aria-checked="theme.id === activeTheme.id"
               :aria-label="isBuiltin(theme.id) ? t(`application.${theme.id}`) : theme.name"
               :title="theme.description || theme.name"
               @click="changeApplicationTheme(theme.id)"
            >
               <ThemePreview :theme="theme" />
               <div class="theme-card-footer">
                  <BaseIcon
                     :icon-name="theme.appearance === 'dark' ? 'moon' : 'sun'"
                     class="mr-1"
                     :size="16"
                  />
                  <div class="theme-card-name cut-text">
                     {{ isBuiltin(theme.id) ? t(`application.${theme.id}`) : theme.name }}
                     <small v-if="theme.author" class="text-gray">{{ theme.author }}</small>
                  </div>
                  <div class="theme-card-actions" @click.stop>
                     <button
                        class="btn btn-link btn-sm p-vcentered card-action"
                        :title="t('application.exportTheme')"
                        @click="exportTheme(theme.id)"
                     >
                        <BaseIcon icon-name="export" :size="16" />
                     </button>
                     <button
                        v-if="!isBuiltin(theme.id)"
                        class="btn btn-link btn-sm p-vcentered card-action"
                        :title="t('application.removeTheme')"
                        @click="themeToRemove = theme"
                     >
                        <BaseIcon icon-name="trash" :size="16" />
                     </button>
                  </div>
               </div>
            </div>
         </div>
      </div>

      <form class="form-horizontal columns mt-2" @submit.prevent>
         <div class="column col-12 h6 text-uppercase mb-1">
            {{ t('application.font') }}
         </div>
         <div class="column col-12 columns">
            <div class="form-group column col-12" :class="{'mb-0': uiFont !== 'custom'}">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.interfaceFont') }}
                  </label>
               </div>
               <div class="col-4 col-sm-12">
                  <BaseSelect
                     :model-value="uiFont"
                     class="form-select"
                     :options="uiFontModes"
                     option-track-by="code"
                     option-label="name"
                     @update:model-value="selectUiFont"
                  />
               </div>
            </div>
            <div v-if="uiFont === 'custom'" class="form-group column col-12 mb-0">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.fontFamily') }}
                  </label>
               </div>
               <div class="col-4 col-sm-12">
                  <!-- Fonts installed on the system, each shown in itself; a text field when they can't be listed -->
                  <BaseSelect
                     v-if="localFontsState !== 'unavailable'"
                     :model-value="uiFontCustom"
                     class="form-select"
                     :options="localFontOptions"
                     :loading="localFontsState === 'loading'"
                     :placeholder="t('application.chooseInstalledFont')"
                     searchable
                     @open="loadLocalFonts"
                     @update:model-value="changeUiFontCustom"
                  >
                     <template #option="{ option }">
                        <span :style="{ fontFamily: quoteFontFamily(option.label) }">{{ option.label }}</span>
                     </template>
                  </BaseSelect>
                  <input
                     v-else
                     class="form-input"
                     type="text"
                     :value="uiFontCustom"
                     :placeholder="t('application.installedFontName')"
                     spellcheck="false"
                     @change="changeUiFontCustom(($event.target as HTMLInputElement).value)"
                  >
               </div>
            </div>
         </div>
      </form>

      <div class="columns mt-4">
         <div class="column col-12 h6 text-uppercase mb-2">
            {{ t('application.textSize') }}
         </div>
         <div class="column col-12 size-controls mb-2">
            <button
               class="btn btn-link btn-sm size-link"
               :class="{'linked': fontSizesLinked}"
               :title="t('application.linkTextSizes')"
               :aria-label="t('application.linkTextSizes')"
               :aria-pressed="fontSizesLinked"
               @click="changeFontSizesLinked(!fontSizesLinked)"
            >
               <BaseIcon :icon-name="fontSizesLinked ? 'link' : 'link+off'" :size="18" />
            </button>
            <div class="size-rows">
               <div class="size-row p-vcentered">
                  <span class="size-label">{{ t('application.interfaceFontSize') }}</span>
                  <div
                     class="btn-group size-group"
                     role="group"
                     :aria-label="t('application.interfaceFontSize')"
                  >
                     <button
                        v-for="(scale, size) in fontSizeScales"
                        :key="size"
                        class="btn btn-dark btn-sm"
                        :class="{'active': uiFontSize === size}"
                        :aria-pressed="uiFontSize === size"
                        @click="changeUiFontSize(size)"
                     >
                        {{ Math.round(scale * 100) }}%
                     </button>
                  </div>
               </div>
               <div class="size-row p-vcentered">
                  <span class="size-label">{{ t('application.codeEditor') }}</span>
                  <div
                     class="btn-group size-group"
                     role="group"
                     :aria-label="t('application.codeEditor')"
                  >
                     <button
                        v-for="(scale, size) in fontSizeScales"
                        :key="size"
                        class="btn btn-dark btn-sm"
                        :class="{'active': editorFontSize === size}"
                        :aria-pressed="editorFontSize === size"
                        @click="changeEditorFontSize(size)"
                     >
                        {{ Math.round(scale * 100) }}%
                     </button>
                  </div>
               </div>
            </div>
         </div>
         <div class="column col-12">
            <BaseTextEditor
               :model-value="exampleQuery"
               :mode="workspace?.customizations?.sqlDialect ?? 'sql'"
               :read-only="true"
               :height="220"
            />
         </div>
      </div>

      <!-- After the editor preview, which shows the theme and the text size chosen above -->
      <form class="form-horizontal columns mt-4">
         <div class="column col-12 h6 text-uppercase mb-1">
            {{ t('application.visualEffects') }}
         </div>
         <div class="column col-12 columns">
            <div class="form-group column col-12">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.reduceMotion') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <BaseSelect
                     :model-value="reduceMotion"
                     class="form-select"
                     :options="reduceMotionModes"
                     option-track-by="code"
                     option-label="name"
                     @update:model-value="changeReduceMotion"
                  />
               </div>
            </div>
            <div class="form-group column col-12 mb-0">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.disableBlur') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <label class="form-switch d-inline-block" @click.prevent="changeDisableBlur(!disableBlur)">
                     <input type="checkbox" :checked="disableBlur">
                     <i class="form-icon" />
                  </label>
               </div>
            </div>
         </div>
      </form>

      <ModalThemeGallery v-if="isGallery" @close="isGallery = false" />

      <ConfirmModal
         v-if="themeToRemove"
         @confirm="removeTheme(themeToRemove.id)"
         @hide="themeToRemove = null"
      >
         <template #header>
            <div class="p-vcentered">
               <BaseIcon
                  icon-name="trash"
                  class="mr-1"
                  :size="24"
               />
               <span>{{ t('application.removeTheme') }}</span>
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('general.deleteConfirm') }} <b>{{ themeToRemove.name }}</b>?
            </div>
         </template>
      </ConfirmModal>
   </div>
</template>

<script setup lang="ts">
import { AntaresTheme } from 'common/themes/theme';
import { storeToRefs } from 'pinia';
import { computed, onMounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import BaseTextEditor from '@/components/BaseTextEditor.vue';
import ModalThemeGallery from '@/components/ModalThemeGallery.vue';
import ThemePreview from '@/components/ThemePreview.vue';
import { fontSizeScales } from '@/libs/fontSizes';
import { ReduceMotion } from '@/libs/reducedMotion';
import { listLocalFontFamilies, quoteFontFamily, UiFont } from '@/libs/uiFont';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';
import { useThemesStore } from '@/stores/themes';
import { useWorkspacesStore } from '@/stores/workspaces';

const { t } = useI18n();

const exampleQuery = `-- This is an example
SELECT
    employee.id,
    employee.first_name,
    SUM(DATEDIFF("SECOND", call.start, call.end)) AS call_duration
FROM call
INNER JOIN employee ON call.employee_id = employee.id
WHERE call.start > '2024-01-01' AND call.rating >= 4
GROUP BY employee.id, employee.first_name
ORDER BY employee.id ASC;
`;

const settingsStore = useSettingsStore();
const themesStore = useThemesStore();
const workspacesStore = useWorkspacesStore();
const { addNotification } = useNotificationsStore();

const { editorFontSize, uiFontSize, fontSizesLinked, reduceMotion, disableBlur, uiFont, uiFontCustom } = storeToRefs(settingsStore);
const { allThemes, activeTheme } = storeToRefs(themesStore);
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);
const {
   changeApplicationTheme,
   changeEditorFontSize,
   changeUiFontSize,
   changeFontSizesLinked,
   changeReduceMotion,
   changeDisableBlur,
   changeUiFont,
   changeUiFontCustom
} = settingsStore;
const { isBuiltin, removeTheme } = themesStore;

const themeToRemove: Ref<AntaresTheme> = ref(null);
const isGallery = ref(false);

const workspace = computed(() => workspacesStore.getWorkspace(selectedWorkspace.value));

const reduceMotionModes = computed<{ code: ReduceMotion; name: string }[]>(() => [
   { code: 'system', name: t('application.likeTheSystem') },
   { code: 'always', name: t('application.always') },
   { code: 'never', name: t('application.never') }
]);

const uiFontModes = computed<{ code: UiFont; name: string }[]>(() => [
   { code: 'default', name: t('application.defaultFont', { font: 'Source Sans 3' }) },
   { code: 'system', name: t('application.systemFont') },
   { code: 'custom', name: t('application.customFont') }
]);

/** Installed font families, listed once per modal: 'unavailable' when the system refuses the list */
const localFonts = ref<string[]>([]);
const localFontsState = ref<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');

const localFontOptions = computed(() => {
   const families = localFonts.value.includes(uiFontCustom.value) || !uiFontCustom.value
      ? localFonts.value
      : [uiFontCustom.value, ...localFonts.value];
   return families.map(family => ({ value: family, label: family }));
});

const loadLocalFonts = async () => {
   if (localFontsState.value !== 'idle') return;
   localFontsState.value = 'loading';
   const families = await listLocalFontFamilies();
   if (families?.length) {
      localFonts.value = families;
      localFontsState.value = 'ready';
   }
   else localFontsState.value = 'unavailable';
};

const selectUiFont = (mode: UiFont) => {
   changeUiFont(mode);
   if (mode === 'custom') loadLocalFonts();
};

onMounted(() => {
   if (uiFont.value === 'custom') loadLocalFonts();
});

const importTheme = async () => {
   const result = await themesStore.importThemeFromFile();
   if (result.status === 'success') {
      addNotification({
         status: 'success',
         message: result.warnings.length
            ? t('application.themeImportedWithWarnings', { name: result.theme.name, count: result.warnings.length })
            : t('application.themeImported', { name: result.theme.name })
      });
      // The ignored values are listed in the console, for theme authors
      for (const warning of result.warnings) console.warn(`[theme ${result.theme.id}] ${warning}`);
   }
   else if (result.status === 'error')
      addNotification({ status: 'error', message: t('application.themeImportError', { error: result.errors.join('; ') }) });
};

const exportTheme = async (id: string) => {
   if (await themesStore.exportTheme(id))
      addNotification({ status: 'success', message: t('application.themeExported') });
};
</script>

<style lang="scss" scoped>
.themes-toolbar {
  justify-content: space-between;
}

.size-controls {
  display: flex;
  align-items: stretch;
  gap: 0.4rem;
}

// The chain sits between the two rows, with a bracket joining them while linked
.size-link {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.4rem;
  height: auto;
  padding: 0;
  color: var(--text-muted);

  &::before,
  &::after {
    content: '';
    position: absolute;
    left: 50%;
    width: 0.4rem;
    border-left: var(--border-width) solid var(--border);
  }

  &::before {
    top: 0.6rem;
    bottom: calc(50% + 0.6rem);
    border-top: var(--border-width) solid var(--border);
  }

  &::after {
    top: calc(50% + 0.6rem);
    bottom: 0.6rem;
    border-bottom: var(--border-width) solid var(--border);
  }

  &.linked {
    color: var(--primary-color);

    &::before,
    &::after {
      border-color: var(--primary-color);
    }
  }

  &:not(.linked)::before,
  &:not(.linked)::after {
    display: none;
  }
}

.size-rows {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.size-row {
  justify-content: space-between;
  gap: 0.8rem;

  .size-label {
    font-size: 0.7rem;
    white-space: nowrap;
  }

  .size-group .btn {
    min-width: 2.6rem;
  }
}

.theme-card {
  border-radius: var(--radius);
  padding: 4px;
  transition: box-shadow 0.2s;

  &:hover {
    box-shadow: 0 0 0 var(--border-width-lg) var(--border);
  }

  &.selected {
    box-shadow: 0 0 0 var(--border-width-lg) var(--primary-color);
  }

  .theme-card-footer {
    display: flex;
    align-items: center;
    margin-top: 4px;
    min-height: 22px;
  }

  .theme-card-name {
    flex: 1;
    font-size: 0.7rem;
    line-height: 1.1;

    small {
      display: block;
      font-size: 0.6rem;
    }
  }

  .theme-card-actions {
    display: flex;
    opacity: 0;
    transition: opacity 0.2s;

    .card-action {
      height: auto;
      padding: 2px;
      color: var(--text);
      border: none;

      &:hover {
        background: var(--bg-hover-strong);
      }
    }
  }

  &:hover .theme-card-actions {
    opacity: 1;
  }

  // Keyboard users reach the actions with Tab from the card
  :root:not([data-input-modality="pointer"]) &:focus-within .theme-card-actions {
    opacity: 1;
  }
}
</style>
