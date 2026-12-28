import { loadLR2SkinFromSourceFiles, type LoadLR2SkinOptions } from '@be-music/skin-lr2';
import { Texture, TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { LR2Kit } from '../../host/family-kit.ts';
import type { PixiSceneHost } from '../../host/scene-host.ts';
import { LR2DecideView } from './decide-view.ts';
import { LR2ResultView } from './result-view.ts';
import { LR2SelectView } from './select-view.ts';

/** The glyph sheets the views decoded, in order, and what holds their loads back. */
const fontLoads = vi.hoisted(() => ({
  sheets: [] as { readonly destroyed: boolean }[],
  gate: Promise.resolve() as Promise<void>,
}));

vi.mock('../../skin/lr2/font-loader.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../skin/lr2/font-loader.ts')>()),
  loadSkinBitmapFonts: vi.fn(async () => {
    await fontLoads.gate;
    const sheet = new Texture({ source: new TextureSource({ width: 8, height: 8 }) });
    fontLoads.sheets.push(sheet);
    const font = { baseSize: 8, spacing: 0, images: new Map(), glyphs: new Map() };
    return new Map([[0, { font, textures: new Map([[0, sheet]]) }]]);
  }),
}));

const listeners = { addEventListener() {}, removeEventListener() {}, style: {} };

const host = {
  app: {
    canvas: listeners,
    screen: { width: 640, height: 480 },
    renderer: { resolution: 1 },
    stage: {},
    // Frames keep coming after a screen is left, so a staggered release goes on.
    ticker: {
      timers: new Map<() => void, ReturnType<typeof setInterval>>(),
      add(callback: () => void) {
        this.timers.set(callback, setInterval(callback, 0));
      },
      remove(callback: () => void) {
        clearInterval(this.timers.get(callback));
        this.timers.delete(callback);
      },
    },
  },
  isDisposed: () => false,
  setStageOrientation() {},
} as unknown as PixiSceneHost;

/** A skin of `kind` with one `#LR2FONT`. */
function kitOf(kind: LoadLR2SkinOptions['kind'], type: number): LR2Kit {
  const encoder = new TextEncoder();
  const skin = loadLR2SkinFromSourceFiles(
    new Map([
      [
        'skin/a.lr2skin',
        encoder.encode([`#INFORMATION,${type},s,a`, '#ENDOFHEADER', '#LR2FONT,font/a.lr2font'].join('\n')),
      ],
      ['skin/font/a.lr2font', encoder.encode('#S,8')],
    ]),
    { kind },
  )!;
  expect(skin.lr2FontPaths).toHaveLength(1);
  return { family: 'lr2', skin } as LR2Kit;
}

/** Lets font loads land and a staggered release run. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
}

function sheetsDestroyed(): boolean[] {
  return fontLoads.sheets.map((sheet) => sheet.destroyed);
}

beforeEach(() => {
  vi.stubGlobal('window', listeners);
  fontLoads.sheets.length = 0;
  fontLoads.gate = Promise.resolve();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  ['select', () => new LR2SelectView(kitOf('select', 5))],
  ['decide', () => new LR2DecideView(kitOf('decide', 6))],
  ['result', () => new LR2ResultView(kitOf('result', 7))],
] as const)('the #LR2FONT sheets of the LR2 %s view', (_name, createView) => {
  it('are freed when the view is disposed', async () => {
    const view = createView();
    view.attach(host, () => {});
    await settle();
    expect(sheetsDestroyed()).toEqual([false]);
    view.dispose();
    await settle();
    expect(sheetsDestroyed()).toEqual([true]);
  });

  it('are freed when they land after the view was disposed', async () => {
    let release = (): void => {};
    fontLoads.gate = new Promise((resolve) => {
      release = resolve;
    });
    const view = createView();
    view.attach(host, () => {});
    view.dispose();
    release();
    await settle();
    expect(sheetsDestroyed()).toEqual([true]);
  });
});

describe('the #LR2FONT sheets of an LR2 select view that takes another skin', () => {
  it('are freed, and the new skin keeps its own', async () => {
    const view = new LR2SelectView(kitOf('select', 5));
    view.attach(host, () => {});
    await settle();
    view.updateKit(kitOf('select', 5));
    await settle();
    expect(sheetsDestroyed()).toEqual([true, false]);
    view.dispose();
    await settle();
    expect(sheetsDestroyed()).toEqual([true, true]);
  });

  it('are freed when they land after the change', async () => {
    const releases: (() => void)[] = [];
    const hold = (): void => {
      fontLoads.gate = new Promise((resolve) => {
        releases.push(resolve);
      });
    };
    const view = new LR2SelectView(kitOf('select', 5));
    hold();
    view.attach(host, () => {});
    hold();
    view.updateKit(kitOf('select', 5));
    releases[0]!();
    await settle();
    expect(sheetsDestroyed()).toEqual([true]);
    releases[1]!();
    await settle();
    expect(sheetsDestroyed()).toEqual([true, false]);
    view.dispose();
  });
});
