/** The host of a connection is the path of a local socket (Unix) or of a named pipe (Windows), not a server name */
export const isSocketHost = (host: string | null | undefined) => /^(?:\/|~\/|\\\\[.?]\\pipe\\)/i.test(host?.trim() ?? '');
