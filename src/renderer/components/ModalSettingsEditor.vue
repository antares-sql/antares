<template>
   <div class="container">
      <form class="form-horizontal columns">
         <div class="column col-12 h6 text-uppercase mb-1">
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
                  <label class="form-switch d-inline-block" @click.prevent="changeAutoComplete(!autoComplete)">
                     <input type="checkbox" :checked="autoComplete">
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
                  <label class="form-switch d-inline-block" @click.prevent="changeLineWrap(!lineWrap)">
                     <input type="checkbox" :checked="lineWrap">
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
                  <label class="form-switch d-inline-block" @click.prevent="changeExecuteSelected(!executeSelected)">
                     <input type="checkbox" :checked="executeSelected">
                     <i class="form-icon" />
                  </label>
               </div>
            </div>
            <div class="form-group column col-12">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.defaultCommitMode') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <BaseSelect
                     :model-value="defaultAutocommit"
                     class="form-select"
                     :options="commitModes"
                     option-track-by="code"
                     option-label="name"
                     @update:model-value="changeDefaultAutocommit"
                  />
               </div>
               <div class="col-4 col-sm-12 px-2 p-vcentered">
                  <small class="d-block text-gray settings-hint">{{ t('application.defaultCommitModeHint') }}</small>
               </div>
            </div>
            <div class="form-group column col-12">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.queryToolbarPosition') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <BaseSelect
                     :model-value="queryToolbarPosition"
                     class="form-select"
                     :options="toolbarPositions"
                     option-track-by="code"
                     option-label="name"
                     @update:model-value="changeQueryToolbarPosition"
                  />
               </div>
               <div class="col-4 col-sm-12 px-2 p-vcentered">
                  <small class="d-block text-gray settings-hint">{{ t('application.queryToolbarPositionHint') }}</small>
               </div>
            </div>
            <div class="form-group column col-12 mb-0">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.autoCloseBrackets') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <label class="form-switch d-inline-block" @click.prevent="changeAutoCloseBrackets(!autoCloseBrackets)">
                     <input type="checkbox" :checked="autoCloseBrackets">
                     <i class="form-icon" />
                  </label>
               </div>
            </div>
            <div class="form-group column col-12">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.indentation') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <BaseSelect
                     :model-value="editorIndentation"
                     class="form-select"
                     :options="indentations"
                     option-track-by="code"
                     option-label="name"
                     @update:model-value="changeEditorIndentation"
                  />
               </div>
            </div>
            <div class="form-group column col-12">
               <div class="col-5 col-sm-12">
                  <label class="form-label">
                     {{ t('application.formatKeywordCase') }}
                  </label>
               </div>
               <div class="col-3 col-sm-12">
                  <BaseSelect
                     :model-value="formatKeywordCase"
                     class="form-select"
                     :options="keywordCases"
                     option-track-by="code"
                     option-label="name"
                     @update:model-value="changeFormatKeywordCase"
                  />
               </div>
            </div>
         </div>
      </form>
   </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import { Indentation } from '@/libs/editor/indentation';
import { KeywordCase } from '@/libs/editor/sql/formatSql';
import { QueryToolbarPosition, useSettingsStore } from '@/stores/settings';

const { t } = useI18n();

const settingsStore = useSettingsStore();

const {
   autoComplete,
   lineWrap,
   executeSelected,
   defaultAutocommit,
   autoCloseBrackets,
   editorIndentation,
   formatKeywordCase,
   queryToolbarPosition
} = storeToRefs(settingsStore);
const {
   changeAutoComplete,
   changeLineWrap,
   changeExecuteSelected,
   changeDefaultAutocommit,
   changeAutoCloseBrackets,
   changeEditorIndentation,
   changeFormatKeywordCase,
   changeQueryToolbarPosition
} = settingsStore;

const toolbarPositions = computed<{ code: QueryToolbarPosition; name: string }[]>(() => [
   { code: 'bottom', name: t('application.belowEditor') },
   { code: 'top', name: t('application.aboveEditor') }
]);

const indentations = computed<{ code: Indentation; name: string }[]>(() => [
   { code: '2', name: t('application.indentSpaces', { count: 2 }) },
   { code: '4', name: t('application.indentSpaces', { count: 4 }) },
   { code: 'tab', name: t('application.indentTab') }
]);

const commitModes = computed<{ code: boolean; name: string }[]>(() => [
   { code: true, name: t('database.autoCommit') },
   { code: false, name: t('database.manualCommit') }
]);

const keywordCases = computed<{ code: KeywordCase; name: string }[]>(() => [
   { code: 'upper', name: t('application.upperCase') },
   { code: 'lower', name: t('application.lowerCase') },
   { code: 'preserve', name: t('application.asWritten') }
]);
</script>
