import { Problem } from '../http/problem.ts';
import { parseSubscriptionTarget } from './subscriptions.ts';

/** An answer over RPC: errors carry the API's status and code, since a thrown error loses them on the way. */
export type LibraryResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string; detail: string };

/** A subscription target from RPC arguments, or a 404 problem. */
export function target(type: string, id: string) {
  const parsed = parseSubscriptionTarget(type, id);
  if (parsed === undefined) throw new Problem(404, 'not-found', 'No such subscription target.');
  return [parsed.kind, parsed.id] as const;
}

/** Runs an operation for a valid `accountSub`, turning a `Problem` into a result. */
export async function run<T>(accountSub: string, operation: () => Promise<T>): Promise<LibraryResult<T>> {
  try {
    if (typeof accountSub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(accountSub)) {
      throw new Problem(400, 'invalid-request', 'No Account.');
    }
    return { ok: true, value: await operation() };
  } catch (error) {
    if (error instanceof Problem) return { ok: false, status: error.status, code: error.code, detail: error.message };
    throw error;
  }
}
