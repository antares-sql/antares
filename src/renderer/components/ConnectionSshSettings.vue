<template>
   <form class="form-horizontal">
      <div class="form-group columns">
         <div class="column col-5 col-sm-12">
            <label class="form-label cut-text">
               {{ t('connection.enableSsh') }}
            </label>
         </div>
         <div class="column col-7 col-sm-12">
            <label class="form-switch d-inline-block" @click.prevent="toggleSsh">
               <input type="checkbox" :checked="connection.ssh">
               <i class="form-icon" />
            </label>
         </div>
      </div>
      <fieldset class="m-0" :disabled="isBusy || !connection.ssh">
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text" :title="t('connection.sshUseConfigHint')">
                  {{ t('connection.sshUseConfig') }}
               </label>
            </div>
            <div class="column col-7 col-sm-12">
               <label class="form-switch d-inline-block" @click.prevent="toggleUseConfig">
                  <input
                     type="checkbox"
                     :checked="!!connection.sshUseConfig"
                     :aria-describedby="`${uid}-config-hint`"
                  >
                  <i class="form-icon" />
               </label>
               <span :id="`${uid}-config-hint`" class="text-assistive">{{ t('connection.sshUseConfigHint') }}</span>
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">
                  {{ connection.sshUseConfig ? t('connection.sshConfigHost') : `${t('connection.hostName')}/IP` }}
               </label>
            </div>
            <div class="column col-7 col-sm-12">
               <BaseSelect
                  v-if="connection.sshUseConfig"
                  v-model="connection.sshHost"
                  class="form-select"
                  :options="configHosts"
                  allow-custom
                  :placeholder="t('connection.sshConfigHostPlaceholder')"
                  :disabled="isBusy || !connection.ssh"
                  :aria-label="t('connection.sshConfigHost')"
               />
               <input
                  v-else
                  v-model="connection.sshHost"
                  class="form-input"
                  type="text"
                  :aria-label="`${t('connection.hostName')}/IP`"
               >
               <span
                  v-if="connection.sshUseConfig && previewText"
                  role="status"
                  class="ssh-config-preview text-small"
                  :class="{'text-error': previewError}"
               >{{ previewText }}</span>
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">{{ t('connection.user') }}</label>
            </div>
            <div class="column col-7 col-sm-12">
               <input
                  v-model="connection.sshUser"
                  class="form-input"
                  type="text"
                  :placeholder="connection.sshUseConfig ? preview?.user : null"
               >
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">{{ t('connection.password') }}</label>
            </div>
            <div class="column col-7 col-sm-12">
               <input
                  v-model="connection.sshPass"
                  class="form-input"
                  type="password"
               >
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">{{ t('connection.port') }}</label>
            </div>
            <div class="column col-7 col-sm-12">
               <input
                  v-model="connection.sshPort"
                  class="form-input"
                  type="number"
                  min="1"
                  max="65535"
                  :placeholder="connection.sshUseConfig ? String(preview?.port ?? 22) : null"
               >
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">{{ t('connection.privateKey') }}</label>
            </div>
            <div class="column col-7 col-sm-12">
               <BaseUploadInput
                  :model-value="connection.sshKey"
                  :message="t('general.browse')"
                  @clear="connection.sshKey = ''"
                  @change="selectKey"
               />
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">{{ t('connection.passphrase') }}</label>
            </div>
            <div class="column col-7 col-sm-12">
               <input
                  v-model="connection.sshPassphrase"
                  class="form-input"
                  type="password"
               >
            </div>
         </div>
         <div class="form-group columns">
            <div class="column col-5 col-sm-12">
               <label class="form-label cut-text">{{ t('connection.keepAliveInterval') }}</label>
            </div>
            <div class="column col-7 col-sm-12">
               <div class="input-group">
                  <input
                     v-model="connection.sshKeepAliveInterval"
                     class="form-input"
                     type="number"
                     min="1"
                  >
                  <span class="input-group-addon">{{ t('general.seconds') }}</span>
               </div>
            </div>
         </div>
      </fieldset>
   </form>
</template>

