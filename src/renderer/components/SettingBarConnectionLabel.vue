<template>
   <!-- Full name of a connection beside its icon, shown when the left bar is expanded, with where it points -->
   <span class="settingbar-element-label">
      <span class="settingbar-element-label-body">
         <span class="settingbar-element-label-text">{{ name }}</span>
         <span v-if="address" class="settingbar-element-label-sub">{{ address }}</span>
      </span>
      <BaseIcon
         v-if="connection?.readonly"
         class="settingbar-element-label-flag"
         icon-name="lock"
         :size="14"
      />
   </span>
</template>

<script setup lang="ts">
import { withConnectionString } from 'common/libs/connectionString';
import { computed } from 'vue';

import BaseIcon from '@/components/BaseIcon.vue';
import { connectionAddress } from '@/libs/connectionAddress';
import { useConnectionsStore } from '@/stores/connections';

const props = defineProps({
   uid: { type: String, required: true },
   name: { type: String, default: '' }
});

const { getConnectionByUid } = useConnectionsStore();

const connection = computed(() => getConnectionByUid(props.uid));
const address = computed(() => connection.value ? connectionAddress(withConnectionString(connection.value)) : '');
</script>
