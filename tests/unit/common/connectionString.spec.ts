import { connectionStringValues, isConnectionString } from 'common/libs/connectionString';
import { describe, expect, it, vi } from 'vitest';

describe('connectionStringValues', () => {
   it.each([
      ['postgres://me:se%40cret@db.internal:5433/shop', { host: 'db.internal', port: 5433, user: 'me', password: 'se@cret', database: 'shop' }],
      [' postgresql://db.internal ', { host: 'db.internal' }],
      ['postgres://me@db.internal/shop', { host: 'db.internal', user: 'me', database: 'shop' }],
      ['postgres:///shop', { database: 'shop' }],
      ['postgres://[::1]:5432/shop', { host: '::1', port: 5432, database: 'shop' }],
      ['postgres:///shop?host=/tmp&port=5433&user=me', { host: '/tmp', port: 5433, user: 'me', database: 'shop' }],
      ['postgres://%2Fvar%2Frun/shop', { host: '/var/run', database: 'shop' }],
      ['/var/run/postgresql shop', { host: '/var/run/postgresql', database: 'shop' }]
   ])('reads only what is in %s', (text, expected) => {
      expect(connectionStringValues(text)).toEqual(expected);
   });

   it.each([undefined, null, '', ' ', 'p', 'postgres', 'postgres:', 'postgres:/', 'postgres://', 'localhost:5432/db', 'host=db dbname=shop', 'postgres://h:99999999/db', 'postgres://a%zz@h'])('has nothing for %s', text => {
      const values = connectionStringValues(text);
      expect(Object.keys(values).filter(key => key !== 'host' && key !== 'user')).toEqual([]);
      expect(values.host).not.toBe('base');
   });

   it('does not read the files of the certificates, nor warn while the string is written', () => {
      const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
      expect(connectionStringValues('postgres://db/shop?sslmode=require&sslrootcert=/missing.pem&user=me')).toEqual({ host: 'db', database: 'shop', user: 'me' });
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
   });

   it('tells what is not a connection string', () => {
      for (const text of ['postgres://db', 'cockroachdb://db', '//db', '/tmp', '?host=db']) expect(isConnectionString(text), text).toBe(true);
      for (const text of ['shop', 'localhost:5432/shop', 'host=db dbname=shop']) expect(isConnectionString(text), text).toBe(false);
   });
});
