import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { test as base, type BrowserContext, type Page } from '@playwright/test';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { TestHookBar, TestHookState } from '../src/test-hook.ts';

/** `DEFAULT_COURSE_TABLE_URLS` (`src/course-table-import.ts`), which the player imports until told otherwise. */
const WELL_KNOWN_COURSE_TABLE_URLS = [
  'https://rattoto10.jounin.jp/table.html',
  'https://rattoto10.jounin.jp/table_insane.html',
  'https://stellabms.xyz/sl/table.html',
  'https://stellabms.xyz/st/table.html',
  'https://stellabms.xyz/dp/table.html',
  'https://mqppppp.neocities.org/StardustTable.html',
  'https://djkuroakari.github.io/starlighttable.html',
  'https://ladymade-star.github.io/luminous/table.html',
];

/**
 * The page helpers the specs share: opening the player with the test hook, dropping fixture folders the way a person
 * drops them (a synthetic `drop` of `File`s with `webkitRelativePath`, as `docs/player-browser.md#browser-verification` describes), keys
 * with a `code`, the Options dialog's controls, and waits on `window.__beMusicTest` state.
 */

/** Where the fixture files are served on the page's own origin (intercepted, never reaching the preview server). */
const FILE_ROUTE = '/__e2e/files/';

/** The `key` a `KeyboardEvent` carries for a `code` the specs send. */
const KEY_OF_CODE: Readonly<Record<string, string>> = {
  KeyR: 'r',
  KeyZ: 'z',
  KeyS: 's',
  KeyX: 'x',
  KeyF: 'f',
  KeyV: 'v',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Space: ' ',
};

function fixturesDir(): string {
  const dir = process.env.E2E_FIXTURES;
  if (dir === undefined) throw new Error('E2E_FIXTURES is not set: run the specs through the Playwright config');
  return dir;
}

async function listFiles(root: string, dir = root): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(root, path)));
    else if (entry.isFile()) out.push(relative(root, path).split(sep).join('/'));
  }
  return out.sort();
}

/** The fields of a state worth printing when a wait times out. */
function describeState(state: TestHookState | undefined): string {
  if (state === undefined) return 'no state (the test hook is not installed)';
  const { results, ...rest } = state;
  return JSON.stringify({ ...rest, results: results.length, lastResult: results.at(-1) });
}

