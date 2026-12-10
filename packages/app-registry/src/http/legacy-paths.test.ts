import { describe, expect, test } from 'vite-plus/test';
import { renamedPackagePath } from './legacy-paths.ts';

describe('renamedPackagePath', () => {
  test('moves every Compilation path to its Package path', () => {
    const id = '0190f3a4-5b6c-7d8e-9f01-23456789abcd';
    expect(renamedPackagePath('/compilations')).toBe('/packages');
    expect(renamedPackagePath(`/compilations/${id}/edit`)).toBe(`/packages/${id}/edit`);
    expect(renamedPackagePath('/registrations/compilations')).toBe('/registrations/packages');
    expect(renamedPackagePath(`/v0/compilations/${id}/publish`)).toBe(`/v0/packages/${id}/publish`);
    expect(renamedPackagePath(`/v0/catalogs/compilation/${id}`)).toBe(`/v0/catalogs/package/${id}`);
    expect(renamedPackagePath(`/bemuse/compilations/${id}/index.json`)).toBe(`/bemuse/packages/${id}/index.json`);
    expect(renamedPackagePath('/preview/compilations/token/catalog.json')).toBe('/preview/packages/token/catalog.json');
    expect(renamedPackagePath(`/v0/releases/${id}/compilation-grants/public`)).toBe(
      `/v0/releases/${id}/package-grants/public`,
    );
    expect(renamedPackagePath(`/drafts/${id}/compilation-grant`)).toBe(`/drafts/${id}/package-grant`);
  });

  test('leaves other paths alone', () => {
    expect(renamedPackagePath('/packages')).toBeUndefined();
    expect(renamedPackagePath('/tracks/compilation-ish')).toBeUndefined();
    expect(renamedPackagePath('/releases/abc/compilations/a.wav')).toBeUndefined();
    expect(renamedPackagePath('/preview/token/bemuse/compilations/a.wav')).toBeUndefined();
    expect(renamedPackagePath('/')).toBeUndefined();
  });
});
