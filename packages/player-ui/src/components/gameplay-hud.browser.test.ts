import {
  DEFAULT_PLAY_OPTIONS,
  cabinetStage,
  resolveGameplayLayout,
  tallStage,
  wideStage,
  type BeMusicDOMGameplayFrame,
  type BeMusicStage,
} from '@be-music/player-skin-sdk';
import { parseBMS } from '@be-music/chart-parser';
import { createPlayState, skinPlayState } from '@be-music/player-scene-model';
import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

const SP7 = ['16', '11', '12', '13', '14', '15', '18', '19'];

function frame(stage: BeMusicStage = wideStage, parts: object = {}): BeMusicDOMGameplayFrame {
  return {
    layout: resolveGameplayLayout({ laneChannels: SP7, playVariant: '7' }, stage),
    chart: {
      title: 'Song',
      artist: 'Artist',
      genre: 'TRANCE',
      playLevel: 12,
      totalNotes: 500,
      chartPath: 'a/b.bms',
      chart: parseBMS('#TITLE Song'),
    },
    state: {
      ...skinPlayState(createPlayState({ totalSeconds: 120, gauge: 80 })),
      cleared: true,
      exScore: 600,
      combo: 40,
      maxCombo: 90,
    },
    runtime: { perfect: 200, great: 100, good: 3, bad: 2, poor: 1, playVariant: '7', rank: 'A' },
    playOptions: DEFAULT_PLAY_OPTIONS,
    emptyPoor: 0,
    seconds: 30.4,
    bpm: 149.6,
    progress: 1,
    stage: 'playing',
    autoPlay: false,
    replay: false,
    seekable: false,
    settings: {},
    effects: 'full',
    ...parts,
  } as unknown as BeMusicDOMGameplayFrame;
}

async function mount(initial: BeMusicDOMGameplayFrame, cabinet = false) {
  const hud = document.createElement('be-music-gameplay-hud');
  hud.cabinet = cabinet;
  hud.frame = initial;
  document.body.append(hud);
  await hud.updateComplete;
  const root = hud.shadowRoot!;
  const events: string[] = [];
  for (const name of ['pause-request', 'retry-request', 'quit-request'])
    hud.addEventListener(name, () => events.push(name));
  const button = (name: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent!.trim() === name)!;
  return { hud, root, events, button };
}

afterEach(() => document.body.replaceChildren());

test('lays the play’s figures and the chart beside the lanes', async () => {
  const { root } = await mount(frame());
  const heading = root.querySelector('.hud-heading')!;
  expect(heading.querySelector('.eyebrow')!.textContent).toBe('Live');
  expect(heading.querySelector('h2')!.textContent).toBe('Song');
  expect(heading.textContent).toContain('TRANCE · 7 KEY · Lv. 12');
  expect([...root.querySelectorAll('.hud-live dd')].map((value) => value.textContent!.trim())).toEqual([
    '40',
    '150',
    '30 / 120 s',
  ]);
  expect(root.querySelector('progress')!.value).toBeCloseTo(30.4 / 120);
  expect(root.querySelector('.hud-extra')!.textContent).toContain('Single chart');
  expect(root.querySelector('[role=status]')).toBeNull();
});

test('names the kind of play and its loading progress', async () => {
  const replay = await mount(frame(wideStage, { replay: true, autoPlay: true, stage: 'loading', progress: 0.42 }));
  expect(replay.root.querySelector('.eyebrow')!.textContent).toBe('Replay');
  expect(replay.root.querySelector('.hud-heading .muted')!.textContent).toBe('Loading 42%');
  replay.hud.frame = frame(wideStage, { autoPlay: true, bpm: undefined });
  await replay.hud.updateComplete;
  expect(replay.root.querySelector('.eyebrow')!.textContent).toBe('Auto play');
  expect(replay.root.querySelectorAll('.hud-live dd')[1]!.textContent).toBe('—');
});

test('asks to pause, retry and quit, and shows a paused play', async () => {
  const { hud, root, events, button } = await mount(frame());
  button('Pause').click();
  button('Retry').click();
  button('Back').click();
  expect(events).toEqual(['pause-request', 'retry-request', 'quit-request']);
  hud.frame = frame(wideStage, { stage: 'paused' });
  await hud.updateComplete;
  expect(button('Resume')).toBeDefined();
  expect(root.querySelector('[role=status]')!.textContent).toBe('Paused');
});

test('keeps retry and back in a menu on a tall stage', async () => {
  const { root, events, button } = await mount(frame(tallStage));
  expect(root.querySelector('.actions')!.classList).toContain('portrait-actions');
  expect(root.querySelector('.play-menu summary')!.textContent).toBe('Menu');
  button('Retry').click();
  expect(events).toEqual(['retry-request']);
});

test('shows the 2P player’s score and gauge in a two-player play', async () => {
  const second = {
    score: 1,
    exScore: 40,
    exScoreMax: 100,
    combo: 3,
    maxCombo: 9,
    perfect: 15,
    great: 10,
    good: 2,
    bad: 1,
    poor: 2,
    gauge: 82,
  };
  const value = frame(wideStage, { runtime: { ...frame().runtime, secondPlayer: second } });
  const { root, hud } = await mount({ ...value, state2P: value.state });
  expect(root.querySelector('[part=second-player] .eyebrow')!.textContent).toBe('2P');
  expect(root.querySelectorAll('be-music-judgment-table')).toHaveLength(2);
  // A ghost names the 2P player, as a rival ghost names its rival.
  hud.frame = {
    ...value,
    state2P: value.state,
    runtime: { ...value.runtime, secondPlayer: { ...second, name: 'Rival One' } },
  };
  await hud.updateComplete;
  expect(root.querySelector('[part=second-player] .eyebrow')!.textContent).toBe('Rival One');
  hud.frame = { ...value, runtime: { ...value.runtime, hidesJudgeCounts: true } };
  await hud.updateComplete;
  expect(root.querySelectorAll('be-music-judgment-table')).toHaveLength(0);
});

