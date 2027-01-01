import { loggableError } from '@be-music/service-auth-client/error-log';
import * as v from 'valibot';
import { auditStatement } from '../audit.ts';
import type { Actor, AppContext } from '../context.ts';
import type { Row } from '../db/rows.ts';
import { registrySettings } from '../db/schema.ts';
import { INTAKE_REASON_PATH } from '../http/problem-text.ts';
import { Problem } from '../http/problem.ts';

/**
 * Whether the Registry accepts new work (docs/registry-spec.md section 9.3): paused, it refuses new uploads, scans and
 * preparations, and starts no queued job, so an operator can stop the costs of a fault or abuse at once. Running jobs
 * finish; reading, publishing and taking down go on.
 */
export interface Intake {
  paused: boolean;
  reason?: string;
  updatedAt?: string;
  updatedBySub?: string;
}

const INTAKE_KEY = 'intake';

export const intakeSchema = v.strictObject({
  paused: v.boolean(),
  reason: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
});

/** The intake as stored; open when nothing is stored or the value is unreadable. */
export async function readIntake(db: D1Database): Promise<Intake> {
  const row = await db
    .prepare('select value_json, updated_at, updated_by_sub from registry_settings where key = ?')
    .bind(INTAKE_KEY)
    .first<Row<'registry_settings', 'value_json' | 'updated_at' | 'updated_by_sub'>>();
  if (row === null) return { paused: false };
  try {
    const value = v.parse(intakeSchema, JSON.parse(row.value_json));
    return {
      paused: value.paused,
      ...(value.reason === undefined || value.reason === '' ? {} : { reason: value.reason }),
      updatedAt: new Date(row.updated_at).toISOString(),
      updatedBySub: row.updated_by_sub,
    };
  } catch (error) {
    // Open although an operator may have paused it.
    console.error('The stored intake setting is unreadable', loggableError(error));
    return { paused: false };
  }
}

/** Refuses new work while the intake is paused: 503, which the author pages show as a page. */
export async function assertIntakeOpen(c: AppContext): Promise<void> {
  const intake = await readIntake(c.env.DB);
  if (intake.paused) {
    throw new Problem(
      503,
      'intake-paused',
      `The Registry is not accepting new uploads or jobs for now${intake.reason ? `: ${intake.reason}` : '.'}`,
      // Apart too, so a page can show the reason after its own explanation (src/http/problem-text.ts).
      intake.reason === undefined ? undefined : [{ path: INTAKE_REASON_PATH, message: intake.reason }],
    );
  }
}

/** Pauses or resumes the intake, audited. */
export async function setIntake(
  c: AppContext,
  actor: Actor,
  input: v.InferOutput<typeof intakeSchema>,
): Promise<Intake> {
  const now = c.get('deps').now();
  const value = JSON.stringify({ paused: input.paused, ...(input.reason ? { reason: input.reason } : {}) });
  await c.get('db').batch([
    c
      .get('db')
      .insert(registrySettings)
      .values({ key: INTAKE_KEY, valueJSON: value, updatedAt: now, updatedBySub: actor.sub })
      .onConflictDoUpdate({
        target: registrySettings.key,
        set: { valueJSON: value, updatedAt: now, updatedBySub: actor.sub },
      }),
    auditStatement(c, {
      actorSub: actor.sub,
      action: input.paused ? 'intake.pause' : 'intake.resume',
      targetId: INTAKE_KEY,
      ...(input.reason ? { detail: { reason: input.reason } } : {}),
    }),
  ]);
  return readIntake(c.env.DB);
}