export class Player {
  readonly page: Page;
  /** The console errors a spec causes on purpose; any other fails it (the `player` fixture). */
  readonly expectedErrors: RegExp[] = [];

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Opens the player with the test hook on the empty select screen. `storage` seeds `localStorage` (the settings the
   * player remembers) before it starts; the built-in skin's effects are off and the render resolution is 1× unless a spec
   * asks otherwise. `query` adds URL parameters (e.g. `{ renderer: 'webgl' }`). `path` opens another address of the player, such as `/library/add`.
   */
  async open(
    storage: Readonly<Record<string, string>> = {},
    query: Readonly<Record<string, string>> = {},
    { path = '/' }: { path?: string } = {},
  ): Promise<TestHookState> {
    await this.page.route(`**${FILE_ROUTE}**`, async (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(FILE_ROUTE.length));
      await route.fulfill({ body: await readFile(join(fixturesDir(), path)), contentType: 'application/octet-stream' });
    });
    await this.page.addInitScript(
      (entries) => {
        for (const [key, value] of Object.entries(entries)) window.localStorage.setItem(key, value);
      },
      // A stored render resolution keeps the first-run resolution benchmark from resizing the canvas mid-spec.
      { 'be-music.skin-effects': 'off', 'be-music.render-resolution': '1', ...storage },
    );
    await this.page.goto(`${path}?${new URLSearchParams({ e2e: '1', ...query })}`);
    const state = await this.waitFor((state) => state.scene.kind === 'select', 'the select screen');
    return state;
  }

  /** What the test hook reports now. */
  async state(): Promise<TestHookState> {
    return this.page.evaluate(() => {
      const hook = window.__beMusicTest;
      if (hook === undefined) throw new Error('window.__beMusicTest is missing');
      return hook.state();
    });
  }

  /** The replay the last finished play recorded. */
  async lastReplay(): Promise<BeMusicReplay | undefined> {
    return this.page.evaluate(() => window.__beMusicTest?.lastReplay());
  }

  /** Polls the test hook until `predicate` holds, and returns that state. */
  async waitFor(
    predicate: (state: TestHookState) => boolean,
    what: string,
    timeoutMs = 90_000,
  ): Promise<TestHookState> {
    const deadline = Date.now() + timeoutMs;
    let last: TestHookState | undefined;
    for (;;) {
      last = await this.page.evaluate(() => window.__beMusicTest?.state()).catch((): undefined => undefined);
      if (last !== undefined && predicate(last)) return last;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; last state: ${describeState(last)}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /**
   * Drops the fixture folder `root` (a path under the fixtures dir) as a person drops it: every file, its path under
   * `prefix` (the dropped folder's name), filtered by `only`. Resolves once the player has loaded it. `beforeDrop` runs
   * when the files are in the page and only the drop is left, to time the load alone.
   */
  async drop(
    root: string,
    options: { prefix?: string; only?: (path: string) => boolean; beforeDrop?: () => Promise<void> } = {},
  ): Promise<TestHookState> {
    const files = (await listFiles(join(fixturesDir(), root))).filter(options.only ?? (() => true));
    if (files.length === 0) throw new Error(`nothing to drop under ${root}`);
    const before = (await this.state()).loads;
    const dropped = await this.page.evaluateHandle(
      async ({ route, root, files, prefix }) => {
        const dropped: File[] = [];
        let next = 0;
        // A skin of thousands of files: the browser refuses that many requests at once.
        const fetchFiles = async () => {
          while (next < files.length) {
            const index = next;
            next += 1;
            const path = files[index]!;
            const url = `${route}${[...root.split('/'), ...path.split('/')].map(encodeURIComponent).join('/')}`;
            const bytes = await (await fetch(url)).arrayBuffer();
            const relativePath = prefix.length > 0 ? `${prefix}/${path}` : path;
            const file = new File([bytes], relativePath.split('/').pop()!);
            Object.defineProperty(file, 'webkitRelativePath', { value: relativePath });
            dropped[index] = file;
          }
        };
        await Promise.all(Array.from({ length: 24 }, fetchFiles));
        return dropped;
      },
      { route: FILE_ROUTE, root, files, prefix: options.prefix ?? '' },
    );
    await options.beforeDrop?.();
    await dropped.evaluate((files) => {
      const event = new Event('drop', { cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { items: [], files, types: ['Files'] } });
      window.dispatchEvent(event);
    });
    await dropped.dispose();
    // Theme imports now wait for an explicit choice before loading assets.
    await this.page.waitForFunction(
      (before) => {
        const state = window.__beMusicTest?.state();
        return (
          (state !== undefined && state.loads > before && !state.loading) ||
          document.querySelector<HTMLDialogElement>('#skin-switch')?.open
        );
      },
      before,
      { timeout: 90_000 },
    );
    const confirmation = this.page.locator('#skin-switch[open]');
    if (await confirmation.count()) {
      const beatoraja = confirmation.locator('[data-skin-family="beatoraja"]');
      await ((await beatoraja.isVisible()) ? beatoraja : confirmation.locator('[data-skin-family="lr2"]')).click();
    }
    return this.waitFor((state) => state.loads > before && !state.loading, `the drop of ${root} to load`);
  }

  /** Drops a file made here (a replay, an exported course file) under `name`. */
  async dropText(name: string, text: string): Promise<TestHookState> {
    const before = (await this.state()).loads;
    await this.page.evaluate(
      ({ name, text }) => {
        const file = new File([text], name);
        Object.defineProperty(file, 'webkitRelativePath', { value: name });
        const event = new Event('drop', { cancelable: true });
        Object.defineProperty(event, 'dataTransfer', { value: { items: [], files: [file], types: ['Files'] } });
        window.dispatchEvent(event);
      },
      { name, text },
    );
    return this.waitFor((state) => state.loads > before && !state.loading, `the drop of ${name} to load`);
  }

  /** Presses and releases a key on the window, with its `code` (the lanes and the scenes read it). */
  async key(code: string): Promise<void> {
    await this.page.evaluate(
      ({ code, key }) => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true, cancelable: true }));
      },
      { code, key: KEY_OF_CODE[code] ?? code },
    );
  }

  /**
   * Presses `code` twice in the page, 30 ms apart, for a double press: two `key` calls are two round trips to the page,
   * which a slow runner can space past the player's double-press window. The gap keeps the second press's `timeStamp`
   * later than the first's however coarse the clock is.
   */
  async keyTwice(code: string): Promise<void> {
    await this.page.evaluate(
      async ({ code, key }) => {
        for (let i = 0; i < 2; i++) {
          if (i > 0) await new Promise((resolve) => setTimeout(resolve, 30));
          window.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true, cancelable: true }));
        }
      },
      { code, key: KEY_OF_CODE[code] ?? code },
    );
  }

  /**
   * Presses `code` at each chart time in `seconds` (ascending), timed in the page between frames. The play's clock
   * reaches the test hook once a frame, which a runner without a GPU draws a few times a second, so a press on the first
   * frame past a time can land hundreds of milliseconds late. Each press instead fires from a short timer, at the chart
   * time extrapolated from the freshest frame seen (the one with the least lag between its clock and `performance.now()`)
   * and stamped when it fires, as the player reads `KeyboardEvent.timeStamp`.
   */
  async keyAtSeconds(seconds: readonly number[], code: string): Promise<void> {
    await this.page.evaluate(
      ({ seconds, code, key }) =>
        new Promise<void>((resolve) => {
          // `performance.now()` minus the chart clock, sampled when the clock has just moved, over the last second.
          let samples: { at: number; offsetMs: number }[] = [];
          let last: number | undefined;
          let next = 0;
          const poll = (): void => {
            const now = performance.now();
            const played = window.__beMusicTest?.state().play?.seconds;
            if (played !== undefined && played > 0 && played !== last)
              samples.push({ at: now, offsetMs: now - played * 1_000 });
            last = played;
            samples = samples.filter((sample) => now - sample.at <= 1_000);
            const offsetMs = Math.min(...samples.map((sample) => sample.offsetMs));
            while (next < seconds.length && Number.isFinite(offsetMs) && now - offsetMs >= seconds[next]! * 1_000) {
              for (const type of ['keydown', 'keyup'])
                window.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true }));
              next += 1;
            }
            if (next < seconds.length) setTimeout(poll, 1);
            else resolve();
          };
          poll();
        }),
      { seconds, code, key: KEY_OF_CODE[code] ?? code },
    );
  }

  /**
   * Presses `code` on the first frame `predicate` holds for the test hook's state, checked in the page itself: a poll
   * from the runner can land well past that moment on a slow machine (a CI runner draws without a GPU). `predicate`
   * runs in the page, so it reads only its arguments; `arg` carries any value it needs. Returns the state it pressed on.
   */
  async keyWhen<A>(
    predicate: (state: TestHookState, arg: A) => boolean,
    arg: A,
    code: string,
    what: string,
    timeoutMs = 90_000,
  ): Promise<TestHookState> {
    // The predicate becomes a function in the page, handed to the polling loop below as an argument.
    const holds = await this.page.evaluateHandle<(state: TestHookState, arg: A) => boolean>(
      `(${predicate.toString()})`,
    );
    try {
      return await this.page.evaluate(
        ({ holds, arg, code, key, what, timeoutMs }) =>
          new Promise<TestHookState>((resolve, reject) => {
            const deadline = performance.now() + timeoutMs;
            const step = (): void => {
              const state = window.__beMusicTest?.state();
              if (state !== undefined && holds(state, arg as A)) {
                for (const type of ['keydown', 'keyup'])
                  window.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true }));
                resolve(state);
              } else if (performance.now() > deadline) reject(new Error(`timed out waiting for ${what}`));
              else requestAnimationFrame(step);
            };
            step();
          }),
        { holds, arg, code, key: KEY_OF_CODE[code] ?? code, what, timeoutMs },
      );
    } finally {
      await holds.dispose();
    }
  }

  /**
   * Holds `code` down and pauses in the same task, on the first frame at or past chart `atSeconds`, so the play stops on
   * the press instant; returns the chart seconds it pressed at. Visuals that follow the chart clock (SWBGA, BGA
   * sequences) freeze there, so a slow CI screenshot samples the frame of the press rather than a later one (#878).
   * Pause always toggles pause.
   */
  async pressPaused(code: string, atSeconds = 0, timeoutMs = 90_000): Promise<number> {
    return this.page.evaluate(
      ({ code, key, atSeconds, timeoutMs }) =>
        new Promise<number>((resolve, reject) => {
          const send = (type: string, keyCode: string, keyName: string) =>
            window.dispatchEvent(
              new KeyboardEvent(type, { code: keyCode, key: keyName, bubbles: true, cancelable: true }),
            );
          const deadline = performance.now() + timeoutMs;
          const step = (): void => {
            const seconds = window.__beMusicTest?.state().play?.seconds;
            if (seconds !== undefined && seconds >= atSeconds) {
              send('keydown', code, key);
              send('keydown', 'Pause', ' ');
              send('keyup', 'Pause', ' ');
              resolve(window.__beMusicTest?.state().play?.seconds ?? seconds);
            } else if (performance.now() > deadline) reject(new Error(`timed out waiting for ${atSeconds}s`));
            else requestAnimationFrame(step);
          };
          step();
        }),
      { code, key: KEY_OF_CODE[code] ?? code, atSeconds, timeoutMs },
    );
  }

  /** Releases a key held by {@link pressPaused}. */
  async releaseKey(code: string): Promise<void> {
    await this.page.evaluate(
      ({ code, key }) =>
        window.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true, cancelable: true })),
      { code, key: KEY_OF_CODE[code] ?? code },
    );
  }

  /** Resumes a paused play and pauses again on the first frame at or past chart `seconds`. */
  async resumeUntil(seconds: number, what: string): Promise<void> {
    await this.key('Pause');
    await this.keyWhen((state, at) => (state.play?.seconds ?? 0) >= at, seconds, 'Pause', what);
  }

  /**
   * Sets an Options control: `folder` is the section and folder titles from the top (`['Play options']`; the tabs are
   * left out), `name` the control's label. Switches take a boolean, sliders and number fields a number, selects the
   * option's label. The dialog stays as it is: the control is set closed too.
   */
  async setOption(folder: readonly string[], name: string, value: boolean | number | string): Promise<void> {
    await this.control(folder, name, { set: value });
  }

  /** An Options control's value: a switch's state, a slider's number, a select's option label. */
  async readOption(folder: readonly string[], name: string): Promise<boolean | number | string> {
    return (await this.control(folder, name, {})).value;
  }

  /** Whether an Options control can be changed now. */
  async optionEnabled(folder: readonly string[], name: string): Promise<boolean> {
    return (await this.control(folder, name, {})).enabled;
  }

  /** Clicks an Options button. */
  async pressOption(folder: readonly string[], name: string): Promise<void> {
    await this.control(folder, name, { press: true });
  }

  /** Finds an Options control by its section and folder titles and its label, optionally sets or presses it, and reads it back. */
  private async control(
    folder: readonly string[],
    name: string,
    action: { set?: boolean | number | string; press?: true },
  ): Promise<{ value: boolean | number | string; enabled: boolean }> {
    return this.page.evaluate(
      ({ folder, name, action }) => {
        const root = document.querySelector<HTMLElement>('#options-modal');
        if (root === null) throw new Error('no Options dialog');
        // The folder a section, folder or row sits in: the nearest one around it, or the dialog. Tabs are transparent.
        const folderOf = (node: Element): Element =>
          node.parentElement?.closest('[data-options-folder], #options-modal') ?? root;
        // Folders and rows go by their English title and label, whatever language the dialog shows.
        const titleOf = (node: Element): string | undefined => (node as HTMLElement).dataset.optionTitle;
        // Selects every tab the node sits in, so a screenshot or a click finds it shown.
        const revealTab = (node: Element): void => {
          for (
            let panel = node.closest('[role="tabpanel"]');
            panel !== null;
            panel = panel.parentElement?.closest('[role="tabpanel"]') ?? null
          ) {
            document.getElementById(panel.getAttribute('aria-labelledby') ?? '')?.click();
          }
        };
        let current: Element = root;
        for (const title of folder) {
          const next = [...current.querySelectorAll('[data-options-folder]')].find(
            (candidate) => folderOf(candidate) === current && titleOf(candidate) === title,
          );
          if (next === undefined) throw new Error(`no Options folder ${title}`);
          revealTab(next);
          current = next;
        }
        const controller = [...current.querySelectorAll('.options-row')].find((candidate) => {
          if (folderOf(candidate) !== current) return false;
          const label =
            (candidate as HTMLElement).dataset.optionLabel ??
            candidate.querySelector('.options-label')?.textContent?.trim();
          return (label || candidate.querySelector('button:not(.options-help)')?.textContent?.trim()) === name;
        });
        if (controller === undefined) throw new Error(`no Options control ${[...folder, name].join(' / ')}`);
        revealTab(controller);
        const select = controller.querySelector('select');
        // A slider row has its number field first, which takes an exact value.
        const input = controller.querySelector<HTMLInputElement>('input:not([type="range"])');
        const button = controller.querySelector<HTMLButtonElement>('button:not(.options-help)');
        const value = action.set;
        if (action.press === true) {
          if (button === null) throw new Error(`${name} is not a button`);
          button.click();
        } else if (value !== undefined && select !== null) {
          const find = (): number => [...select.options].findIndex((option) => option.textContent?.trim() === value);
          let index = find();
          if (index < 0) {
            // The lists leave the less common choices out until `magic` is typed in the search.
            const search = root.querySelector<HTMLInputElement>('#options-search');
            if (search === null) throw new Error('no Options search');
            search.value = 'magic';
            search.dispatchEvent(new Event('input'));
            search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
            index = find();
          }
          if (index < 0) throw new Error(`${name} has no option ${String(value)}`);
          select.selectedIndex = index;
          select.dispatchEvent(new Event('change'));
        } else if (value !== undefined && input?.type === 'checkbox') {
          input.checked = value === true;
          input.dispatchEvent(new Event('change'));
        } else if (value !== undefined && input !== null) {
          input.value = String(value);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          input.dispatchEvent(new Event('blur'));
        }
        const read =
          select !== null
            ? (select.options[select.selectedIndex]?.textContent?.trim() ?? '')
            : input?.type === 'checkbox'
              ? input.checked
              : input !== null
                ? input.type === 'number'
                  ? Number(input.value)
                  : input.value
                : '';
        return { value: read, enabled: !(select?.disabled || input?.disabled || button?.disabled) };
      },
      { folder: [...folder], name, action },
    );
  }

  /**
   * Moves the select screen's cursor down the list (wrapping) until `match` holds for the bar under it. With `once`, it
   * gives up once the cursor comes back to a bar it passed, rather than after 64 steps.
   */
  async cursorTo(match: (bar: TestHookBar) => boolean, what: string, once = false): Promise<TestHookState> {
    let state = await this.waitFor((current) => current.scene.kind === 'select', 'the select screen');
    const passed = new Set<string>();
    for (let step = 0; step < 64; step += 1) {
      const bar = state.cursor?.bar;
      if (bar !== undefined && match(bar)) return state;
      const before = JSON.stringify(state.cursor);
      if (once && passed.has(before)) break;
      passed.add(before);
      await this.key('ArrowDown');
      state = await this.waitFor(
        (current) => current.scene.kind === 'select' && JSON.stringify(current.cursor) !== before,
        `the cursor to move towards ${what}`,
        10_000,
      );
    }
    throw new Error(`no bar ${what} on the select screen; cursor: ${JSON.stringify(state.cursor)}`);
  }

  /** Backs the select screen out to the root of its list. */
  async toRoot(): Promise<TestHookState> {
    let state = await this.waitFor((current) => current.scene.kind === 'select', 'the select screen');
    for (let depth = state.cursor?.folderPath.length ?? 0; depth > 0; depth -= 1) {
      await this.key('Escape');
      state = await this.waitFor(
        (current) => current.scene.kind === 'select' && (current.cursor?.folderPath.length ?? 0) < depth,
        'the select screen to leave a folder',
        10_000,
      );
    }
    return state;
  }

  /** Goes up to the root of the select screen, then into the folders `path`, root first. */
  async openPath(path: readonly string[], once = false): Promise<TestHookState> {
    let state = await this.toRoot();
    for (const label of path) {
      await this.cursorTo((bar) => bar.kind === 'folder' && bar.title === label, `the folder ${label}`, once);
      const depth = state.cursor?.folderPath.length ?? 0;
      await this.key('Enter');
      state = await this.waitFor(
        (current) =>
          current.scene.kind === 'select' &&
          current.cursor?.folderPath.length === depth + 1 &&
          current.cursor.folderPath.at(-1) === label,
        `the folder ${label} to open`,
      );
    }
    return state;
  }

  /**
   * Goes up to the root of the select screen, then into the folder `label`: at the root on the LR2 and beatoraja
   * screens, under its category on the built-in one ({@link folderParents}).
   */
  async openFolder(label: string): Promise<TestHookState> {
    const state = await this.waitFor((current) => current.scene.kind === 'select', 'the select screen');
    if (state.cursor?.folderPath.at(-1) === label) return state;
    for (const parents of folderParents(state, label)) {
      try {
        return await this.openPath([...parents, label], true);
      } catch {
        // Not under this parent: try the next.
      }
    }
    throw new Error(`no folder ${label} on the select screen`);
  }

  /** Opens `folder` and puts the cursor on the bar titled `title`. */
  async browseTo(folder: string, title: string): Promise<TestHookState> {
    await this.openFolder(folder);
    return this.cursorTo((bar) => bar.title === title, `"${title}" in ${folder}`);
  }

  /**
   * Starts the fixed course under the cursor with `press` (Enter by default). The built-in select screens open a dialog
   * to review the stages first, so there it also presses Start; the LR2 and beatoraja ones start at once.
   */
  async startCourse(press = () => this.key('Enter')): Promise<void> {
    // Read before the press: a course started from another family's select screen may play on a built-in one.
    const { family } = (await this.state()).scene;
    await press();
    if (family === 'built-in') await this.page.locator('dialog.course-start-dialog button[value=start]').click();
  }

  /** The number of results shown so far, to wait for the next one. */
  async resultCount(): Promise<number> {
    return (await this.state()).results.length;
  }

  /** Waits for the result screen showing result number `index` (0-based, in order shown) and returns that state. */
  async waitForResult(index: number, timeoutMs = 120_000): Promise<TestHookState> {
    return this.waitFor(
      (state) => state.scene.kind === 'result' && state.results.length > index,
      `result #${index + 1}`,
      timeoutMs,
    );
  }

  /**
   * Presses `code` on the result screen until the player leaves it (a result skin ignores keys for its input delay), and
   * returns the state once it has.
   */
  async leaveResult(code = 'Escape'): Promise<TestHookState> {
    const shown = (await this.state()).results.length;
    const left = (state: TestHookState) => state.scene.kind !== 'result' || state.results.length > shown;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await this.key(code);
      const state = await this.waitFor(left, 'the result screen to go', 1_000).catch((): undefined => undefined);
      if (state !== undefined) return state;
    }
    throw new Error(`the result screen stayed after ${code}`);
  }

  /** Clicks the middle of the game canvas. */
  async clickCanvas(): Promise<void> {
    const box = await this.page.locator('#stage canvas').boundingBox();
    if (box === null) throw new Error('no canvas');
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }

  /**
   * Clicks a point of a skin drawn at `width` × `height`, scaled to fit the canvas and centred as the scenes draw it
   * (`resolveScaledViewport`).
   */
  async clickSkin(x: number, y: number, width: number, height: number, clickCount = 1): Promise<void> {
    const box = await this.page.locator('#stage canvas').boundingBox();
    if (box === null) throw new Error('no canvas');
    const outputWidth = width;
    const scaleY = Math.min(box.width / outputWidth, box.height / height);
    const scaleX = (outputWidth * scaleY) / width;
    const left = box.x + (box.width - outputWidth * scaleY) / 2;
    const top = box.y + (box.height - height * scaleY) / 2;
    await this.page.mouse.click(left + x * scaleX, top + y * scaleY, { clickCount });
  }
}

