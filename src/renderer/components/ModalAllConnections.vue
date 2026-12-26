<template>
   <Teleport to="#window-content">
      <div class="modal active">
         <a
            class="modal-overlay"
            aria-hidden="true"
            @click.stop="closeModal"
         />
         <div ref="trapRef" class="modal-container all-connections p-0">
            <div class="modal-header pl-2">
               <div class="modal-title h6">
                  <div class="d-flex">
                     <BaseIcon
                        icon-name="apps"
                        class="mr-1"
                        :size="24"
                     />
                     <span class="cut-text">{{ t('connection.allConnections') }}</span>
                  </div>
               </div>
               <a
                  v-button="t('general.close')"
                  class="btn btn-clear c-hand"
                  @click.stop="closeModal"
               />
            </div>
            <div class="all-connections-search">
               <div class="form-group has-icon-right m-0">
                  <input
                     ref="searchInput"
                     v-model="searchTerm"
                     class="form-input"
                     type="text"
                     :placeholder="t('connection.searchForConnections')"
                     :aria-label="t('connection.searchForConnections')"
                     @keydown.down.prevent="focusRow(0)"
                  >
                  <BaseIcon
                     v-if="!searchTerm"
                     icon-name="search"
                     class="form-icon pr-2"
                     :size="18"
                  />
                  <BaseIcon
                     v-else
                     v-button="t('general.clear')"
                     icon-name="backspace"
                     class="form-icon c-hand pr-2"
                     :size="18"
                     @click="searchTerm = ''"
                  />
               </div>
            </div>
            <div ref="listBody" class="modal-body all-connections-body">
               <section
                  v-for="group in groups"
                  :key="group.uid"
                  class="all-connections-group"
               >
                  <h2 v-if="group.name" class="all-connections-group-title">
                     <BaseIcon
                        icon-name="folder"
                        class="all-connections-group-icon"
                        :style="group.color ? { color: group.color } : null"
                        :size="18"
                     />
                     <span class="text-ellipsis">{{ group.name }}</span>
                     <span class="all-connections-group-count">{{ group.connections.length }}</span>
                  </h2>
                  <ul class="all-connections-list">
                     <li
                        v-for="connection in group.connections"
                        :key="connection.uid"
                        class="all-connections-item"
                        :class="{ 'active': connection.uid === selectedWorkspace }"
                     >
                        <button
                           type="button"
                           class="all-connections-main"
                           aria-keyshortcuts="Delete"
                           @click.stop="selectConnection(connection.uid)"
                           @keydown="onRowKeydown($event, connection)"
                        >
                           <span class="all-connections-icon">
                              <BaseIcon
                                 :icon-name="connection.icon || customizations[connection.client]?.connectionIcon"
                                 :stroke-width="THIN_STROKE"
                                 :type="connection.icon && connection.hasCustomIcon ? 'custom' : 'icon'"
                                 :size="26"
                              />
                              <span
                                 v-if="connection.status !== 'disconnected'"
                                 class="all-connections-status"
                                 :class="`status-${connection.status}`"
                              />
                           </span>
                           <span class="all-connections-text">
                              <span class="all-connections-title">
                                 <span class="all-connections-name text-ellipsis">{{ connection.displayName }}</span>
                                 <span v-if="connection.status !== 'disconnected'" class="text-assistive">
                                    ({{ statusLabel(connection.status) }})
                                 </span>
                                 <span v-if="connection.ssh" class="all-connections-badge">
                                    <BaseIcon icon-name="terminal+lock" :size="14" />SSH
                                 </span>
                                 <span v-if="connection.ssl" class="all-connections-badge">
                                    <BaseIcon icon-name="shield+lock" :size="14" />SSL
                                 </span>
                                 <span v-if="connection.readonly" class="all-connections-badge">
                                    <BaseIcon icon-name="lock" :size="14" />{{ t('connection.readOnly') }}
                                 </span>
                              </span>
                              <span class="all-connections-details">
                                 <span class="all-connections-engine">{{ clients.get(connection.client) || connection.client }}</span>
                                 <span
                                    v-for="detail in connection.details"
                                    :key="detail.icon + detail.text"
                                    class="all-connections-detail"
                                    :title="detail.text"
                                 >
                                    <BaseIcon :icon-name="detail.icon" :size="14" />
                                    <span class="text-ellipsis">{{ detail.text }}</span>
                                 </span>
                              </span>
                           </span>
                           <span
                              v-if="connection.time"
                              class="all-connections-time"
                              :title="`${t('connection.lastUsed')}: ${new Date(connection.time).toLocaleString(locale)}`"
                           >{{ relativeTime(connection.time) }}</span>
                        </button>
                        <button
                           type="button"
                           tabindex="-1"
                           class="btn btn-link btn-sm all-connections-delete"
                           :aria-label="`${t('general.delete')} ${connection.displayName}`"
                           :title="t('general.delete')"
                           @click.stop="askToDelete(connection)"
                        >
                           <BaseIcon icon-name="trash" :size="18" />
                        </button>
                     </li>
                  </ul>
               </section>
               <div v-if="!groups.length" class="all-connections-empty">
                  {{ t('connection.noConnectionsFound') }}
               </div>
            </div>
         </div>
      </div>

      <ConfirmModal
         v-if="isConfirmModal"
         :confirm-text="t('general.delete')"
         destructive
         @confirm="confirmDeleteConnection"
         @hide="isConfirmModal = false"
      >
         <template #header>
            <div class="d-flex">
               <BaseIcon
                  icon-name="server+minus"
                  class="mr-1"
                  :size="24"
               /> {{ t('connection.deleteConnection') }}
            </div>
         </template>
         <template #body>
            <div class="mb-2">
               {{ t('general.deleteConfirm') }} <b>{{ selectedConnectionName }}</b>?
            </div>
         </template>
      </ConfirmModal>
   </Teleport>
