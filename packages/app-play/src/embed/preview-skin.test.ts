import { describe, expect, it } from 'vite-plus/test';
import { resolveBeMusicStage, resolveGameplayLayout, validateBeMusicSkin } from '@be-music/player-skin-sdk';
import { createPreviewSkin, createPreviewStage, quitPreviewPlay, resolvePreviewBGARect } from './preview-skin.ts';

const chrome = {
  state: () => ({ volume: 1, muted: false, fullscreen: false }),
  subscribe: () => () => {},
  setVolume: () => {},
  toggleFullscreen: () => {},
};

describe('resolvePreviewBGARect', () => {
  it('fills the height above the video controls beside narrow lanes', () => {
    expect(resolvePreviewBGARect(184)).toEqual({ x: 208, y: 16, w: 397, h: 397 });
  });

  it('stays clear of lanes reaching past the middle', () => {
    const rect = resolvePreviewBGARect(600);
    expect(rect.x).toBeGreaterThanOrEqual(624);
    expect(rect.x + rect.w).toBeLessThanOrEqual(854 - 16);
  });
});

describe('createPreviewStage', () => {
  const SP7 = ['16', '11', '12', '13', '14', '15', '18', '19'];

  it.each([
    [640, 480],
    [1138, 480],
    [1039, 480],
  ])('keeps the lanes in the left half and the BGA right of them on a %ix%i stage', (width, height) => {
    const stage = createPreviewStage({ width, height });
    const layout = resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, stage);
    expect(layout.stage).toEqual({ width, height });
    expect(layout.playfield.right).toBeLessThanOrEqual(width / 2);
    expect(layout.playfield.judgementY).toBe(height - 97);
    expect(layout.bga!.x).toBeGreaterThanOrEqual(layout.playfield.right);
    expect(layout.bga!.x + layout.bga!.w).toBeLessThanOrEqual(width - 16);
    expect(layout.bga!.w).toBeGreaterThan(0);
  });

  it('stacks the BGA above the lanes on a tall stage of any height', () => {
    for (const height of [640, 1039]) {
      const layout = resolveGameplayLayout(
        { laneChannels: SP7, playVariant: '7' },
        createPreviewStage({ width: 480, height }),
      );
      expect(layout.orientation).toBe('portrait');
      expect(layout.bga!.y + layout.bga!.h).toBeLessThanOrEqual(layout.playfield.top);
      expect(layout.playfield.top).toBeLessThan(layout.playfield.judgementY);
      expect(layout.playfield.judgementY).toBeLessThan(height);
    }
  });

  it.each(['5', '7', '9', '10', '14'] as const)(
    'keeps %s KEY above the controls in a Registry iframe',
    (playVariant) => {
      const skin = createPreviewSkin(chrome);
      for (const height of [199, 556]) {
        const stage = resolveBeMusicStage(skin, { width: Math.round((height * 16) / 9), height }, { playVariant });
        const inset = ((stage.height - stage.playfield!.standard!.judgementY!) * height) / stage.height;
        expect(inset).toBeGreaterThanOrEqual(62);
        expect(inset).toBeLessThan(80);
        const dp = playVariant === '10' || playVariant === '14';
        const bga = stage.resolveBGARect(dp ? 403 : 227);
        expect(bga.w).toBe(bga.h);
        expect(bga.x).toBeGreaterThan(dp ? 403 : 227);
        expect(bga.y + bga.h).toBeLessThanOrEqual(stage.playfield!.standard!.judgementY!);
      }
    },
  );

  it.each(['24', '48'] as const)('reserves the right column for %s KEY in wide embeds', (playVariant) => {
    const skin = createPreviewSkin(chrome);
    for (const screen of [
      { width: 990, height: 556 },
      { width: 356, height: 199 },
    ]) {
      const stage = resolveBeMusicStage(skin, screen, { playVariant });
      const bank = (side: string) => Array.from('123456789ABCDEFGHIJKLMNOPQ', (key) => side + key);
      const laneChannels = playVariant === '24' ? bank('1') : [...bank('1'), ...bank('2')];
      const { playfield, bga } = resolveGameplayLayout({ laneChannels, playVariant }, stage);
      expect(playfield.right / stage.width).toBeCloseTo(playVariant === '24' ? 0.51 : 0.68);
      expect(bga!.x).toBeGreaterThan(playfield.right);
      expect(bga!.x + bga!.w).toBeLessThanOrEqual(stage.width - 16);
      expect(((stage.height - playfield.judgementY) * screen.height) / stage.height).toBeGreaterThanOrEqual(62);
    }
  });

  it('resizes to any size', () => {
    expect(createPreviewStage({ width: 854, height: 480 }).resize?.({ width: 640, height: 480 })).toMatchObject({
      width: 640,
      height: 480,
    });
  });
});

describe('createPreviewSkin', () => {
  it('declares a DOM playfield that draws everything the player would draw over it', () => {
    const skin = createPreviewSkin(chrome);
    expect(validateBeMusicSkin(skin)).toEqual([]);
    expect(skin.gameplay).toMatchObject({
      drawsOnDOM: true,
      drawsBGA: true,
      drawsMines: true,
      drawsInvisibleNotes: true,
      drawsLaneCover: true,
      drawsMeasureLines: true,
    });
    expect(skin.stage?.playfield?.standard?.maxRight).toBeLessThanOrEqual(427);
  });

  it('stacks the BGA above the lanes on a tall screen', () => {
    const stage = createPreviewSkin(chrome).portraitStage!;
    const layout = resolveGameplayLayout(
      { laneChannels: ['16', '11', '12', '13', '14', '15', '18', '19'], playVariant: '7' },
      stage,
    );
    expect(layout.orientation).toBe('portrait');
    expect(layout.bga!.y + layout.bga!.h).toBeLessThanOrEqual(layout.playfield.top);
    expect(layout.playfield.top).toBeLessThan(layout.playfield.judgementY);
  });
});

describe('quitPreviewPlay', () => {
  const record = () => {
    const calls: string[] = [];
    return { calls, actions: { pause: () => calls.push('pause'), quit: () => calls.push('quit') } };
  };

  it('quits a running play at once', () => {
    const { calls, actions } = record();
    quitPreviewPlay(actions, false);
    expect(calls).toEqual(['quit']);
  });

  it('resumes a paused play before quitting, so its exit fade runs', () => {
    const { calls, actions } = record();
    quitPreviewPlay(actions, true);
    expect(calls).toEqual(['pause', 'quit']);
  });
});
