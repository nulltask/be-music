import { resolveChart } from '@be-music/chart-model';
import { parseBMS, parseChart } from '@be-music/chart-parser';
import { BUTTON_NOTE_LOOKS, type BeMusicButtonColor } from '@be-music/player-skin-sdk';
import { afterEach, expect, test } from 'vite-plus/test';
import { layoutChartScore } from '../chart-score/layout.ts';
import { defineBeMusicElements } from '../register.ts';

defineBeMusicElements();

async function mount() {
  const sheet = document.createElement('be-music-chart-score');
  sheet.layout = layoutChartScore(
    resolveChart(
      parseBMS(
        [
          '#BPM 120',
          '#BPM01 180',
          '#STOP01 96',
          '#WAV01 keysound.wav',
          '#00011:01',
          '#00109:01',
          '#00108:0001',
          '#00153:0001',
          '#00253:0001',
          '#00212:0001',
        ].join('\n'),
      ),
    ),
  );
  document.body.append(sheet);
  await sheet.updateComplete;
  const bar = (measure: string) => sheet.shadowRoot!.querySelector<SVGElement>(`[aria-label^="Bar ${measure},"]`)!;
  return { sheet, bar };
}

afterEach(() => document.body.replaceChildren());

test('keyboard navigation keeps its anchor and reports the selected range to the practice picker', async () => {
  const { sheet, bar } = await mount();
  const changes: unknown[] = [];
  sheet.addEventListener('bar-selection-change', (event) => changes.push((event as CustomEvent).detail));
  const type = async (measure: string, key: string, shiftKey = false) => {
    bar(measure).dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, composed: true }));
    await sheet.updateComplete;
  };

  await type('000', ' ');
  await type('000', 'ArrowRight', true);
  await type('001', 'End', true);
  await type('002', 'ArrowLeft', true);
  await type('001', 'End');
  expect(bar('002').getAttribute('tabindex')).toBe('0');
  expect(['000', '001', '002'].map((measure) => bar(measure).getAttribute('aria-pressed'))).toEqual([
    'true',
    'true',
    'false',
  ]);
  expect(changes).toEqual([
    { first: 0, last: 0, bar: 0, extend: false },
    { first: 0, last: 1, bar: 1, extend: true },
    { first: 0, last: 2, bar: 2, extend: true },
    { first: 0, last: 1, bar: 1, extend: true },
  ]);

  sheet.disabled = true;
  await sheet.updateComplete;
  await type('002', ' ');
  expect(bar('002').getAttribute('aria-pressed')).toBe('false');
  expect(changes).toHaveLength(4);
});

test('renders a hold across bars and labels BPM and STOP at the selected playback tempo', async () => {
  const { sheet, bar } = await mount();
  sheet.tempo = 2;
  sheet.previewing = { first: 1, last: 2 };
  await sheet.updateComplete;

  const root = sheet.shadowRoot!;
  expect([...root.querySelectorAll('text.tempo')].map((label) => label.textContent)).toEqual(['240', '360']);
  expect([...root.querySelectorAll('text.stop')].map((label) => label.textContent)).toEqual(['S500']);
  expect(bar('000').parentElement?.querySelectorAll('.ln-body')).toHaveLength(0);
  expect(bar('001').parentElement?.querySelectorAll('.ln-body')).toHaveLength(1);
  expect(bar('002').parentElement?.querySelectorAll('.ln-body')).toHaveLength(1);
  expect(bar('001').parentElement?.querySelectorAll('.previewing')).toHaveLength(3);
  expect(bar('002').parentElement?.querySelectorAll('.previewing')).toHaveLength(3);
  expect(bar('000').parentElement?.querySelectorAll('.previewing')).toHaveLength(0);
});

test('a mouse drag extends from the pressed bar and stops extending when released', async () => {
  const { sheet, bar } = await mount();
  const changes: unknown[] = [];
  sheet.addEventListener('bar-selection-change', (event) => changes.push((event as CustomEvent).detail));
  const point = (measure: string, type: string, pointerId: number) => {
    bar(measure).dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'mouse', bubbles: true }));
  };

  point('002', 'pointerdown', 1);
  point('000', 'pointerover', 2);
  point('001', 'pointerover', 1);
  point('001', 'pointerup', 1);
  point('000', 'pointerover', 1);
  await sheet.updateComplete;

  expect(changes).toEqual([
    { first: 2, last: 2, bar: 2, extend: false },
    { first: 1, last: 2, bar: 1, extend: true },
  ]);
  expect(['000', '001', '002'].map((measure) => bar(measure).getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
    'true',
  ]);
});

test('fills 9 KEY notes, holds and lanes with the colours of the nine buttons', async () => {
  const sheet = document.createElement('be-music-chart-score');
  sheet.layout = layoutChartScore(
    resolveChart(
      parseChart(
        [
          '#WAV01 a.wav',
          ...['11', '12', '13', '14', '15', '22', '23', '24', '25'].map((channel) => `#001${channel}:01`),
          '#00252:0101',
        ].join('\n'),
        'pms',
      ),
    ),
  );
  document.body.append(sheet);
  await sheet.updateComplete;

  const buttons: BeMusicButtonColor[] = ['white', 'yellow', 'green', 'blue', 'red', 'blue', 'green', 'yellow', 'white'];
  const rgb = (button: BeMusicButtonColor) => {
    const { face } = BUTTON_NOTE_LOOKS[button];
    return `rgb(${face >> 16}, ${(face >> 8) & 0xff}, ${face & 0xff})`;
  };
  const root = sheet.shadowRoot!;
  const fills = (selector: string) =>
    [...root.querySelectorAll(selector)].map((element) => getComputedStyle(element).fill);
  const bar = root.querySelector('[aria-label^="Bar 001,"]')!.parentElement!;
  const notes = [...bar.querySelectorAll<SVGRectElement>('rect.button')].sort(
    (left, right) => left.x.baseVal.value - right.x.baseVal.value,
  );
  expect(notes.map((note) => getComputedStyle(note).fill)).toEqual(buttons.map(rgb));
  expect(fills('.ln-body')).toEqual([rgb('yellow')]);
  // Each lane's bed carries a tint of its button: five beds for five colours, none of them the plain one.
  const beds = fills('svg:first-of-type .lane');
  expect(beds).toEqual([...beds].reverse());
  expect(new Set(beds).size).toBe(5);

  // The tinted lanes are lighter than the plain ones, so the beat lines are too.
  expect(new Set(fills('.beat-line'))).toEqual(new Set(['rgb(86, 92, 107)']));

  sheet.style.setProperty('--be-music-chart-score-button-red', 'rgb(1, 2, 3)');
  sheet.style.setProperty('--be-music-chart-score-beat-line', 'rgb(4, 5, 6)');
  expect(getComputedStyle(notes[4]!).fill).toBe('rgb(1, 2, 3)');
  expect(new Set(fills('.beat-line'))).toEqual(new Set(['rgb(4, 5, 6)']));
});

test('keeps the plain lanes and the two key colours in the other modes', async () => {
  const { sheet } = await mount();
  const root = sheet.shadowRoot!;
  expect(root.querySelectorAll('.button')).toHaveLength(0);
  const beds = [...root.querySelectorAll('.lane')].map((lane) => getComputedStyle(lane).fill);
  expect(new Set(beds)).toEqual(new Set(['rgb(13, 15, 20)']));
  const beatLines = [...root.querySelectorAll('.beat-line')].map((line) => getComputedStyle(line).fill);
  expect(new Set(beatLines)).toEqual(new Set(['rgb(38, 42, 51)']));
});
