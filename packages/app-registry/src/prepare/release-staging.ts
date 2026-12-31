import type { ClaimedJob, JobRunner } from '../jobs/runner.ts';
import type { Row } from '../db/rows.ts';

/** Sessions changed by one statement, and staged files deleted by one R2 call. */
const CHUNK = 500;

/**
 * Lets go of the staged copies of a draft's files once the preparation stored them as blobs (docs/registry-spec.md
 * section 5.4): each upload session of the generation's inventory still in staging becomes one of the blob of its
 * SHA-256, as a claimed file is (section 5.1), and its staged object is deleted. The scan and a later preparation read
 * the file from the blob from then on, so a draft holds its files once and not twice until it is published.
 *
 * The sessions change first: a run that stops before the objects are deleted leaves staged copies nothing reads, which
 * go with the draft's other staging (section 9.3), where the other order would leave sessions without their files.
 * Returns how many files were let go.
 */
export async function releaseStaging(
  runner: JobRunner,
  job: ClaimedJob,
  input: { generation: number; files: readonly { path: string; sha256: string }[] },
): Promise<number> {
  const { STAGING, DB } = runner.env;
  if (STAGING === undefined) return 0;
  const { results } = await DB.prepare(
    `select s.id as id, s.r2_key as r2_key, i.path as path
     from upload_inventory i join upload_sessions s on s.id = i.session_id
     where i.draft_id = ?1 and i.generation = ?2 and s.state = 'completed' and s.source = 'staging'`,
  )
    .bind(job.draft_id, input.generation)
    .all<Row<'upload_sessions', 'id' | 'r2_key'> & Row<'upload_inventory', 'path'>>();
  const sha256Of = new Map(input.files.map((file) => [file.path, file.sha256]));
  // A file the preparation did not store keeps its staged copy.
  const stored = results.flatMap((row) => {
    const sha256 = sha256Of.get(row.path);
    return sha256 === undefined ? [] : [{ id: row.id, key: row.r2_key, sha256 }];
  });
  for (let start = 0; start < stored.length; start += CHUNK) {
    const chunk = stored.slice(start, start + CHUNK);
    // The unary `+` keeps D1's planner from walking every completed session by `state` and matching each against the
    // chunk (seconds on a large table, enough to overload the database); it looks each session up by its ID instead.
    await DB.prepare(
      `update upload_sessions set source = 'blob', sha256 = json_extract(j.value, '$[1]')
       from json_each(?1) as j
       where upload_sessions.id = json_extract(j.value, '$[0]')
         and +upload_sessions.state = 'completed' and +upload_sessions.source = 'staging'`,
    )
      .bind(JSON.stringify(chunk.map(({ id, sha256 }) => [id, sha256])))
      .run();
    await STAGING.delete(chunk.map(({ key }) => key));
  }
  return stored.length;
}
