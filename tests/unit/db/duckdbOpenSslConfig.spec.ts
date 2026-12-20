import { describe, expect, it } from 'vitest';

import { restoreSystemOpenSslConfig, skipSystemOpenSslConfig } from '../../../src/main/libs/db/engines/duckdb/openSslConfig';

const skipped = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => {
   skipSystemOpenSslConfig(env, platform);
   return env;
};

describe('OpenSSL configuration of the DuckDB extensions', () => {
   it('skips the one of the system on Linux only', () => {
      expect(skipped({}, 'linux')).toEqual({ OPENSSL_CONF: '/dev/null' });
      expect(skipped({}, 'win32')).toEqual({});
      expect(skipped({}, 'darwin')).toEqual({});
   });

   it('keeps the one chosen by the user, also for the programs started by the app', () => {
      const env = skipped({ OPENSSL_CONF: '/home/me/openssl.cnf' }, 'linux');
      restoreSystemOpenSslConfig(env);
      expect(env).toEqual({ OPENSSL_CONF: '/home/me/openssl.cnf' });
   });

   it('is not passed on to the programs started by the app', () => {
      const env = skipped({ PATH: '/bin' }, 'linux');
      restoreSystemOpenSslConfig(env);
      expect(env).toEqual({ PATH: '/bin' });
   });
});
