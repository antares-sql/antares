const NO_CONFIG = '/dev/null';

/**
 * The postgres and mysql extensions of DuckDB each have their own copy of OpenSSL, and each reads the configuration of the
 * system. Where that loads an engine (pkcs11 in the Flatpak runtime), the second copy gets the library the first one
 * initialised, and the whole app crashes. They don't need it: TLS is set up by the connection. Only Linux has such
 * configurations. A configuration chosen by the user is kept.
 *
 * To call before DuckDB is loaded. It has to stay set: the extensions read it at their first connection.
 */
export function skipSystemOpenSslConfig (env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
   if (platform === 'linux') env.OPENSSL_CONF ||= NO_CONFIG;
}

/** For the programs started by the app, which need the configuration of the system */
export function restoreSystemOpenSslConfig (env: NodeJS.ProcessEnv) {
   if (env.OPENSSL_CONF === NO_CONFIG) delete env.OPENSSL_CONF;
}
