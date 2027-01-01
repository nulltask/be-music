import { distributionPathCollisionKey, type BMSReleaseManifestV0 } from '@be-music/registry-schema';
import { auditRecord } from '../audit.ts';
import { newId, type Actor, type AppContext } from '../context.ts';
import { runChange } from '../db/change.ts';
import type { Cell, Row } from '../db/rows.ts';
import { readStoredManifest } from '../prepare/stored-manifest.ts';
import { currentManifestKey } from '../releases/manifest-path.ts';
import type { ScanReport } from '../scan/analyze.ts';
import { chartFormatOf } from '../scan/chart-format.ts';
import type { DraftRow } from './drafts.ts';
import { UPLOAD_SESSION_TTL_MS } from './uploads.ts';

/** Files one statement adds, which keeps its JSON parameter well under what D1 takes. */
const CARRY_CHUNK = 1000;

/** A file of the Release an update starts from. */
interface BaseFile {
  path: string;
  size: number;
  sha256: string;
  /** When it last changed, as its upload dated it. */
  modifiedAt: string | null;
  /** When it was uploaded; 0 when nothing tells any more, which has the browser send a file picked again. */
  uploadedAt: number;
}

/** The Release an update starts from: the latest one that is published, with the files its publisher uploaded. */
export interface UpdateBase {
  revision: number;
  files: BaseFile[];
  /** The titles of its charts, by path. */
  titles: Map<string, string>;
}

/** The files of the latest published Release of the draft's track, or `undefined` without one. */
export async function loadUpdateBase(
  c: AppContext,
  draft: Pick<DraftRow, 'distributionId'>,
): Promise<UpdateBase | undefined> {
  if (draft.distributionId === null) return undefined;
  const release = await c.env.DB.prepare(
    `select r.id, r.draft_id, r.revision, r.manifest_key, r.metadata_manifest_digest, d.add_on_release_id
     from releases r join drafts d on d.id = r.draft_id
     where r.distribution_id = ? and r.state = 'published' order by r.revision desc limit 1`,
  )
    .bind(draft.distributionId)
    .first<
      Row<'releases', 'id' | 'draft_id' | 'revision' | 'manifest_key' | 'metadata_manifest_digest'> &
        Row<'drafts', 'add_on_release_id'>
    >();
  const object = release === null ? null : await c.env.ARTIFACTS?.get(currentManifestKey(release));
  if (release === null || object === null || object === undefined) return undefined;
  const [manifest, { results }] = await Promise.all([
    readStoredManifest(object),
    c.env.DB.prepare(
      `select i.path, s.modified_at, s.created_at from upload_inventory i join upload_sessions s on s.id = i.session_id
       where i.draft_id = ?1 and i.generation = (select max(generation) from upload_inventory where draft_id = ?1)`,
    )
      .bind(release.draft_id)
      .all<Row<'upload_inventory', 'path'> & Row<'upload_sessions', 'modified_at' | 'created_at'>>(),
  ]);
  const uploads = new Map(results.map((row) => [row.path, row]));
  return {
    revision: release.revision,
    files: baseFiles(manifest, uploads, release.add_on_release_id !== null),
    titles: new Map(manifest.charts.map((chart) => [chart.sourcePath, chart.title])),
  };
}

function baseFiles(
  manifest: BMSReleaseManifestV0,
  uploads: ReadonlyMap<string, Row<'upload_sessions', 'modified_at' | 'created_at'>>,
  addOn: boolean,
): BaseFile[] {
  return manifest.sourceFiles.flatMap(({ path, size, sha256 }) => {
    const upload = uploads.get(path);
    // An add-on's manifest also lists what it borrows from the main BMS, which its author never uploaded.
    if (addOn && upload === undefined) return [];
    return [{ path, size, sha256, modifiedAt: upload?.modified_at ?? null, uploadedAt: upload?.created_at ?? 0 }];
  });
}

/**
 * Gives an update that has no files those of the latest published Release, so its author picks only what changed
 * (docs/registry-spec.md section 3.1). Each becomes a completed upload of the blob the Registry keeps for the Release,
 * as a claimed file is (section 5.1); nothing is copied. No proof is asked for: the files are the publisher's own and
 * come from the publisher's own Release. A draft that has files, or is no update, is left alone. Returns how many
 * files were carried over.
 */