</template>

<script setup lang="ts">
import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onBeforeUnmount, Ref, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import ConfirmModal from '@/components/BaseConfirmModal.vue';
import BaseIcon from '@/components/BaseIcon.vue';
import { useFocusTrap } from '@/composables/useFocusTrap';
import { serverAddress } from '@/libs/connectionAddress';
import { THIN_STROKE } from '@/libs/icons';
import { useConnectionsStore } from '@/stores/connections';
import { useWorkspacesStore } from '@/stores/workspaces';

type ConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'failed';

interface ListedConnection extends ConnectionParams {
   displayName: string;
   icon: string;
   hasCustomIcon: boolean;
   time: number;
   status: ConnectionStatus;
   details: { icon: string; text: string }[];
}

interface ConnectionGroup {
   uid: string;
   name?: string;
   color?: string;
   connections: ListedConnection[];
}

const { t, locale } = useI18n();

const connectionsStore = useConnectionsStore();
const workspacesStore = useWorkspacesStore();

const { connections,
   connectionsOrder,
   lastConnections,
   getFolders: folders
} = storeToRefs(connectionsStore);
const { getSelected: selectedWorkspace } = storeToRefs(workspacesStore);

const {
   getConnectionName,
   deleteConnection
} = connectionsStore;
const { selectWorkspace, getWorkspace } = workspacesStore;

const { trapRef } = useFocusTrap();

const emit = defineEmits(['close']);

const clients = new Map([
   ['mysql', 'MySQL'],
   ['maria', 'MariaDB'],
   ['pg', 'PostgreSQL'],
   ['sqlite', 'SQLite'],
   ['firebird', 'Firebird SQL'],
   ['mssql', 'SQL Server'],
   ['duckdb', 'DuckDB']
]);

const searchTerm = ref('');
const searchInput: Ref<HTMLInputElement> = ref(null);
const listBody: Ref<HTMLElement> = ref(null);
const isConfirmModal = ref(false);
const selectedConnection: Ref<ConnectionParams> = ref(null);

const connectionDetails = (c: ConnectionParams) => {
   const details: { icon: string; text: string }[] = [];
   if (c.databasePath) details.push({ icon: 'file', text: c.databasePath });
   else details.push({ icon: 'server', text: serverAddress(c) });
   if (c.user) details.push({ icon: 'user', text: c.user });
   if (c.database) details.push({ icon: 'database', text: c.database });
   if (c.schema) details.push({ icon: 'database', text: c.schema });
   return details;
};

