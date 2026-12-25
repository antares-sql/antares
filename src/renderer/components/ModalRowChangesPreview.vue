<template>
   <ConfirmModal
      size="medium"
      :confirm-text="t('general.save')"
      :confirm-disabled="!statements"
      :cancel-text="t('general.close')"
      @confirm="emit('save')"
      @hide="emit('hide')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="code"
               class="mr-1"
               :size="24"
            />
            <span class="cut-text">{{ t('database.sqlPreview') }}</span>
         </div>
      </template>
      <template #body>
         <div class="row-changes-preview">
            <BaseCodePreview
               v-if="statements"
               :code="statements.join('\n')"
               :dialect="dialect"
            />
            <p v-else-if="error" class="text-error">
               {{ error }}
            </p>
         </div>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { TableRowsUpdateParams } from 'common/interfaces/tableApis';
import { onMounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseCodePreview from '@/components/BaseCodePreview.vue';
import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import Tables from '@/ipc-api/Tables';

/** The statements that save the changed cells of a results grid */
const props = defineProps<{
   params: TableRowsUpdateParams;
   dialect: string;
}>();

const emit = defineEmits<{ save: []; hide: [] }>();

const { t } = useI18n();

const statements: Ref<string[]> = ref(null);
const error = ref('');

onMounted(async () => {
   try {
      const { status, response } = await Tables.previewTableRowsUpdate(props.params);
      if (status === 'success') statements.value = response;
      else error.value = String(response);
   }
   catch (err) {
      error.value = err.stack;
   }
});
</script>

<style lang="scss" scoped>
.row-changes-preview {
  min-height: 4rem;
  max-height: 60vh;
  overflow: auto;
}
</style>
