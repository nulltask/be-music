import {
  DEFAULT_PLAY_OPTIONS,
  resolveGameplayLayout,
  wideStage,
  type BeMusicDOMGameplayFrame,
} from '@be-music/player-skin-sdk';
import { parseBMS } from '@be-music/chart-parser';
import { createPlayState, skinPlayState } from '@be-music/player-scene-model';
import { afterEach, expect, test } from 'vite-plus/test';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

function frame(parts: object = {}): BeMusicDOMGameplayFrame {
  return {
    layout: resolveGameplayLayout({ laneChannels: ['16', '11', '12', '13', '14', '15', '18', '19'] }, wideStage),
    chart: { title: 'Song', artist: 'Artist', playLevel: 12, totalNotes: 500, chart: parseBMS('#TITLE Song') },
    state: {
      ...skinPlayState(createPlayState({ totalSeconds: 120, gauge: 80 })),
      cleared: true,
      exScore: 600,
      combo: 40,
      maxCombo: 90,
    },
    runtime: { perfect: 200, great: 100, good: 3, bad: 2, poor: 1, fast: 9, slow: 7, playVariant: '7', rank: 'A' },
    playOptions: DEFAULT_PLAY_OPTIONS,
    emptyPoor: 4,
    seconds: 30,
    bpm: 150,
    progress: 1,
    stage: 'playing',
    autoPlay: true,
    replay: false,
    seekable: true,
    settings: {},
    effects: 'full',
    ...parts,
  } as unknown as BeMusicDOMGameplayFrame;
}

async function mount(initial = frame()) {
  const hud = document.createElement('be-music-preview-hud');
  hud.frame = initial;
  hud.volume = 0.5;
  document.body.append(hud);
  await hud.updateComplete;
  const root = hud.shadowRoot!;
  const events: string[] = [];
  for (const name of ['pause-request', 'quit-request']) hud.addEventListener(name, () => events.push(name));
  return { hud, root, events, part: (name: string) => root.querySelector<HTMLElement>(`[part=${name}]`) };
}

afterEach(() => document.body.replaceChildren());

test('shows the chart’s facts, the score rate and every judgment count', async () => {
  const { root } = await mount();
  const info = root.querySelector('.info')!;
  expect(info.querySelector('h2')!.textContent).toBe('Song');
  expect(info.textContent).toContain('7 KEY · Lv. 12 · BPM 150');
  expect(info.textContent!.replace(/\s+/g, ' ')).toContain('EX SCORE 600 · A · 60.00% · Combo 40 / 90');
  expect(
    [...root.querySelectorAll('.judgments div')].map((row) => [
      row.querySelector('dt')!.textContent,
      row.querySelector('dd')!.textContent,
    ]),
  ).toEqual([
    ['PG', '200'],
    ['GR', '100'],
    ['GD', '3'],
    ['BD', '2'],
    ['PR', '5'],
    ['FAST', '9'],
    ['SLOW', '7'],
  ]);
});

test('hands the clock and the host’s volume to the video controls', async () => {
  const { root } = await mount();
  const controls = root.querySelector('be-music-playback-controls')!;
  expect(controls.data).toEqual({
    currentSeconds: 30,
    durationSeconds: 120,
    playing: true,
    seekable: true,
    volume: 0.5,
    muted: false,
    fullscreen: false,
  });
});

test('pauses on a stage click and offers play and back while paused', async () => {
  const { hud, events, part } = await mount();
  expect(part('stage-hit')!.getAttribute('aria-label')).toBe('Pause');
  expect(part('resume')).toBeNull();
  part('stage-hit')!.click();
  hud.frame = frame({ stage: 'paused' });
  await hud.updateComplete;
  expect(part('stage-hit')!.getAttribute('aria-label')).toBe('Play');
  part('resume')!.click();
  part('back')!.click();
  expect(events).toEqual(['pause-request', 'pause-request', 'quit-request']);
});

test('shows the loaded share while the play loads, and only then', async () => {
  const { hud, part } = await mount(frame({ stage: 'loading', progress: 0.424 }));
  expect(part('buffering')!.getAttribute('aria-valuenow')).toBe('42');
  expect(part('buffering')!.textContent!.trim()).toBe('Loading 42%');
  for (const stage of ['intro', 'playing', 'paused', 'ending']) {
    hud.frame = frame({ stage });
    await hud.updateComplete;
    expect(part('buffering')).toBeNull();
  }
});

