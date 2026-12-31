import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, test } from 'vite-plus/test';
import type { PlayfieldRuntime } from '../shared/playfield/context.ts';
import { createLR2PlaySetup, isSameLR2PlaySetupSource, readLR2PlaySetupSource } from './play-setup.ts';

const note = (channel: string, endBeat?: number) => ({
  channel,
  beat: 0,
  seconds: 0,
  ...(endBeat !== undefined ? { endBeat } : {}),
});

function createPlay(overrides: object = {}): PlayfieldRuntime {
  return {
    chart: { id: 'chart' } as LibraryChart,
    chartPlayVariant: '7',
    laneChannels: ['16', '11'],
    battleSourceVariant: undefined,
    notes: [note('11')],
    timingResolver: { tempoPoints: [{}] },
    hasBGA: false,
    shownBPMRange: { minBPM: 120, maxBPM: 120, mainBPM: 120 },
    gaugeState: { effectiveTotal: 0 },
    ...overrides,
  } as unknown as PlayfieldRuntime;
}

const PLAY = createPlay();
const OPTIONS: PlayOptions = DEFAULT_PLAY_OPTIONS;
const VOLUMES = { key: 0.5, bgm: 1 };
const FRAME = { playOptions: OPTIONS, autoPlay: false, volumes: VOLUMES };
const SOURCE = readLR2PlaySetupSource(PLAY, FRAME);
const SKIN = {
  customOps: [900],
  scratchFlip: { scratchSide1P: 0, scratchSide2P: 1, flipSide: false, flipResult: true, reloadBanner: false },
};
const changed = (play: object, frame: object = {}) =>
  readLR2PlaySetupSource(createPlay({ ...PLAY, ...play }), { ...FRAME, ...frame });

describe('LR2 play setup', () => {
  test('is the same while the play hands over the same values, in new objects too', () => {
    const secondPlayer = (exScore: number) => ({ score: { exScore } });
    expect(isSameLR2PlaySetupSource(SOURCE, changed({}))).toBe(true);
    const copies = { playOptions: { ...OPTIONS }, volumes: { ...VOLUMES } };
    expect(isSameLR2PlaySetupSource(SOURCE, changed({}, copies))).toBe(true);
    const battle = changed({ secondPlayer: secondPlayer(0) });
    expect(isSameLR2PlaySetupSource(battle, changed({ secondPlayer: secondPlayer(2) }))).toBe(true);
    // Nor does what the engine says of the gauge besides its TOTAL count.
    expect(isSameLR2PlaySetupSource(SOURCE, changed({ gaugeState: { effectiveTotal: 0, current: 80 } }))).toBe(true);
  });

  test.each<[string, object, object?]>([
    ['the TOTAL', { gaugeState: { effectiveTotal: 260 } }],
    ['the notes', { notes: [note('11'), note('12')] }],
    ['the timing', { timingResolver: { tempoPoints: [{}, {}] } }],
    ['the lanes', { laneChannels: ['16', '11', '21'] }],
    ['the play variant', { chartPlayVariant: '14' }],
    ['the BPM range', { shownBPMRange: { minBPM: 60, maxBPM: 240, mainBPM: 120 } }],
    ['the BGA', { hasBGA: true }],
    ['a 2P player', { secondPlayer: {} }],
    ['the play options', {}, { playOptions: { ...OPTIONS, hiSpeed: 9 } }],
    ['a volume', {}, { volumes: { ...VOLUMES, key: 1 } }],
    ['the player', {}, { playerName: 'DJ' }],
    ['AUTO', {}, { autoPlay: true }],
  ])('is another one with %s changed', (_name, play, frame) => {
    expect(isSameLR2PlaySetupSource(SOURCE, changed(play, frame))).toBe(false);
  });

  test('keeps the volumes of its frame when the host changes them in place', () => {
    const volumes = { ...VOLUMES };
    const source = readLR2PlaySetupSource(PLAY, { ...FRAME, volumes });
    volumes.key = 0;
    expect(isSameLR2PlaySetupSource(source, SOURCE)).toBe(true);
    expect(createLR2PlaySetup(source, {}, SKIN).volumes).toEqual({ key: 0.5, bgm: 1, master: 1 });
  });

  test('is made of what its source holds', () => {
    expect(createLR2PlaySetup(readLR2PlaySetupSource(PLAY), { autoPlay: true }, SKIN)).toMatchObject({
      bpmRange: { min: 120, max: 120 },
      features: { longNote: false, bpmChange: false, bga: false },
      options: { autoPlay: true, bga: 'ON' },
      gauge: 'GROOVE',
      customOps: [900],
      flipResult: true,
    });
    const later = changed(
      { gaugeState: { effectiveTotal: 260 }, notes: [note('12', 4)], timingResolver: { tempoPoints: [{}, {}] } },
      { playerName: 'DJ' },
    );
    expect(createLR2PlaySetup(later, { autoPlay: true }, SKIN)).toMatchObject({
      gaugeTotal: 260,
      playerName: 'DJ',
      features: { longNote: true, bpmChange: true, bga: false },
      options: { autoPlay: false },
    });
    // A FREE ZONE's fixed tail is no long note.
    const zone = createLR2PlaySetup(changed({ notes: [note('17', 4)] }), {}, SKIN);
    expect(zone.features.longNote).toBe(false);
  });
});