const listedConnections = computed<ListedConnection[]>(() => {
   return connections.value.map(c => {
      const order = connectionsOrder.value.find(co => co.uid === c.uid);
      return {
         ...c,
         displayName: getConnectionName(c.uid),
         icon: order?.icon,
         hasCustomIcon: order?.hasCustomIcon,
         time: lastConnections.value.find(lc => lc.uid === c.uid)?.time || 0,
         status: getWorkspace(c.uid)?.connectionStatus || 'disconnected',
         details: connectionDetails(c)
      };
   });
});

const matchesSearch = (c: ListedConnection) => {
   const term = searchTerm.value.toLocaleLowerCase();
   if (!term) return true;
   return [c.displayName, c.host, c.database, c.databasePath, c.schema, c.user, clients.get(c.client), String(c.port)]
      .some(value => value?.toLocaleLowerCase().includes(term));
};

/** Connections out of folders first, then one group per folder in sidebar order; most recently used first */
const groups = computed<ConnectionGroup[]>(() => {
   const byRecent = (list: ListedConnection[]) => list
      .filter(matchesSearch)
      .sort((a, b) => b.time - a.time);

   const foldered = new Set(folders.value.flatMap(f => f.connections));
   const result: ConnectionGroup[] = [{
      uid: 'no-folder',
      connections: byRecent(listedConnections.value.filter(c => !foldered.has(c.uid)))
   }];

   for (const folder of folders.value) {
      result.push({
         uid: folder.uid,
         name: folder.name,
         color: folder.color,
         connections: byRecent(listedConnections.value.filter(c => folder.connections.includes(c.uid)))
      });
   }

   return result.filter(group => group.connections.length);
});

const selectedConnectionName = computed(() => getConnectionName(selectedConnection.value?.uid));

const relativeTime = (time: number) => {
   const seconds = (time - Date.now()) / 1000;
   const units: [Intl.RelativeTimeFormatUnit, number][] = [
      ['year', 31536000],
      ['month', 2592000],
      ['week', 604800],
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60]
   ];
   const format = new Intl.RelativeTimeFormat(locale.value, { numeric: 'auto', style: 'short' });
   for (const [unit, size] of units)
      if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);

   return format.format(0, 'minute');
};

const statusLabel = (status: ConnectionStatus) => {
   switch (status) {
      case 'connected': return t('connection.connected');
      case 'failed': return t('connection.connectionFailed');
      default: return t('connection.connecting');
   }
};

const closeModal = () => emit('close');

const selectConnection = (uid: string) => {
   selectWorkspace(uid);
   closeModal();
};

const rowButtons = () => [...listBody.value.querySelectorAll<HTMLButtonElement>('.all-connections-main')];

const focusRow = (index: number) => {
   const rows = rowButtons();
   if (!rows.length) return;
   rows[Math.max(0, Math.min(index, rows.length - 1))].focus();
};

const onRowKeydown = (e: KeyboardEvent, connection: ListedConnection) => {
   const rows = rowButtons();
   const index = rows.indexOf(e.currentTarget as HTMLButtonElement);

   switch (e.key) {
      case 'ArrowDown':
         focusRow(index + 1);
         break;
      case 'ArrowUp':
         if (index === 0) searchInput.value.focus();
         else focusRow(index - 1);
         break;
      case 'Home':
         focusRow(0);
         break;
      case 'End':
         focusRow(rows.length - 1);
         break;
      case 'Delete':
         askToDelete(connection);
         break;
      default:
         return;
   }
   e.preventDefault();
};

const askToDelete = (connection: ConnectionParams) => {
   selectedConnection.value = connection;
   isConfirmModal.value = true;
};

const confirmDeleteConnection = async () => {
   if (selectedWorkspace.value === selectedConnection.value.uid)
      selectWorkspace(null);
   deleteConnection(selectedConnection.value);
   await nextTick();
   searchInput.value?.focus();
};

const onKey = (e: KeyboardEvent) => {
   e.stopPropagation();
   if (isConfirmModal.value) return; // The delete confirmation handles its own keys
   if (e.key === 'Escape') {
      if ((e.target as HTMLInputElement).tagName === 'INPUT' && searchTerm.value.length > 0)
         searchTerm.value = '';
      else
         closeModal();
   }
};

