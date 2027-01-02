import type { Context } from 'hono';
import { loadAccount } from '../accounts.ts';
import type { AppEnv } from '../app.ts';
import type { Database } from '../db/client.ts';
import type { Env } from '../env.ts';

/** Whether an Accounts subject is one of `MODERATOR_SUBS` (comma-separated). A guest is none all the same. */
export const isModeratorSubject = (env: Env, subject: string | undefined): boolean =>
  !!subject && env.MODERATOR_SUBS?.split(',').some((value) => value.trim() === subject) === true;

/** Who calls an API route: the player, and the Accounts subject they signed in as. */
export const callerOf = (c: Context<AppEnv>) => ({ userId: c.get('userId'), subject: c.get('account')?.sub });

/** Whether the signed-in caller of an API moderates. It reads the account only for a listed subject. */
export async function isModeratorAccount(
  env: Env,
  db: Database,
  { userId, subject }: ReturnType<typeof callerOf>,
): Promise<boolean> {
  if (userId === undefined || !isModeratorSubject(env, subject ?? userId)) return false;
  return (await loadAccount(db, userId))?.anonymous === false;
}
