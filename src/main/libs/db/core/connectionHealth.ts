/**
 * Idle time after which TCP keepalive probes start on database sockets. Firewalls and NATs drop idle
 * connections after a few minutes (the OS default is 2 hours): the probes keep them open and let a
 * dead peer be detected, so the connection is replaced instead of failing on the next query.
 */
export const TCP_KEEPALIVE_DELAY_MS = 30 * 1000;

/** The error of a refused connection has no message of its own when the host has more addresses */
export const readableError = (error: unknown): unknown => error instanceof AggregateError
   ? new Error([...new Set(error.errors.map(({ message }) => message))].join(' | '))
   : error;

/** The certificate of the server is trusted, but it's the one of another host: how to go on is not in the error of Node, that the drivers give with codes of their own */
export const certificateError = (error: unknown, host: string): unknown => error instanceof Error && error.message.includes('does not match certificate\'s altnames')
   ? new Error(`The certificate of the server is not for the host "${host}": connect with a name that the certificate has, or give the server one with this name. ` +
      `If the certificate is the right one, as the one that MySQL creates for itself, turn on "Don't check the host name" in the SSL settings. (${error.message})`)
   : error;

/** The dedicated connection of a query tab (autocommit off) was closed while its transaction was open */
export class LostConnectionError extends Error {
   constructor () {
      super('The connection of this tab was lost and its open transaction was rolled back. Run the query again to start a new transaction.');
      this.name = 'LostConnectionError';
   }
}
