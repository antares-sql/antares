<template>
   <div class="empty" role="status">
      <div class="empty-icon">
         <BaseIcon icon-name="lock" :size="48" />
      </div>
      <p class="empty-title h5">
         {{ t('database.unreadableCode') }}
      </p>
      <p class="empty-subtitle">
         {{ t('database.unreadableCodeInfo') }}
      </p>
   </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';

const { t } = useI18n();
</script>

<style lang="scss" scoped>
.empty-title,
.empty-subtitle {
  white-space: normal;
}
</style>