export async function carryFiles(c: AppContext, actor: Actor, draft: DraftRow): Promise<number> {
  if (draft.state !== 'DRAFT') return 0;
  const base = await loadUpdateBase(c, draft);
  if (base === undefined || base.files.length === 0) return 0;
  const now = c.get('deps').now();
  const rows = base.files.map((file) => {
    const id = newId(c);
    return {
      ...file,
      id,
      pathKey: distributionPathCollisionKey(file.path),
      // Nothing is stored under this key: the column is unique and the bytes are the blob's.
      r2Key: `drafts/${draft.id}/uploads/${id}`,
    };
  });
  const before: D1PreparedStatement[] = [];
  for (let start = 0; start < rows.length; start += CARRY_CHUNK) {
    before.push(
      c.env.DB.prepare(
        // The time of the first upload stays, so the browser can tell a file that changed since from one that did not.
        `insert into upload_sessions (id, draft_id, path, path_key, r2_key, upload_id, expected_size, sha256, modified_at, source, state, created_by_account_sub, created_at, expires_at)
         select json_extract(j.value, '$.id'), ?1, json_extract(j.value, '$.path'), json_extract(j.value, '$.pathKey'),
                json_extract(j.value, '$.r2Key'), '', json_extract(j.value, '$.size'), json_extract(j.value, '$.sha256'),
                json_extract(j.value, '$.modifiedAt'), 'blob', 'completed', ?3, json_extract(j.value, '$.uploadedAt'), ?4
         from json_each(?2) j where exists (select 1 from drafts where id = ?1 and state = 'DRAFT')`,
      ).bind(draft.id, JSON.stringify(rows.slice(start, start + CARRY_CHUNK)), actor.sub, now + UPLOAD_SESSION_TTL_MS),
    );
  }
  const carried = await runChange(c.env.DB, {
    before,
    change: c.env.DB.prepare(
      `update drafts set state = 'UPLOADING', updated_at = ?2 where id = ?1 and state = 'DRAFT'`,
    ).bind(draft.id, now),
    records: [
      auditRecord(c, {
        actorSub: actor.sub,
        publisherId: draft.publisherId,
        action: 'upload.carry',
        targetId: draft.id,
        detail: { draftId: draft.id, revision: base.revision, files: rows.length },
      }),
    ],
  });
  return carried ? rows.length : 0;
}

/** What an update changes in the files of the Release it starts from. */
export interface UpdateChanges {
  /** The revision the files are compared with. */
  revision: number;
  /** The chart files before and after. */
  charts: { before: number; after: number };
  added: string[];
  replaced: string[];
  removed: string[];
  /** The removed charts whose file is at no other path either: they leave the track with the update. */
  removedCharts: { path: string; title?: string }[];
  kept: number;
}

/** A file of an update. Its hash is unknown until the scan when it was sent in parts. */
export interface UpdateFile {
  path: string;
  sha256: string | null;
}

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const chartCount = (files: readonly { path: string }[]) =>
  files.filter(({ path }) => chartFormatOf(path) !== undefined).length;

/** Compares an update's files with the Release's. A file with an unknown hash was sent again, so it counts as changed. */
export function compareUpdate(base: UpdateBase, files: readonly UpdateFile[]): UpdateChanges {
  // A name that differs only in case or normalization is the same file to the Registry.
  const key = (file: { path: string }) => distributionPathCollisionKey(file.path);
  const before = new Map(base.files.map((file) => [key(file), file.sha256]));
  const after = new Set(files.map(key));
  const hashes = new Set(files.map((file) => file.sha256));
  const added = files.filter((file) => !before.has(key(file))).map((file) => file.path);
  const replaced = files
    .filter((file) => before.has(key(file)) && before.get(key(file)) !== file.sha256)
    .map((file) => file.path);
  const removed = base.files.filter((file) => !after.has(key(file)));
  return {
    revision: base.revision,
    charts: { before: chartCount(base.files), after: chartCount(files) },
    added: added.sort(byPath),
    replaced: replaced.sort(byPath),
    removed: removed.map((file) => file.path).sort(byPath),
    removedCharts: removed
      .filter((file) => chartFormatOf(file.path) !== undefined && !hashes.has(file.sha256))
      .map(({ path }) => {
        const title = base.titles.get(path);
        return title === undefined ? { path } : { path, title };
      })
      .sort((a, b) => byPath(a.path, b.path)),
    kept: files.length - added.length - replaced.length,
  };
}

/** What the draft changes in the files of its track, or `undefined` for one that is no update. */
export async function updateChanges(
  c: AppContext,
  draft: DraftRow,
  report: ScanReport | null,
): Promise<UpdateChanges | undefined> {
  const base = await loadUpdateBase(c, draft);
  if (base === undefined) return undefined;
  const { results } = await c.env.DB.prepare(
    `select path, sha256 from upload_sessions where draft_id = ? and state <> 'aborted'`,
  )
    .bind(draft.id)
    .all<{ path: Cell<'upload_sessions', 'path'>; sha256: Cell<'upload_sessions', 'sha256'> }>();
  // While files are collected, the report there is describes the files before them.
  const scanned = new Map(draft.state === 'UPLOADING' ? [] : report?.files.map((file) => [file.path, file.sha256]));
  return compareUpdate(
    base,
    results.map((file) => ({ path: file.path, sha256: file.sha256 ?? scanned.get(file.path) ?? null })),
  );
}
