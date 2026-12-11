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
         </div>
      </form>
   </div>
</template>

<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';

import { useSettingsStore } from '@/stores/settings';

const { t } = useI18n();

const settingsStore = useSettingsStore();

const { autoComplete, lineWrap, executeSelected } = storeToRefs(settingsStore);
const { changeAutoComplete, changeLineWrap, changeExecuteSelected } = settingsStore;
</script>