window.addEventListener('keydown', onKey);

onBeforeUnmount(() => {
   window.removeEventListener('keydown', onKey);
});
</script>

<style lang="scss" scoped>
.modal {
  align-items: flex-start;

  .modal-container.all-connections {
    display: flex;
    flex-direction: column;
    width: 760px;
    max-width: 90vw;
    max-height: 80vh;
    margin-top: 10vh;
  }
}

// Search and list share side padding and scrollbar gutter, so their edges line up
.all-connections-search,
.all-connections-body {
  padding-right: 0.4rem;
  padding-left: 0.4rem;
  scrollbar-gutter: stable;
}

.all-connections-search {
  padding-top: 0.8rem;
  padding-bottom: 0.8rem;
  overflow: hidden; // Needed by scrollbar-gutter
  flex-shrink: 0;
  border-bottom: 1px solid var(--divider);
}

.all-connections-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding-top: 0.2rem;
  padding-bottom: 0.8rem;
}

.all-connections-group + .all-connections-group {
  margin-top: 0.8rem;
}

.all-connections-group-title {
  display: flex;
  align-items: center;
  gap: 0.2rem;
  margin: 0.2rem 0;
  padding: 0 0.2rem;
  font-size: 0.7rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);

  .all-connections-group-icon {
    flex-shrink: 0;
  }

  .all-connections-group-count {
    margin-left: auto;
    font-weight: normal;
  }
}

.all-connections-list {
  list-style: none;
  margin: 0;
  border: 1px solid var(--divider);
  border-radius: $border-radius;
  background: var(--bg-panel);
  overflow: hidden;
}

.all-connections-item {
  position: relative;
  display: flex;
  align-items: center;
  margin: 0;

  & + & {
    border-top: 1px solid var(--divider);
  }

  &:hover,
  &:focus-within {
    background: var(--bg-hover);
  }

  &.active {
    box-shadow: inset 3px 0 0 var(--primary-color);
  }

  &:hover .all-connections-delete,
  :root:not([data-input-modality="pointer"]) &:focus-within .all-connections-delete {
    opacity: 0.6;
  }
}

.all-connections-main {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  align-items: center;
  gap: 0.8rem;
  padding: 0.6rem 2.6rem 0.6rem 0.8rem;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:focus-visible {
    outline-offset: -2px; // The list clips anything drawn outside the row
  }
}

.all-connections-icon {
  position: relative;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 2.4rem;
  height: 2.4rem;
  border-radius: $border-radius;
  background: var(--bg-raised);
}

.all-connections-status {
  position: absolute;
  right: -3px;
  bottom: -3px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid var(--bg-panel);

  &.status-connected {
    background: $success-color;
  }

  &.status-connecting {
    background: $warning-color;
  }

  &.status-failed {
    background: $error-color;
  }
}

.all-connections-text {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.all-connections-title {
  display: flex;
  align-items: center;
  gap: 0.2rem;
  min-width: 0;
}

.all-connections-name {
  font-weight: 600;
  font-size: 0.85rem;
}

.all-connections-badge {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.15rem;
  padding: 0 0.35rem;
  border-radius: $border-radius;
  background: var(--bg-raised);
  font-size: 0.7rem;
  line-height: 1.2rem;
  color: var(--text-muted);
}

.all-connections-details {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  min-width: 0;
  font-size: 0.7rem;
  color: var(--text-muted);
}

.all-connections-engine {
  flex-shrink: 0;
  font-weight: 600;
}

.all-connections-detail {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  min-width: 0;

  svg {
    flex-shrink: 0;
    opacity: 0.8;
    transform: translateY(1px); // Centered on the lowercase text, not on its line box
  }
}

.all-connections-time {
  flex-shrink: 0;
  font-size: 0.7rem;
  color: var(--text-muted);
  white-space: nowrap;
}

.all-connections-delete {
  position: absolute;
  right: 0.2rem;
  opacity: 0;
  transition: opacity 0.2s;
  color: var(--text);

  &:hover,
  &:focus-visible {
    opacity: 1 !important;
  }
}

.all-connections-empty {
  padding: 2rem;
  text-align: center;
  color: var(--text-muted);
}
</style>