<script setup lang="ts">
import { ConnectionParams, SshHostPreview } from 'common/interfaces/antares';
import { uidGen } from 'common/libs/uidGen';
import { webUtils } from 'electron';
import { computed, onBeforeUnmount, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseSelect from '@/components/BaseSelect.vue';
import BaseUploadInput from '@/components/BaseUploadInput.vue';
import Connection from '@/ipc-api/Connection';

/** SSH tunnel of a connection (add and edit panels) */
defineProps({
   isBusy: Boolean
});

const connection = defineModel<ConnectionParams>('connection', { required: true });

const { t } = useI18n();
const uid = uidGen('ssh');

const configHosts: Ref<string[]> = ref([]);
const preview: Ref<SshHostPreview | null> = ref(null);
const previewError = ref('');

const fileName = (file: string) => file.split(/[/\\]/).pop();

const previewText = computed(() => {
   if (previewError.value) return previewError.value;
   if (!preview.value) return '';
   const { target, jumps, keyFiles, agent, proxyCommand } = preview.value;
   const parts = [t('connection.sshConfigTarget', { target })];
   const through = [...(proxyCommand ? [`${proxyCommand} (ProxyCommand)`] : []), ...jumps];
   if (through.length) parts.push(t('connection.sshConfigJumps', { jumps: through.join(' → ') }));
   const credentials = [...keyFiles.map(fileName), ...(agent ? [t('connection.sshAgent')] : [])];
   if (credentials.length) parts.push(t('connection.sshConfigCredentials', { credentials: credentials.join(', ') }));
   else if (!connection.value.sshPass) parts.push(t('connection.sshConfigNoCredentials'));
   return parts.join(' · ');
});

const loadHosts = async () => {
   const { status, response } = await Connection.sshConfigHosts();
   configHosts.value = status === 'success' ? response : [];
};

let previewTimer: ReturnType<typeof setTimeout>;
let previewRequest = 0;

const updatePreview = () => {
   clearTimeout(previewTimer);
   const { ssh, sshUseConfig, sshHost, sshUser, sshPort, sshKey } = connection.value;
   if (!ssh || !sshUseConfig || !sshHost?.trim()) {
      preview.value = null;
      previewError.value = '';
      return;
   }

   previewTimer = setTimeout(async () => {
      const request = ++previewRequest;
      const { status, response } = await Connection.sshConfigPreview({ sshHost, sshUser, sshPort, sshKey });
      if (request !== previewRequest) return; // a newer one is on its way
      preview.value = status === 'success' ? response as SshHostPreview : null;
      previewError.value = status === 'success' ? '' : String(response).replace(/^Error: /, '');
   }, 300);
};

watch(
   () => [connection.value.ssh, connection.value.sshUseConfig, connection.value.sshHost, connection.value.sshUser, connection.value.sshPort, connection.value.sshKey],
   updatePreview,
   { immediate: true }
);

watch(() => connection.value.ssh && connection.value.sshUseConfig, reading => {
   if (reading) loadHosts();
}, { immediate: true });

onBeforeUnmount(() => clearTimeout(previewTimer));

const toggleSsh = () => {
   connection.value.ssh = !connection.value.ssh;
};

/** The port of the config applies when the connection sets none: the default 22 would hide it */
const toggleUseConfig = () => {
   const useConfig = !connection.value.sshUseConfig;
   connection.value.sshUseConfig = useConfig;
   if (useConfig && Number(connection.value.sshPort) === 22) connection.value.sshPort = null;
   else if (!useConfig && !connection.value.sshPort) connection.value.sshPort = 22;
};

const selectKey = (event: Event & { target: HTMLInputElement }) => {
   const { files } = event.target;
   if (files.length) connection.value.sshKey = webUtils.getPathForFile(files[0]);
};
</script>

<style lang="scss" scoped>
.ssh-config-preview {
  display: block;
  // Long previews wrap instead of widening the panel
  contain: inline-size;
  margin-top: 0.2rem;
  opacity: 0.8;
  overflow-wrap: anywhere;

  &.text-error {
    opacity: 1;
  }
}
</style>
