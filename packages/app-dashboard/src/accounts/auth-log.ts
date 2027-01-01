import { loggableError } from '@be-music/service-auth-client/error-log';

/** A failed query's parameters, which Drizzle adds to the end of its message. */
const QUERY_PARAMETERS = /\nparams: [\s\S]*$/;

/**
 * Better Auth's log output. Better Auth logs the errors it catches, and its queries are for sessions, accounts and email
 * addresses, so a failed query is logged without its parameters.
 */
export function logAuthMessage(level: 'debug' | 'info' | 'warn' | 'error', message: unknown, ...args: unknown[]): void {
  const text = typeof message === 'string' ? message.replace(QUERY_PARAMETERS, '') : loggableError(message);
  console[level]('[Better Auth]', text, ...args.map(loggableError));
}
