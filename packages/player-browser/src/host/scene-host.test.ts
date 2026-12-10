import { Container, RendererType, UPDATE_PRIORITY } from 'pixi.js';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PixiSceneHost, resolveRendererPreference, resolveRenderResolution, type PixiScene } from './scene-host.ts';

function makeScene(overrides: Partial<PixiScene> = {}): PixiScene {
  return {
    root: new Container(),
    identity: { kind: 'select', family: 'built-in' },
    enter: vi.fn(),
    exit: vi.fn(),
    dispose: vi.fn(),
    ...overrides,
  };
}

/**
 * A scene that writes each lifecycle call to `log` as `<name>.<call>`, with whether its root was on the host's stage at
 * that moment (`on` / `off`).
 */
function makeLoggedScene(
  name: string,
  host: PixiSceneHost,
  log: string[],
  overrides: Partial<PixiScene> = {},
): PixiScene {
  const root = new Container();
  const stage = (): string => (root.parent === host.app.stage ? 'on' : 'off');
  return makeScene({
    root,
    enter: vi.fn(() => {
      log.push(`${name}.enter ${stage()}`);
    }),
    exit: vi.fn(() => {
      log.push(`${name}.exit ${stage()}`);
    }),
    dispose: vi.fn(() => {
      log.push(`${name}.dispose`);
    }),
    ...overrides,
  });
}

describe('resolveRendererPreference', () => {
  it('returns "webgl" when neither the URL nor the player picks', () => {
    expect(resolveRendererPreference('')).toBe('webgl');
    expect(resolveRendererPreference('?')).toBe('webgl');
    expect(resolveRendererPreference('?other=value')).toBe('webgl');
  });

  it('follows the player pick', () => {
    expect(resolveRendererPreference('', 'webgpu')).toBe('webgpu');
    expect(resolveRendererPreference('?other=value', 'webgl')).toBe('webgl');
  });

  it('lets the exact URL forms override the pick', () => {
    expect(resolveRendererPreference('?renderer=webgpu', 'webgl')).toBe('webgpu');
    expect(resolveRendererPreference('?renderer=webgl', 'webgpu')).toBe('webgl');
  });

  it('ignores unrecognized renderer values', () => {
    // Strict allow-list: a typoed flag falls through to the pick, or the default.
    expect(resolveRendererPreference('?renderer=canvas')).toBe('webgl');
    expect(resolveRendererPreference('?renderer=WebGL', 'webgpu')).toBe('webgpu');
    expect(resolveRendererPreference('?renderer=')).toBe('webgl');
  });
});

describe('PixiSceneHost', () => {
  it('keeps texture GC sweeps out of the hot gameplay cadence', async () => {
    const host = new PixiSceneHost();
    const canvas = {
      setAttribute: vi.fn(),
      style: {} as Record<string, string>,
      tabIndex: 0,
    };
    const init = vi.spyOn(host.app, 'init').mockImplementation(async function initMock(this: typeof host.app, options) {
      (this as unknown as { renderer: { canvas: typeof canvas; type: RendererType } }).renderer = {
        canvas,
        type: RendererType.WEBGL,
      };
      expect(options).toEqual(
        expect.objectContaining({
          gcFrequency: 60_000,
          gcMaxUnusedTime: 120_000,
        }),
      );
    });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const container = { appendChild: vi.fn() } as unknown as HTMLElement;

    try {
      await host.mount(container);

      expect(init).toHaveBeenCalledTimes(1);
      // The canvas goes in with the first scene that draws on it.
      expect(container.appendChild).not.toHaveBeenCalled();
      expect(host.container).toBe(container);
    } finally {
      info.mockRestore();
      init.mockRestore();
    }
  });

  it('resizes the canvas when its container changes size without a window resize', async () => {
    const host = new PixiSceneHost();
    const canvas = { setAttribute: vi.fn(), style: {} as Record<string, string>, tabIndex: 0 };
    const init = vi.spyOn(host.app, 'init').mockImplementation(async function initMock(this: typeof host.app) {
      (this as unknown as { renderer: { canvas: typeof canvas; type: RendererType } }).renderer = {
        canvas,
        type: RendererType.WEBGL,
      };
    });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const queueResize = vi.fn();
    (host.app as unknown as { queueResize: () => void }).queueResize = queueResize;
    const observers: { callback: () => void; observed: unknown[]; disconnect: ReturnType<typeof vi.fn> }[] = [];
    class FakeResizeObserver {
      observed: unknown[] = [];
      disconnect = vi.fn();
      readonly callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
        observers.push(this);
      }
      observe(target: unknown): void {
        this.observed.push(target);
      }
    }
    const container = {
      appendChild: vi.fn(),
      ownerDocument: { defaultView: { ResizeObserver: FakeResizeObserver } },
    } as unknown as HTMLElement;
    const destroy = vi.spyOn(host.app, 'destroy').mockImplementation(() => undefined);

    try {
      await host.mount(container);
      expect(observers).toHaveLength(1);
      expect(observers[0]!.observed).toEqual([container]);
      observers[0]!.callback();
      expect(queueResize).toHaveBeenCalledTimes(1);
      host.dispose();
      expect(observers[0]!.disconnect).toHaveBeenCalledTimes(1);
    } finally {
      destroy.mockRestore();
      info.mockRestore();
      init.mockRestore();
    }
  });

  it('disposes and forgets a scene whose enter hook fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const host = new PixiSceneHost();
    const error = new Error('enter failed');
    const scene = makeScene({
      enter: vi.fn(() => {
        throw error;
      }),
    });

    try {
      await expect(host.setScene(scene)).rejects.toThrow(error);

      expect(scene.dispose).toHaveBeenCalled();
      expect(host.getCurrentScene()).toBeUndefined();
      expect(scene.root.parent).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });
});

