<template>
   <ConfirmModal
      size="400"
      :confirm-text="t('general.save')"
      @confirm="emit('confirm', name.trim())"
      @hide="emit('hide')"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               icon-name="heart+plus"
               class="mr-1"
               :size="24"
            /> {{ t('application.saveQuery') }}
         </div>
      </template>
      <template #body>
         <form class="form" @submit.prevent="submit">
            <!-- mb-2: the body has no bottom padding and scrolls, the focus ring would be clipped -->
            <div class="form-group mb-2">
               <label class="form-label">{{ t('application.queryName') }}</label>
               <input
                  ref="nameInput"
                  v-model="name"
                  class="form-input"
                  type="text"
                  :placeholder="t('general.optional')"
               >
            </div>
         </form>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { onMounted, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';

const { t } = useI18n();

const props = defineProps<{
   /** Suggested name (the file name of the tab, if any) */
   defaultName?: string;
}>();

const emit = defineEmits(['confirm', 'hide']);

const name = ref(props.defaultName || '');
const nameInput: Ref<HTMLInputElement> = ref(null);

/** Enter in the field saves, as the Save button */
const submit = () => {
   emit('confirm', name.value.trim());
   emit('hide');
};

onMounted(() => {
   // The suggested name is selected, so typing replaces it
   setTimeout(() => nameInput.value?.select(), 0);
});
</script>
