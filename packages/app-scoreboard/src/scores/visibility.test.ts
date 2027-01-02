import { describe, expect, test } from 'vite-plus/test';
import { canSeeScore } from './visibility.ts';

describe('canSeeScore', () => {
  const shown = { moderated: false, withheld: false };

  test('a shown play is anyone’s to see, a hidden one only its player’s', () => {
    expect(canSeeScore({ userId: 'u1', hidden: false, ...shown }, undefined)).toBe(true);
    expect(canSeeScore({ userId: 'u1', hidden: false, ...shown }, 'u2')).toBe(true);
    expect(canSeeScore({ userId: 'u1', hidden: true, ...shown }, 'u1')).toBe(true);
    expect(canSeeScore({ userId: 'u1', hidden: true, ...shown }, 'u2')).toBe(false);
    expect(canSeeScore({ userId: 'u1', hidden: true, ...shown }, undefined)).toBe(false);
  });

  test('a moderator also sees what moderation hid, but not what the player alone hid', () => {
    const hidden = { userId: 'u1', hidden: true };
    expect(canSeeScore({ ...hidden, moderated: true, withheld: false }, 'm', true)).toBe(true);
    expect(canSeeScore({ ...hidden, moderated: false, withheld: true }, 'm', true)).toBe(true);
    expect(canSeeScore({ ...hidden, ...shown }, 'm', true)).toBe(false);
    expect(canSeeScore({ ...hidden, moderated: true, withheld: true }, 'u2')).toBe(false);
  });
});
