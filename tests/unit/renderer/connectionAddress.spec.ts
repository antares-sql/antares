import { describe, expect, it } from 'vitest';

import { connectionAddress } from '@/libs/connectionAddress';

describe('connectionAddress', () => {
   it('shows host and port of a server connection', () => {
      expect(connectionAddress({ host: 'db.example.com', port: 5432 })).toBe('db.example.com:5432');
   });

   it('shows only the file name of a file database, whatever the separator', () => {
      expect(connectionAddress({ databasePath: 'C:\\data\\sakila.db' })).toBe('sakila.db');
      expect(connectionAddress({ databasePath: '/home/me/chinook.sqlite' })).toBe('chinook.sqlite');
   });

   it('omits a missing port and returns nothing without a host', () => {
      expect(connectionAddress({ host: 'localhost' })).toBe('localhost');
      expect(connectionAddress({})).toBe('');
   });
});
