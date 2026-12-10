<template>
   <ConfirmModal
      v-if="current"
      :key="current.requestId"
      size="medium"
      :confirm-text="current.previous ? t('connection.sshTrustNewKey') : t('connection.sshTrustAndConnect')"
      :close-on-confirm="false"
      :disable-autofocus="!!current.previous"
      @confirm="answer(current.requestId, true)"
      @hide="answer(current.requestId, false)"
   >
      <template #header>
         <div class="d-flex">
            <BaseIcon
               :icon-name="current.previous ? 'alert-triangle' : 'key'"
               class="mr-1"
               :class="{ 'text-warning': current.previous }"
               :size="24"
            /> {{ current.previous ? t('connection.sshHostKeyChangedTitle') : t('connection.sshHostKeyUnknownTitle') }}
         </div>
      </template>
      <template #body>
         <p :class="{ 'text-warning': current.previous }">
            {{ current.previous
               ? t('connection.sshHostKeyChanged', { server })
               : t('connection.sshHostKeyUnknown', { server }) }}
         </p>
         <dl class="ssh-host-key">
            <template v-if="current.previous">
               <dt>{{ t('connection.sshHostKeyTrusted') }}</dt>
               <dd><code>{{ current.previous }}</code></dd>
               <dt>{{ t('connection.sshHostKeyNew', { type: current.keyType }) }}</dt>
            </template>
            <dt v-else>
               {{ t('connection.sshHostKeyFingerprint', { type: current.keyType }) }}
            </dt>
            <dd><code>{{ current.fingerprint }}</code></dd>
         </dl>
      </template>
   </ConfirmModal>
</template>

<script setup lang="ts">
import { SshHostKeyRequest } from 'common/interfaces/antares';
import { ipcRenderer, IpcRendererEvent } from 'electron';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import Connection from '@/ipc-api/Connection';

/*
 * Main asks here whether to trust the host key of an SSH server (first connection, or a changed key),
 * so the question is localized. Requests are shown one at a time.
 */

const { t } = useI18n();

const queue = ref<SshHostKeyRequest[]>([]);
const current = computed(() => queue.value[0] ?? null);
const server = computed(() => current.value ? `${current.value.host}:${current.value.port}` : '');

const drop = (requestId: string) => {
   queue.value = queue.value.filter(request => request.requestId !== requestId);
};

const answer = (requestId: string, trusted: boolean) => {
   if (!queue.value.some(request => request.requestId === requestId)) return;
   drop(requestId);
   Connection.answerHostKey(requestId, trusted);
};

const onRequest = (_event: IpcRendererEvent, request: SshHostKeyRequest) => {
   queue.value = [...queue.value, request];
};

// Main stopped waiting (no answer in time): the request is refused there already
const onExpired = (_event: IpcRendererEvent, requestId: string) => drop(requestId);

ipcRenderer.on('ssh-host-key-request', onRequest);
ipcRenderer.on('ssh-host-key-expired', onExpired);

onBeforeUnmount(() => {
   ipcRenderer.removeListener('ssh-host-key-request', onRequest);
   ipcRenderer.removeListener('ssh-host-key-expired', onExpired);
});
</script>

<style lang="scss" scoped>
.ssh-host-key {
  margin: 0 0 0.6rem;

  dt {
    font-weight: 600;
  }

  dd {
    margin: 0 0 0.4rem;
  }

  code {
    user-select: text;
    word-break: break-all;
  }
}
</style>