/** Where the built-in select screen lists a folder the LR2 and beatoraja screens list at their root. */
export const BUILT_IN_FOLDER_PARENTS = {
  local: ['Added from', 'Folders and servers', 'Local'],
  bemuse: ['Added from', 'Folders and servers', 'Bemuse'],
  courses: ['Courses'],
} as const;

/**
 * The folders to look for `label` under on the select screen `state` shows, likeliest first. A wrong guess is slow, not
 * only wasted keys: in a list of one bar the cursor cannot move, so the walk waits its whole timeout before giving up.
 */
function folderParents(state: TestHookState, label: string): readonly (readonly string[])[] {
  if (state.scene.family !== 'built-in') return [[]];
  const { local, bemuse, courses } = BUILT_IN_FOLDER_PARENTS;
  const { cursor } = state;
  if (cursor?.bar?.kind === 'folder' && cursor.bar.title === label) return [cursor.folderPath];
  if (state.library.courseFolders.includes(label)) return [courses, local, bemuse, []];
  if (label.startsWith('Bemuse ')) return [bemuse, local, courses, []];
  return [local, bemuse, courses, []];
}

/** The first bar at the root of the built-in select screen's list. */
export const BUILT_IN_ROOT_TOP = 'Library';

/**
 * Launch options for specs that time key presses against the chart clock. A CI runner has no GPU: left to fall back,
 * Chromium draws WebGL on SwiftShader but composites the page in software, reading the canvas back every frame and
 * holding the page's main thread until SwiftShader finishes it (hundreds of milliseconds), so presses and the engine's
 * input handling run that late. Running all of Chromium's GPU work on ANGLE's SwiftShader keeps compositing on the GPU
 * path: the frame rate stays low but the main thread stays free. Only these specs use it, in their own workers: the
 * whole suite on it read the automatic recording spec's video back as black.
 */
