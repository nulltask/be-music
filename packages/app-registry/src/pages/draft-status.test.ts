import { describe, test, expect } from 'vite-plus/test';
import { pageText } from './text.ts';
import { preparationHint } from './job-progress.ts';
import { bpmLabel, draftFormError, keysLabel, lengthLabel, progressSteps, showsFileSection } from './draft-pages.ts';
describe('the chart list labels', () => {
  test('show a mode as its keys, a tempo as one number or its range, and a length as minutes', () => {
    expect([
      keysLabel('7'),
      keysLabel('14'),
      keysLabel('9-pms'),
      keysLabel('generic-6'),
      keysLabel('keyboard'),
    ]).toEqual(['7KEY', '14KEY', '9KEY', '6KEY', 'keyboard']);
    const stats = { notes: 1, durationSeconds: 1 };
    expect(bpmLabel({ bpm: 150 })).toBe('150');
    expect(
      bpmLabel({
        bpm: 150,
        stats: { ...stats, bpmMin: 150, bpmMax: 150, noteCountAlgorithm: 'be-music-unconditional-v0' },
      }),
    ).toBe('150');
    expect(
      bpmLabel({
        bpm: 150,
        stats: { ...stats, bpmMin: 75, bpmMax: 300.456, noteCountAlgorithm: 'be-music-unconditional-v0' },
      }),
    ).toBe('75–300.46');
    expect([lengthLabel(0), lengthLabel(59.6), lengthLabel(125)]).toEqual(['0:00', '1:00', '2:05']);
  });
});

describe('progressSteps', () => {
  test('place a draft on its way from the upload to a release that can be tried', () => {
    expect(progressSteps('UPLOADING')).toEqual({
      upload: 'current',
      scan: 'waiting',
      prepare: 'waiting',
      ready: 'waiting',
    });
    expect(progressSteps('SCANNING')).toEqual({
      upload: 'done',
      scan: 'current',
      prepare: 'waiting',
      ready: 'waiting',
    });
    expect(progressSteps('NEEDS_FIX').scan).toBe('failed');
    expect(progressSteps('PREPARING')).toEqual({ upload: 'done', scan: 'done', prepare: 'current', ready: 'waiting' });
    expect(progressSteps('READY')).toEqual({ upload: 'done', scan: 'done', prepare: 'done', ready: 'current' });
    expect(progressSteps('PUBLISHED').ready).toBe('done');
    expect(progressSteps('FAILED')).toEqual({
      upload: 'waiting',
      scan: 'waiting',
      prepare: 'waiting',
      ready: 'waiting',
    });
  });
});

describe('draftFormError', () => {
  test('tells a changed draft, changed terms and a locked state apart', () => {
    expect(draftFormError({ code: 'generation-mismatch' })).toEqual({ kind: 'stale', fields: [] });
    expect(draftFormError({ code: 'terms-changed' })).toEqual({ kind: 'terms-changed', fields: [] });
    expect(draftFormError({ code: 'invalid-state' })).toEqual({ kind: 'locked', fields: [] });
    expect(draftFormError({ code: 'intake-paused' })).toEqual({ kind: 'other', fields: [] });
  });

  test('names the form fields an invalid body points at, once each', () => {
    expect(
      draftFormError({
        code: 'invalid-body',
        issues: [
          { path: 'rights.licenseURL', message: 'Invalid URL' },
          { path: 'track.title', message: 'Too long' },
          { path: 'rights.licenseURL', message: 'Not https' },
        ],
      }),
    ).toEqual({ kind: 'invalid', fields: ['licenseURL', 'title'] });
    expect(draftFormError({ code: 'invalid-body', issues: [] })).toEqual({ kind: 'other', fields: [] });
  });

  test('explains the main BMS an add-on chart needs', () => {
    const issues = [{ path: 'sourceURL', message: 'An add-on chart needs the URL of the main BMS.' }];
    expect(draftFormError({ code: 'invalid-body', issues })).toEqual({ kind: 'addon-source', fields: ['sourceURL'] });
    expect(draftFormError({ code: 'invalid-body', issues: [{ path: 'sourceURL', message: 'Invalid URL' }] })).toEqual({
      kind: 'invalid',
      fields: ['sourceURL'],
    });
  });
});

describe('showsFileSection', () => {
  test('shows the files before the upload is done and when a scan sends them back', () => {
    for (const state of ['DRAFT', 'UPLOADING', 'NEEDS_FIX'] as const) expect(showsFileSection(state)).toBe(true);
  });

  test('gives way to the problems at the top of the page', () => {
    expect(
      showsFileSection('NEEDS_FIX', { kind: 'blocked', errors: [], silent: [], charts: 0, acceptable: false }),
    ).toBe(false);
  });

  test('hides the files once they are uploaded', () => {
    for (const state of ['UPLOADED', 'SCANNING', 'SCANNED', 'PREPARING', 'READY', 'FAILED', 'CANCELLED'] as const) {
      expect(showsFileSection(state)).toBe(false);
    }
    expect(showsFileSection('PUBLISHED')).toBe(false);
    expect(showsFileSection('YANKED')).toBe(false);
  });
});

test('preparation explains who confirms visibility in both languages', () => {
  for (const locale of ['ja', 'en'] as const) {
    const t = pageText(locale);
    expect(preparationHint(t, { mayPublish: false })).toBe(t.prepare.team);
    expect(preparationHint(t, { mayPublish: true })).toBe(t.prepare.manual);
    expect(preparationHint(t, { mayPublish: false, autoPublication: 'pending' })).toBe(t.prepare.automatic);
    expect(preparationHint(t, { autoPublication: 'blocked' })).toBe(t.settings.publishBlocked);
  }
});
