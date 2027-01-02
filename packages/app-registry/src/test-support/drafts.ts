import { DEFAULT_TERMS_VERSION } from '../drafts/rights-model.ts';
import type { createTestRegistry } from './support.ts';

export const TEST_CHART = '#TITLE Song\n#ARTIST Ann\n#WAV01 kick.wav\n#00111:01\n#00118:01';

export const WEB_ONLY = { originalDownload: false, webPlayback: true, derivatives: false, bemuseDistribution: false };
export type TestUses = typeof WEB_ONLY;

/** Steps that take a draft from creation to READY through the API, as an author would (test only). */
export function draftSteps(registry: ReturnType<typeof createTestRegistry>) {
  let keys = 0;
  const key = () => `draft-step-${(keys += 1)}`;
  const json = async (response: Response) => (await response.json()) as Record<string, any>;

  /** A scanned draft of `as` under its Artist, uploaded from `files`; optionally an update of `distributionId`. */
  async function scannedDraft(
    as: string,
    options: {
      rights?: TestUses;
      files?: Record<string, string>;
      /** When files last changed (`ModifiedAt`), by path; the others carry no time. */
      dates?: Record<string, string>;
      distributionId?: string;
      packageId?: string;
      config?: object;
      /** The Publisher to author under; the Artist of `as` by default. */
      publisherId?: string;
      /** Who the uploader declares themself toward the work; the author by default. */
      role?: 'author' | 'licensed-distributor' | 'addon-author';
    } = {},
  ) {
    const publisherId = options.publisherId ?? (await registry.artistOf(as));
    const files = options.files ?? { 'song/a.bms': TEST_CHART, 'song/kick.wav': 'RIFF' };
    const created = await registry.request('/v0/drafts', {
      method: 'POST',
      as,
      key: key(),
      json: {
        publisherId,
        ...(options.distributionId === undefined ? {} : { distributionId: options.distributionId }),
        ...(options.packageId === undefined ? {} : { packageId: options.packageId }),
        config: { rights: options.rights ?? WEB_ONLY, ...options.config },
      },
    });
    if (created.status !== 201) throw new Error(`draft: ${created.status} ${await created.text()}`);
    const draft = await json(created);
    for (const [path, text] of Object.entries(files)) {
      const bytes = new TextEncoder().encode(text);
      const session = await json(
        await registry.request(`/v0/drafts/${draft.id}/uploads`, {
          method: 'POST',
          as,
          key: key(),
          json: {
            path,
            size: bytes.length,
            ...(options.dates?.[path] === undefined ? {} : { modifiedAt: options.dates[path] }),
          },
        }),
      );
      await registry.request(`/v0/uploads/${session.id}/parts/1`, {
        method: 'PUT',
        as,
        headers: { 'content-length': String(bytes.length) },
        body: bytes,
      });
      await registry.request(`/v0/uploads/${session.id}/complete`, { method: 'POST', as, key: key() });
    }
    await registry.request(`/v0/drafts/${draft.id}/inventory/commit`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': '"1"' },
    });
    await registry.runBackground();
    const scanned = await json(await registry.request(`/v0/drafts/${draft.id}`, { as }));
    if (scanned.state !== 'SCANNED') throw new Error(`scan: ${scanned.state}`);
    return { id: draft.id as string, generation: scanned.generation as number, publisherId };
  }

  /** A READY draft: scanned, its rights declared as its settings ask, and prepared. */
  async function readyDraft(as: string, options: Parameters<typeof scannedDraft>[1] = {}) {
    const draft = await scannedDraft(as, options);
    await registry.request(`/v0/drafts/${draft.id}/rights-declarations`, {
      method: 'POST',
      as,
      key: key(),
      json: { role: options.role ?? 'author', uses: options.rights ?? WEB_ONLY, termsVersion: DEFAULT_TERMS_VERSION },
    });
    const started = await registry.request(`/v0/drafts/${draft.id}/prepare`, {
      method: 'POST',
      as,
      key: key(),
      headers: { 'if-match': `"${draft.generation}"` },
    });
    if (started.status !== 202) throw new Error(`prepare: ${started.status} ${await started.text()}`);
    await registry.runBackground();
    const ready = await json(await registry.request(`/v0/drafts/${draft.id}`, { as }));
    if (ready.state !== 'READY') throw new Error(`prepare: ${ready.state}`);
    return draft;
  }

  return { key, json, scannedDraft, readyDraft };
}

/** What a rights report names besides its details. */
export const RIGHTS_REPORT = {
  name: 'Ann Owner',
  contact: 'ann@example.com',
  work: 'The song and its keysounds',
  basis: 'I made them.',
} as const;
