import type { RegistryLibraryAPI } from '@be-music/registry-schema';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  registryChartEntries,
  registryChartFiles,
  registryChartTracks,
  registryCourses,
  registryCourseURL,
  registryOrigin,
  registryTrackURL,
} from './registry.ts';

const unused = async (): Promise<never> => {
  throw new Error('not called');
};
const binding = (methods: Partial<RegistryLibraryAPI>): RegistryLibraryAPI => ({
  subscriptions: unused,
  subscribe: unused,
  unsubscribe: unused,
  ...methods,
});

describe('registryOrigin', () => {
  it('takes the configured origin, or follows the request host', () => {
    expect(registryOrigin({ REGISTRY_ORIGIN: 'https://registry.example.workers.dev' }, 'https://x.test/')).toBe(
      'https://registry.example.workers.dev/',
    );
    expect(registryOrigin({}, 'https://scoreboard.preview.be-music.app/charts/x')).toBe(
      'https://registry.preview.be-music.app/',
    );
  });

  it('links a track and a course', () => {
    expect(registryTrackURL('https://r.test/', 'id')).toBe('https://r.test/tracks/id');
    expect(registryCourseURL('https://r.test/', 'dan 1')).toBe('https://r.test/courses/dan%201');
  });
});

describe('Registry lookups', () => {
  const track = {
    trackId: 't',
    title: 'Track',
    artist: 'Artist',
    publisher: 'Publisher',
    chartTitle: null,
    chartSubtitle: null,
  };

  it('picks the chart out of the answer', async () => {
    const env = { REGISTRY: binding({ chartTracks: async (fps) => ({ [fps[0]!]: [track] }) }) };
    expect(await registryChartTracks(env, 'bmfp0:a')).toEqual([track]);
  });

  it('answers nothing from a Registry that predates the call, or without one', async () => {
    expect(await registryChartTracks({ REGISTRY: binding({}) }, 'bmfp0:a')).toEqual([]);
    expect(await registryChartTracks({}, 'bmfp0:a')).toEqual([]);
    expect(await registryCourses({ REGISTRY: binding({}) }, 'bmcourse0:a')).toEqual([]);
  });

  it('tells charts the Registry does not list from a Registry that cannot say', async () => {
    const asked = { REGISTRY: binding({ chartEntries: async () => ({}) }) };
    expect(await registryChartEntries(asked, ['bmfp0:a'])).toEqual({ available: true, entries: {} });
    const unavailable = { available: false, entries: {} };
    expect(await registryChartEntries({ REGISTRY: binding({}) }, ['bmfp0:a'])).toEqual(unavailable);
    expect(await registryChartEntries({}, ['bmfp0:a'])).toEqual(unavailable);
    expect(await registryChartEntries({ REGISTRY: binding({ chartEntries: unused }) }, ['bmfp0:a'])).toEqual(
      unavailable,
    );
  });

  it('tells files the Registry does not know from a Registry that cannot say', async () => {
    const file = { kind: 'md5' as const, hash: 'a'.repeat(32) };
    const chartFiles = vi.fn(async () => ({}));
    expect(await registryChartFiles({ REGISTRY: binding({ chartFiles }) }, [file])).toEqual({});
    expect(chartFiles).toHaveBeenCalledWith([file]);
    expect(await registryChartFiles({ REGISTRY: binding({}) }, [file])).toBeUndefined();
    expect(await registryChartFiles({}, [file])).toBeUndefined();
    expect(await registryChartFiles({ REGISTRY: binding({ chartFiles: unused }) }, [file])).toBeUndefined();
  });

  it('passes the course fingerprint on', async () => {
    const coursesByFingerprint = vi.fn(async () => [{ slug: 's', name: 'Dan', publisher: 'P' }]);
    expect(await registryCourses({ REGISTRY: binding({ coursesByFingerprint }) }, 'bmcourse0:a')).toHaveLength(1);
    expect(coursesByFingerprint).toHaveBeenCalledWith('bmcourse0:a');
  });
});
