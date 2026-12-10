import { describe, expect, test } from 'vite-plus/test';
import { registrationNeeded, type DraftPageInput } from './draft-pages.ts';

/** A ready, prepared draft that someone who may publish has yet to send, with the job given. */
const readyDraft = (job: { state: string } | null) =>
  ({
    draft: {
      state: 'READY',
      generation: 2,
      rights: { declaration: { role: 'author' }, missingUses: [] },
      config: { rights: { webPlayback: true } },
    },
    job: job === null ? null : { id: 'job', generation: 2, ...job },
    prepared: { charts: 1, blobs: 1, excludedCharts: [] },
    release: null,
    mayPublish: true,
  }) as unknown as DraftPageInput;

describe('registrationNeeded', () => {
  test('opens the registration once a prepared draft waits to be published', () => {
    expect(registrationNeeded(readyDraft(null))).toBe(true);
    expect(registrationNeeded(readyDraft({ state: 'succeeded' }))).toBe(true);
  });

  test('waits while a job runs, since the page updates itself meanwhile', () => {
    expect(registrationNeeded(readyDraft({ state: 'running' }))).toBe(false);
    expect(registrationNeeded(readyDraft({ state: 'queued' }))).toBe(false);
  });
});