export const PRESS_TIMING_LAUNCH_OPTIONS = {
  args: [
    '--autoplay-policy=no-user-gesture-required',
    ...(process.env.CI === 'true'
      ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
      : []),
  ],
};

/** The preview server's hosts. */
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * Answers every request to any other host with 404, so no run reaches a public Bemuse server or difficulty table. A page's
 * routes come before its context's, so a spec still mocks a server with `page.route`. Returns the URLs it answered.
 */
export async function blockExternalHosts(context: BrowserContext): Promise<readonly string[]> {
  const blocked: string[] = [];
  await context.route(
    (url) => (url.protocol === 'http:' || url.protocol === 'https:') && !ALLOWED_HOSTS.has(url.hostname),
    (route) => {
      blocked.push(route.request().url());
      return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } });
    },
  );
  return blocked;
}

/**
 * Playwright's `test` with external hosts blocked (`blockExternalHosts`) and a `player` fixture that has the player open,
 * the fixture library not yet dropped.
 */
export const test = base.extend<{ player: Player }>({
  context: async ({ context }, use, info) => {
    const blocked = await blockExternalHosts(context);
    await use(context);
    for (const url of new Set(blocked)) info.annotations.push({ type: 'blocked external request', description: url });
  },
  player: async ({ page }, use) => {
    // The preview server has no auth worker. Model a verified guest unless a spec supplies its own session.
    await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: null }));
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`uncaught: ${error.message}`));
    page.on('console', (message) => {
      // A Scoreboard API that is not running answers the session check with 502; the browser logs that itself.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
        errors.push(`console: ${message.text()}`);
      }
    });
    // An empty Bemuse server list and the well-known difficulty tables marked removed keep every spec off the public
    // servers and tables; a spec that stores its own list keeps it. They are stored once per tab, so what a spec
    // changes stays changed after a reload.
    await page.addInitScript((tables) => {
      if (window.sessionStorage.getItem('e2e.bemuse-server-urls-seeded') !== null) return;
      window.sessionStorage.setItem('e2e.bemuse-server-urls-seeded', '1');
      if (window.localStorage.getItem('be-music.bemuse-server-urls') === null) {
        window.localStorage.setItem('be-music.bemuse-server-urls', '[]');
      }
      if (window.localStorage.getItem('be-music.course-table-removed-defaults') === null) {
        window.localStorage.setItem('be-music.course-table-removed-defaults', JSON.stringify(tables));
      }
    }, WELL_KNOWN_COURSE_TABLE_URLS);
    const player = new Player(page);
    await use(player);
    // Checklist item 11: nothing in the flow throws or logs an error.
    const unexpected = errors.filter((error) => !player.expectedErrors.some((expected) => expected.test(error)));
    if (unexpected.length > 0) throw new Error(`errors in the page:\n${unexpected.join('\n')}`);
  },
});

export { expect } from '@playwright/test';

/**
 * The tag of the smoke run each pull request gets (`--grep @smoke`): one journey per area and family, a few minutes in
 * all. The nightly run plays every test.
 */
export const SMOKE = { tag: '@smoke' } as const;

/**
 * Assigns a smoke test to a CI group. Smoke tests without a group run in the fourth job, which is kept the lightest since
 * new ones land there. When one job comes to run much longer than the others, move tests to even out their times.
 */
export function smokeGroup(group: 1 | 2 | 3): { tag: string[] } {
  return { tag: [SMOKE.tag, `@smoke-group-${group}`] };
}

/** The checklist library's song folder and course folder, as the player lists them after a drop of `songs`. */
export const SONGS = 'fixtures';
export const COURSES = 'fixture-courses';

/** Opens the player and drops the checklist library (charts and course file) as the folder `fixtures`. */
export async function openWithLibrary(player: Player, storage: Readonly<Record<string, string>> = {}): Promise<void> {
  await player.open(storage);
  await player.drop('songs', { prefix: SONGS });
}
