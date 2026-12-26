import { DEFAULT_PLAY_OPTIONS, type LibraryChart, type PlayOptions } from '@be-music/player-scene-model';
import { describe, expect, it, vi } from 'vite-plus/test';
import { SILENT_AUDIO } from '../runtime/audio-analysis.ts';
import type { AudioService } from '../runtime/audio-service.ts';
import type { SelectPolicy } from '../session/select/select-policy.ts';
import { SelectSession } from '../session/select/select-session.ts';
import { makeChart, makeCollection } from '../session/select/test-support.ts';
import type { SessionKeyEvent } from '../session/session-scene.ts';
import { resolveSelectPolicy } from './select-policy.ts';

const AUDIO = {
  playBGM: vi.fn(async () => true),
  stopBGM: vi.fn(),
  playCue: vi.fn(async () => true),
  playJingle: vi.fn(async () => true),
  stopOwned: vi.fn(),
  resume: vi.fn(),
  preview: { focus: vi.fn(), playWindow: vi.fn(), prepareWindows: vi.fn(), stop: vi.fn(), playing: false },
  analyzer: { sample: () => SILENT_AUDIO },
} as unknown as AudioService;

/** The keys that open beatoraja's option panels: START, SELECT and 5. */
const PANEL_KEYS = { 1: 'KeyQ', 2: 'KeyW', 3: 'Digit5' } as const;
/** The 1P lane keys 1 to 7. */
const LANE_KEYS = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyF', 'KeyV'] as const;

/** Opens option panel `panel` on a select screen run by `policy`; `press(n)` presses the 1P key `n`. */
function openPanel(
  policy: SelectPolicy,
  panel: keyof typeof PANEL_KEYS,
  playOptions: Partial<PlayOptions> = {},
  charts: readonly LibraryChart[] = [makeChart('a', 'pack')],
) {
  const session = new SelectSession({
    library: makeCollection(charts),
    sounds: {},
    audio: AUDIO,
    now: () => 0,
    policy,
    playOptions,
    // On the folder's first chart.
    browse: { folderPath: ['pack'], cursors: [0, 0] },
    on: { start: vi.fn() },
  });
  session.enter(0);
  const down = (code: string): void => {
    const event: SessionKeyEvent = {
      type: 'down',
      code,
      key: code,
      repeat: false,
      timeStamp: 0,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    };
    session.handleKey(event);
    session.handleKey({ ...event, type: 'up' });
  };
  down(PANEL_KEYS[panel]);
  expect(session.frame(0).panel).toBe(panel);
  return {
    press: (key: number): PlayOptions => {
      down(LANE_KEYS[key - 1]!);
      return session.getPlayOptions();
    },
  };
}

/** The values option `option` takes as `key` is pressed `count` times. */
function pressed<K extends keyof PlayOptions>(
  press: (key: number) => PlayOptions,
  key: number,
  option: K,
  count: number,
): PlayOptions[K][] {
  return Array.from({ length: count }, () => press(key)[option]);
}

describe('resolveSelectPolicy', () => {
  const beatoraja = resolveSelectPolicy('beatoraja', 'beatoraja');

  it('never reaches LR2’s timing adjustments, which SILENT mutes the play with, from beatoraja’s panel 3', () => {
    // The built-in screens read beatoraja's keys too when the player picks them.
    for (const policy of [beatoraja, resolveSelectPolicy('built-in', 'beatoraja')]) {
      const { press } = openPanel(policy, 3);
      expect(pressed(press, 3, 'judgeTimingAutoAdjust', 4)).toEqual(['BEATORAJA', 'OFF', 'BEATORAJA', 'OFF']);
    }
  });

  it('turns an LR2 timing adjustment off with one press', () => {
    for (const judgeTimingAutoAdjust of ['LR2-ON', 'LR2-SILENT'] as const) {
      const { press } = openPanel(beatoraja, 3, { judgeTimingAutoAdjust });
      expect(press(3).judgeTimingAutoAdjust).toBe('OFF');
    }
  });

  it('steps the options of panel 1 in beatoraja’s choices, the DP option through its DOUBLE MIRROR', () => {
    const { press } = openPanel(beatoraja, 1);
    expect(pressed(press, 1, 'random1P', 5)).toEqual(['MIRROR', 'RANDOM', 'R-RANDOM', 'beatoraja:S-RANDOM', 'SPIRAL']);
    // Key 2 steps back.
    expect(press(2).random1P).toBe('beatoraja:S-RANDOM');
    expect(pressed(press, 7, 'random2P', 2)).toEqual(['MIRROR', 'RANDOM']);
    expect(press(6).random2P).toBe('MIRROR');
    expect(pressed(press, 3, 'gauge1P', 3)).toEqual(['HARD', 'beatoraja:EX-HARD', 'beatoraja:DEATH']);
    expect(pressed(press, 5, 'hsFix', 2)).toEqual(['STARTBPM', 'MAXBPM']);
    expect(press(4)).toMatchObject({ battleMode: 'OFF', dpFlip: true });
    expect(press(4)).toMatchObject({ battleMode: 'beatoraja:BATTLE', dpFlip: false });
    expect(press(4)).toMatchObject({ battleMode: 'BATTLE-AS', dpFlip: false });
    expect(press(4)).toMatchObject({ battleMode: 'OFF', dpFlip: false });
  });

  it('steps RANDOM through the PMS options on a PMS chart', () => {
    const pms = makeChart('p', 'pack', {
      modeHint: '9k',
      channels: ['11', '12', '13', '14', '15', '22', '23', '24', '25'],
    });
    const { press } = openPanel(beatoraja, 1, { random1P: 'H-RANDOM' }, [pms]);
    expect(press(1).random1P).toBe('beatoraja:CONVERGE');
  });

  it('switches the options beatoraja has no button for, and goes by 1 ms', () => {
    expect(openPanel(beatoraja, 2).press(1).customJudge).toBe(!DEFAULT_PLAY_OPTIONS.customJudge);
    const { press } = openPanel(beatoraja, 3);
    expect(press(7).judgeTimingMs).toBe(DEFAULT_PLAY_OPTIONS.judgeTimingMs + 1);
    expect(press(6).noteDurationMs).toBe(DEFAULT_PLAY_OPTIONS.noteDurationMs + 1);
  });

  it('leaves LR2’s option panel its own choices', () => {
    expect(resolveSelectPolicy('lr2', 'lr2').stepPanelOption).toBeUndefined();
    expect(resolveSelectPolicy('built-in', 'lr2').stepPanelOption).toBeUndefined();
    expect(resolveSelectPolicy('lr2', 'lr2').listCycles).toBeUndefined();
  });
});