test('takes no stage clicks while the viewer plays', async () => {
  const { hud, part } = await mount();
  hud.stageTapPauses = false;
  await hud.updateComplete;
  expect(part('stage-hit')).toBeNull();
});

test('names the course and its stage, or its length before it starts', async () => {
  const stages = [{}, {}, {}];
  const { hud, part } = await mount(frame({ course: { title: 'Dan', stageIndex: 0, stages } }));
  expect(part('course')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Dan · Stage 1 / 3');
  hud.frame = frame({ course: { title: 'Dan', stages } });
  await hud.updateComplete;
  expect(part('course')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Dan · 3 stages');
});

test('reflects hidden controls for the host’s stylesheet', async () => {
  const { hud } = await mount();
  hud.controlsHidden = true;
  await hud.updateComplete;
  expect(hud.hasAttribute('controls-hidden')).toBe(true);
});

test('hands the host’s AUTO mode to the video controls', async () => {
  const { hud, root } = await mount();
  const controls = root.querySelector('be-music-playback-controls')!;
  expect(controls.data).not.toHaveProperty('autoPlay');
  hud.autoPlay = false;
  await hud.updateComplete;
  expect(controls.data).toMatchObject({ autoPlay: false });
});

test('hands the host’s playlist to the video controls', async () => {
  const { hud, root } = await mount();
  const controls = root.querySelector('be-music-playback-controls')!;
  expect(controls.data).not.toHaveProperty('playlist');
  hud.playlist = { heading: 'Pack', charts: [], current: 0 };
  await hud.updateComplete;
  expect(controls.data!.playlist).toBe(hud.playlist);
});

test('marks the clear threshold on the preview gauge and keeps an accessible meter', async () => {
  const { root, hud } = await mount(frame({ runtime: { playVariant: '7', clearThreshold: 80 } }));
  const panel = root.querySelector('be-music-gauge-panel')!;
  await panel.updateComplete;
  expect(panel.hasAttribute('data-preview')).toBe(true);
  expect(panel.shadowRoot!.querySelector('meter')!.value).toBe(80);
  expect(panel.shadowRoot!.querySelector<HTMLElement>('.threshold')!.style.left).toBe('80%');
  hud.frame = frame({ runtime: { playVariant: '7', gaugeSurvival: true, clearThreshold: 80 } });
  await hud.updateComplete;
  await panel.updateComplete;
  expect(panel.shadowRoot!.querySelector('.threshold')).toBeNull();
});

test('shows the double-play score at 320 CSS pixels and the judgment counts at 480', async () => {
  const { hud, root } = await mount(frame({ runtime: { playVariant: '14' } }));
  const visible = (selector: string) => getComputedStyle(root.querySelector(selector)!).display !== 'none';
  hud.style.width = '569px';
  for (const height of [199, 319, 320, 479, 480, 556]) {
    hud.style.height = height + 'px';
    expect(visible('.score')).toBe(height >= 320);
    expect(visible('be-music-gauge-panel')).toBe(height >= 320);
    expect(visible('.judgments')).toBe(height >= 480);
  }
});

test('keeps the BPM visible below the 48 KEY monitor in a phone-sized iframe', async () => {
  const initial = frame({ runtime: { playVariant: '48' } });
  const { hud, root } = await mount({
    ...initial,
    layout: {
      ...initial.layout,
      stage: { width: 859, height: 480 },
      playfield: { ...initial.layout.playfield, right: 584, judgementY: 330 },
      bga: { x: 620, y: 16, w: 207, h: 207 },
    },
  });
  hud.style.width = '356px';
  hud.style.height = '199px';
  const info = root.querySelector<HTMLElement>('.info')!;
  const facts = info.querySelector<HTMLElement>('.facts')!;
  expect(info.hasAttribute('data-keyboard')).toBe(true);
  expect(facts.textContent).toContain('48 KEY · Lv. 12 · BPM 150');
  expect(facts.scrollWidth).toBeLessThanOrEqual(facts.clientWidth);
  expect(info.scrollHeight).toBeLessThanOrEqual(info.clientHeight);
  expect(getComputedStyle(info.querySelector('.score')!).display).toBe('none');
});