describe('PixiSceneHost scene lifecycle', () => {
  it('keeps the canvas in the page only while the active scene draws on it, putting it back in its place', async () => {
    const host = new PixiSceneHost();
    const children: object[] = [];
    const parent = {
      insertBefore(node: object, next: object | null) {
        children.splice(next ? children.indexOf(next) : children.length, 0, node);
      },
    };
    const domLayer = { parentNode: parent };
    const canvas = {
      get parentElement() {
        return children.includes(canvas) ? parent : null;
      },
      get nextSibling() {
        return children[children.indexOf(canvas) + 1] ?? null;
      },
      remove() {
        children.splice(children.indexOf(canvas), 1);
      },
    };
    children.push(canvas, domLayer);
    const placed = (): string[] => children.map((node) => (node === canvas ? 'canvas' : 'dom'));
    Object.defineProperty(host.app, 'canvas', { value: canvas });
    // The ticker renders the stage only while the canvas is in the page (Pixi starts with it rendering).
    let rendering = true;
    const ticker = {
      add: vi.fn(() => {
        rendering = true;
      }),
      remove: vi.fn(() => {
        rendering = false;
      }),
    };
    Object.defineProperty(host.app, 'ticker', { value: ticker });
    Object.assign(host as unknown as { domParent: object }, { domParent: parent });

    await host.setScene(makeScene({ drawsOnCanvas: false }));
    expect(placed()).toEqual(['dom']);
    expect(rendering).toBe(false);
    expect(ticker.remove).toHaveBeenCalledWith(host.app.render, host.app);
    await host.setScene(makeScene({ drawsOnCanvas: false }));
    expect(placed()).toEqual(['dom']);
    expect(ticker.remove).toHaveBeenCalledTimes(1);
    await host.setScene(makeScene());
    expect(placed()).toEqual(['canvas', 'dom']);
    expect(rendering).toBe(true);
    expect(ticker.add).toHaveBeenCalledWith(host.app.render, host.app, UPDATE_PRIORITY.LOW);
    await host.setScene(undefined);
    expect(placed()).toEqual(['dom']);
    expect(rendering).toBe(false);
  });

  it('exits the previous scene and takes its root off the stage before the next one enters and goes on', async () => {
    const host = new PixiSceneHost();
    const log: string[] = [];
    const select = makeLoggedScene('select', host, log);
    const decide = makeLoggedScene('decide', host, log);

    await host.setScene(select);
    expect(host.app.stage.children).toEqual([select.root]);
    await host.setScene(decide);

    // Each scene enters off the stage (the host puts its root on once `enter` returns) and exits still on it.
    expect(log).toEqual(['select.enter off', 'select.exit on', 'decide.enter off']);
    expect(host.app.stage.children).toEqual([decide.root]);
    // A transition only exits: disposing is the owner's call.
    expect(select.dispose).not.toHaveBeenCalled();
  });

  it('keeps a scene alive across others and enters it again (the select screen across a play)', async () => {
    const host = new PixiSceneHost();
    const log: string[] = [];
    const select = makeLoggedScene('select', host, log);
    const decide = makeLoggedScene('decide', host, log);
    const play = makeLoggedScene('play', host, log);

    await host.setScene(select);
    await host.setScene(decide);
    await host.setScene(play);
    await host.setScene(select);

    expect(log).toEqual([
      'select.enter off',
      'select.exit on',
      'decide.enter off',
      'decide.exit on',
      'play.enter off',
      'play.exit on',
      'select.enter off',
    ]);
    expect(select.enter).toHaveBeenCalledTimes(2);
    expect(select.enter).toHaveBeenLastCalledWith(host);
    expect(select.exit).toHaveBeenCalledTimes(1);
    expect(select.dispose).not.toHaveBeenCalled();
    expect(host.app.stage.children).toEqual([select.root]);
    expect(host.getCurrentScene()).toBe(select);
  });

  it('clears the stage with undefined: the active scene exits and none is left', async () => {
    const host = new PixiSceneHost();
    const log: string[] = [];
    const select = makeLoggedScene('select', host, log);

    await host.setScene(select);
    await host.setScene(undefined);

    expect(log).toEqual(['select.enter off', 'select.exit on']);
    expect(host.app.stage.children).toEqual([]);
    expect(host.getCurrentScene()).toBeUndefined();
  });

  it('does nothing when the active scene is set again', async () => {
    const host = new PixiSceneHost();
    const log: string[] = [];
    const select = makeLoggedScene('select', host, log);

    await host.setScene(select);
    await host.setScene(select);

    expect(log).toEqual(['select.enter off']);
    expect(host.app.stage.children).toEqual([select.root]);
  });

  it('runs transitions one at a time in call order, waiting for an exit that resolves later', async () => {
    const host = new PixiSceneHost();
    const log: string[] = [];
    let finishExit: () => void = () => undefined;
    const slow = makeLoggedScene('slow', host, log, {
      exit: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            log.push('slow.exit started');
            finishExit = () => {
              log.push('slow.exit done');
              resolve();
            };
          }),
      ),
    });
    const decide = makeLoggedScene('decide', host, log);
    const play = makeLoggedScene('play', host, log);
    await host.setScene(slow);

    const toDecide = host.setScene(decide);
    const toPlay = host.setScene(play);
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual(['slow.enter off', 'slow.exit started']);
    finishExit();
    await Promise.all([toDecide, toPlay]);

    expect(log).toEqual([
      'slow.enter off',
      'slow.exit started',
      'slow.exit done',
      'decide.enter off',
      'decide.exit on',
      'play.enter off',
    ]);
    expect(host.app.stage.children).toEqual([play.root]);
  });

  it("reports the active scene's identity from the moment its transition starts", async () => {
    const host = new PixiSceneHost();
    const select = makeScene({ identity: { kind: 'select', family: 'lr2' } });
    const play = makeScene({ identity: { kind: 'play', family: 'beatoraja' } });
    expect(host.getCurrentScene()?.identity).toBeUndefined();

    await host.setScene(select);
    expect(host.getCurrentScene()?.identity).toEqual({ kind: 'select', family: 'lr2' });
    const toPlay = host.setScene(play);
    await Promise.resolve();
    expect(host.getCurrentScene()?.identity).toEqual({ kind: 'play', family: 'beatoraja' });
    await toPlay;
    await host.setScene(undefined);
    expect(host.getCurrentScene()).toBeUndefined();
  });
});

