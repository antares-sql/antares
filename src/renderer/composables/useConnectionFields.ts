import customizations from 'common/customizations';
import { ConnectionParams } from 'common/interfaces/antares';
import { ConnectionStringValues, connectionStringValues } from 'common/libs/connectionString';
import { computed, reactive, Ref } from 'vue';

/**
 * Fields of a connection as its form shows them: the ones the connection string sets have its values and can't be
 * edited. The saved ones stay as they are, and come back without the string.
 */
export function useConnectionFields (connection: Ref<ConnectionParams>) {
   const fromString = computed(() => connection.value && customizations[connection.value.client].connectionString
      ? connectionStringValues(connection.value.connString)
      : {});

   const field = <K extends keyof ConnectionStringValues>(name: K) => computed({
      get: () => (fromString.value[name] ?? connection.value[name]) as ConnectionParams[K],
      set: value => {
         if (!(name in fromString.value)) connection.value[name] = value;
      }
   });

   const fields = reactive({
      host: field('host'),
      port: field('port'),
      user: field('user'),
      password: field('password'),
      database: field('database')
   });

   return { fields, fromString };
}
