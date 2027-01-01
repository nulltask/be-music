/**
 * What a service writes to its logs about an error (docs/services.md section 7). Workers Issues takes any log that holds
 * an `Error` or a stack trace for a fault, whatever its level, so a failure that is expected is logged as text.
 */

/** An error Drizzle throws for a query: its message and its stack spell out the parameters. */
type QueryError = Error & { query: string; params: unknown };

function isQueryError(error: Error): error is QueryError {
  return 'query' in error && typeof error.query === 'string' && 'params' in error;
}

const messageOf = (error: Error): string => (isQueryError(error) ? `Failed query: ${error.query}` : error.message);

/**
 * `error` as it may be logged: a failed query without its parameters, which can be session tokens, email addresses or
 * names. Any other error is returned as it is, unless one of its causes is a failed query.
 */
export function loggableError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const cause = loggableError(error.cause);
  if (!isQueryError(error) && cause === error.cause) return error;
  const message = messageOf(error);
  const logged = new Error(message, cause === undefined ? undefined : { cause });
  logged.name = error.name;
  // The frames follow the message in the stack; without the message, where they start is unknown.
  const start = error.stack?.indexOf(error.message) ?? -1;
  const frames = start < 0 ? '' : error.stack!.slice(start + error.message.length);
  logged.stack = `${error.name}: ${message}${frames}`;
  return logged;
}

/** Why an expected failure happened, as one line of text: the messages of the error and its causes, without a stack. */
export function errorReason(error: unknown): string {
  const reasons: string[] = [];
  const seen = new Set<unknown>();
  let current = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    reasons.push(messageOf(current) || current.name);
    current = current.cause;
  }
  return reasons.length === 0 ? 'unknown' : reasons.join(': ').replace(/\s+/g, ' ');
}