describe('resolveRenderResolution', () => {
  it('keeps the display ratio without ?resolution=', () => {
    expect(resolveRenderResolution(2, '')).toBe(2);
    expect(resolveRenderResolution(3, '?renderer=webgl')).toBe(3);
  });

  it('caps the display ratio', () => {
    expect(resolveRenderResolution(2, '?resolution=1')).toBe(1);
    expect(resolveRenderResolution(3, '?resolution=1.5')).toBe(1.5);
  });

  it('never raises the ratio above the display', () => {
    expect(resolveRenderResolution(1, '?resolution=2')).toBe(1);
  });

  it('goes no lower than 0.5', () => {
    expect(resolveRenderResolution(2, '?resolution=0.1')).toBe(0.5);
  });

  it('ignores values that are not positive numbers', () => {
    for (const search of [
      '?resolution=',
      '?resolution=abc',
      '?resolution=0',
      '?resolution=-1',
      '?resolution=Infinity',
    ]) {
      expect(resolveRenderResolution(2, search)).toBe(2);
    }
  });

  it('uses the requested resolution when the URL has none', () => {
    expect(resolveRenderResolution(2, '', 1.5)).toBe(1.5);
    expect(resolveRenderResolution(1, '', 1.5)).toBe(1);
    expect(resolveRenderResolution(2, '', 0.2)).toBe(0.5);
    expect(resolveRenderResolution(2, '', Number.NaN)).toBe(2);
  });

  it('lets ?resolution= override the requested resolution', () => {
    expect(resolveRenderResolution(2, '?resolution=1', 1.5)).toBe(1);
    expect(resolveRenderResolution(2, '?resolution=abc', 1.5)).toBe(1.5);
  });

  it('falls back to 1 for a missing display ratio', () => {
    expect(resolveRenderResolution(Number.NaN, '')).toBe(1);
    expect(resolveRenderResolution(0, '?resolution=1.5')).toBe(1);
  });
});
