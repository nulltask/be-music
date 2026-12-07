import * as v from 'valibot';
import { describe, expect, test } from 'vite-plus/test';
import { missingRightsUses, rightsDeclarationSchema } from './rights-model.ts';

const uses = { originalDownload: true, webPlayback: true, derivatives: false, bemuseDistribution: false };

describe('missingRightsUses', () => {
  test('lists the uses the settings turn on that the declaration does not grant', () => {
    expect(missingRightsUses({ uses }, { webPlayback: true, derivatives: true, bemuseDistribution: false })).toEqual([
      'derivatives',
    ]);
  });

  test('lacks every use turned on when nothing was declared', () => {
    expect(missingRightsUses(null, { webPlayback: true, originalDownload: true })).toEqual([
      'originalDownload',
      'webPlayback',
    ]);
    expect(missingRightsUses(null, undefined)).toEqual([]);
  });
});

describe('rightsDeclarationSchema', () => {
  test('asks an add-on chart author for the main package', () => {
    const input = { role: 'addon-author', uses, termsVersion: 'draft-1' };
    expect(v.safeParse(rightsDeclarationSchema, input).success).toBe(false);
    expect(v.safeParse(rightsDeclarationSchema, { ...input, sourceURL: 'https://example.com/pack' }).success).toBe(
      true,
    );
    expect(v.safeParse(rightsDeclarationSchema, { ...input, sourceURL: 'http://example.com/pack' }).success).toBe(
      false,
    );
  });

  test('needs every use answered', () => {
    const { bemuseDistribution: _, ...partial } = uses;
    expect(
      v.safeParse(rightsDeclarationSchema, { role: 'author', uses: partial, termsVersion: 'draft-1' }).success,
    ).toBe(false);
  });
});
