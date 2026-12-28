import { describe, expect, test } from 'vite-plus/test';
import { CLAIM_MIN_BYTES, claimProofPrefix } from './claim-proof.ts';

describe('claimProofPrefix', () => {
  test('is the versioned label and the draft, each on its own line', () => {
    const prefix = claimProofPrefix('01a24dce-27f0-7000-801b-000000000000');
    expect(new TextDecoder().decode(prefix)).toBe('be-music-registry-claim-v1\n01a24dce-27f0-7000-801b-000000000000\n');
  });

  test('differs from one draft to another, so a proof is good for one draft', () => {
    expect(claimProofPrefix('a')).not.toEqual(claimProofPrefix('b'));
  });

  test('leaves files under 1 KiB unclaimed', () => {
    expect(CLAIM_MIN_BYTES).toBe(1024);
  });
});