test('names the course stage being played', async () => {
  const course = { title: 'Dan', stageIndex: 1, stages: [{}, {}, {}, {}] };
  const { root } = await mount(frame(wideStage, { course }));
  expect(root.querySelector('.hud-heading')!.textContent).toContain('Dan · Stage 2/4');
});

test('arranges a landscape play as the cabinet, with the details behind Info', async () => {
  const { root, button } = await mount(frame(cabinetStage), true);
  expect(root.querySelector('.hud-heading')).toBeNull();
  expect(root.querySelector('.hud-extra')).toBeNull();
  const info = button('Info');
  expect(info.getAttribute('aria-expanded')).toBe('false');
  info.click();
  await (root.host as HTMLElementTagNameMap['be-music-gameplay-hud']).updateComplete;
  expect(button('Info').getAttribute('aria-expanded')).toBe('true');
  expect(root.querySelector('.hud-extra')).not.toBeNull();
});

test.each([
  [1280, 720],
  [1920, 1080],
])('keeps every button of the 48 KEY stage band whole and within reach at %i x %i', async (width, height) => {
  const side = (prefix: string) => Array.from('123456789ABCDEFGHIJKLMNOPQ', (lane) => `${prefix}${lane}`);
  const layout = resolveGameplayLayout({ laneChannels: [...side('1'), ...side('2')], playVariant: '48' }, cabinetStage);
  // AUTO PLAY is the longest label, and Resume longer than Pause.
  const parts = { layout, autoPlay: true };
  const { hud, root, events, button } = await mount(frame(cabinetStage, parts), true);
  // The band is in the stage's top right corner: keep that corner in the window, which may be smaller than the stage.
  hud.style.cssText = `position:fixed;inset:0 0 auto auto;width:${width}px;height:${height}px`;
  for (const [stage, names] of [
    ['playing', ['Pause', 'Retry', 'Back', 'Info']],
    ['paused', ['Resume', 'Retry', 'Back', 'Info']],
  ] as const) {
    hud.frame = frame(cabinetStage, { ...parts, stage });
    await hud.updateComplete;
    const band = root.querySelector('[part=stage]')!;
    const bounds = band.getBoundingClientRect();
    const label = band.querySelector('.eyebrow')!;
    const text = document.createRange();
    text.selectNodeContents(label);
    expect(text.getBoundingClientRect().width).toBeLessThanOrEqual(label.getBoundingClientRect().width);
    let left = label.getBoundingClientRect().right;
    expect([...band.querySelectorAll('button')].map((each) => each.textContent!.trim())).toEqual(names);
    for (const name of names) {
      const each = button(name);
      const rect = each.getBoundingClientRect();
      expect(each.scrollWidth, name).toBeLessThanOrEqual(each.clientWidth);
      expect(rect.left, name).toBeGreaterThanOrEqual(left);
      expect(rect.right, name).toBeLessThan(bounds.right);
      expect(rect.top, name).toBeGreaterThan(bounds.top);
      expect(rect.bottom, name).toBeLessThan(bounds.bottom);
      for (const x of [rect.left + 2, rect.right - 2])
        expect(root.elementFromPoint(x, rect.top + rect.height / 2), name).toBe(each);
      left = rect.right;
    }
  }
  button('Back').click();
  expect(events).toEqual(['quit-request']);
  button('Info').click();
  await hud.updateComplete;
  expect(root.querySelector('[part=details]')).not.toBeNull();
});

test('keeps the stage name and the full-size buttons in a band with room for them', async () => {
  const { hud, root } = await mount(frame(cabinetStage), true);
  hud.style.cssText = 'width:1280px;height:720px';
  const band = root.querySelector('[part=stage]')!;
  expect(band.hasAttribute('data-narrow')).toBe(false);
  expect(band.querySelector('strong')!.getBoundingClientRect().width).toBeGreaterThan(0);
});

test("draws round keys in the buttons' colours under the 9 KEY lanes, and square ones under the others", async () => {
  const laneChannels = ['11', '12', '13', '14', '15', '22', '23', '24', '25'];
  const nine = frame(cabinetStage, {
    layout: resolveGameplayLayout({ laneChannels, playVariant: '9' }, cabinetStage),
    runtime: { playVariant: '9', keyBeams: { '15': 1 } },
  });
  const { root } = await mount(nine, true);
  const keys = [...root.querySelectorAll<HTMLElement>('.key')];
  expect(keys.map((key) => key.dataset.button)).toEqual([
    'white',
    'yellow',
    'green',
    'blue',
    'red',
    'blue',
    'green',
    'yellow',
    'white',
  ]);
  for (const key of keys) {
    const { backgroundColor, backgroundImage } = getComputedStyle(key);
    expect(backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(backgroundImage).toContain('radial-gradient');
  }
  expect(getComputedStyle(keys[4]!).backgroundImage).toContain('rgb(255, 82, 82)');
  expect(keys.map((key) => getComputedStyle(key).opacity === '1')).toEqual(laneChannels.map((lane) => lane === '15'));

  const seven = await mount(frame(cabinetStage), true);
  for (const key of seven.root.querySelectorAll<HTMLElement>('.key')) {
    expect(key.dataset.button).toBeUndefined();
    expect(getComputedStyle(key).backgroundImage).toBe('none');
  }
});

test('keeps the column on a tall stage even as a cabinet', async () => {
  const { root } = await mount(frame(tallStage), true);
  expect(root.querySelector('.hud-heading')).not.toBeNull();
});
