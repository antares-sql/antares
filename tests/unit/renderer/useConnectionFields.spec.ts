import { ConnectionParams } from 'common/interfaces/antares';
import { describe, expect, it } from 'vitest';
import { ref } from 'vue';

import { useConnectionFields } from '@/composables/useConnectionFields';

const form = (connString: string, client = 'pg') => {
   const connection = ref({ client, host: 'form-host', port: 5432, user: 'form-user', password: 'form', database: 'form-db', connString } as unknown as ConnectionParams);
   return { connection, ...useConnectionFields(connection) };
};

describe('useConnectionFields', () => {
   it('shows the values of the string, and leaves the others to the form', () => {
      const { fields, fromString, connection } = form('postgres://me@db:5433');
      expect({ ...fields }).toEqual({ host: 'db', port: 5433, user: 'me', password: 'form', database: 'form-db' });
      expect(Object.keys(fromString.value)).toEqual(['host', 'port', 'user']);

      fields.password = 'new';
      fields.host = 'ignored';
      expect(connection.value).toMatchObject({ password: 'new', host: 'form-host', user: 'form-user' });
   });

   it('gives the values of the form back without the string', () => {
      const { fields, fromString, connection } = form('postgres://me@db:5433/shop');
      connection.value.connString = '';
      expect({ ...fields }).toEqual({ host: 'form-host', port: 5432, user: 'form-user', password: 'form', database: 'form-db' });
      expect(fromString.value).toEqual({});
   });

   it('ignores a string left from another engine', () => {
      expect(form('postgres://me@db', 'mysql').fields.host).toBe('form-host');
   });
});
