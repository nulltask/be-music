import { describe, expect, test } from 'vite-plus/test';
import { BUILT_IN_BE_MUSIC_SKINS } from './built-in.ts';
import {
  ADDED_SKIN_FEATURES,
  DEFAULT_BPM_CHANGE_WARNING_STYLE,
  resolveBeMusicSkinFeatures,
} from './built-in-features.ts';

const warningOn = (id: string) => resolveBeMusicSkinFeatures({ id }).bpmChangeWarning;

describe('built-in skin features', () => {
  test('gives every built-in skin its own, under the id it is registered with', () => {
    expect(BUILT_IN_BE_MUSIC_SKINS.map((skin) => skin.id)).toEqual(['synesthesia', 'plain', 'native']);
    for (const skin of BUILT_IN_BE_MUSIC_SKINS) {
      expect(resolveBeMusicSkinFeatures(skin), skin.id).not.toBe(ADDED_SKIN_FEATURES);
    }
  });

  test('draws the LIFT on every built-in skin, and keeps the panels below the stage of Synesthesia alone', () => {
    const features = BUILT_IN_BE_MUSIC_SKINS.map((skin) => [skin.id, resolveBeMusicSkinFeatures(skin)] as const);
    expect(features.map(([id, { drawsLift }]) => [id, drawsLift])).toEqual([
      ['synesthesia', true],
      ['plain', true],
      ['native', true],
    ]);
    expect(features.filter(([, { selectControlsAtBottom }]) => selectControlsAtBottom).map(([id]) => id)).toEqual([
      'synesthesia',
    ]);
  });

  test('gives an added skin the defaults, whatever its id', () => {
    for (const id of ['third-party', 'toString']) {
      expect(resolveBeMusicSkinFeatures({ id }), id).toEqual({
        drawsLift: false,
        bpmChangeWarning: DEFAULT_BPM_CHANGE_WARNING_STYLE,
        selectControlsAtBottom: false,
      });
    }
  });
});

describe('built-in BPM-change warning styles', () => {
  test("draws the warning in each built-in skin's own type and colours", () => {
    expect(warningOn('plain')).toMatchObject({
      fontFamily: 'ui-sans-serif, system-ui, sans-serif',
      rising: 0x3d7bff,
      falling: 0xff4d5e,
      background: 0x1c1c21,
    });
    expect(warningOn('synesthesia')).toMatchObject({
      fontFamily: 'Orbitron, M PLUS 1p, sans-serif',
      rising: 0x46c4ff,
      falling: 0xff3d9e,
      radius: 0,
    });
    expect(warningOn('native').fontFamily).toBe('ui-sans-serif, system-ui, sans-serif');
  });

  test('keeps blue for a rising tempo and red for a falling one on every skin', () => {
    for (const { id } of BUILT_IN_BE_MUSIC_SKINS) {
      const { rising, falling } = warningOn(id);
      expect((rising & 0xff) > rising >> 16, id).toBe(true);
      expect(falling >> 16 > (falling & 0xff), id).toBe(true);
    }
  });
});
