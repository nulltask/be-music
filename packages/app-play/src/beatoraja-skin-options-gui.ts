// Bottom-centre panel that lets the user pick `skin_config.option` / `skin_config.file` values
// for the active beatoraja skin.
//
// Why a separate panel: the existing top-right `gui` mixes player-wide concerns (compressor / record /
// browser selection / recording resolutions) with run-specific knobs. Skin options are a third axis —
// they're per-skin-entry and need to be rebuilt every time the user navigates between play / select /
// decide / result, since each scene's skin authors a different `property[]` schema. Putting them in a
// dedicated panel keeps the main pane stable and makes the relationship to the on-screen skin obvious.
//
// Skin selection itself lives in the Options dialog, not here — this panel is purely the skin's authored
// `property[]` / `filepath[]` / `offset[]` / `number[]` schema mirror. Mixing the picker in created two competing
// UIs for the same action (Options dialog's switcher + this panel's dropdown), which left the player
// guessing which one was canonical.
//
// Lifecycle:
//
//     const skinGUI = new BeatorajaSkinOptionsGUI(host);
//     // …user navigates into the select scene…
//     skinGUI.setSkin({ header, config, onChange: (next) => updateSelectScene(next) });
//     // …user navigates into the gameplay scene…
//     skinGUI.setSkin({ header: playSkin.header, config: playConfig, … });
//     // …user drops a new theme; old controls go stale…
//     skinGUI.clear();
//
// A different skin entry rebuilds the schema; edits to the same entry preserve the panel's tab and folder state.
import { mountAuxiliaryPanel } from './ui/auxiliary-dock.ts';
import { OptionFolder } from './ui/options-controls.ts';
import { clampBeatorajaSkinCustomNumber, defaultOpForBeatorajaSkinProperty } from '@be-music/skin-beatoraja';
import type {
  BeatorajaSkinConfig,
  BeatorajaSkinCustomNumber,
  BeatorajaSkinFilepath,
  BeatorajaSkinHeader,
  BeatorajaSkinProperty,
} from '@be-music/skin-beatoraja';
export interface BeatorajaSkinOptionsGUIOptions {
  /**
   * Play surface containing the shared bottom panel dock. Keeping the panel inside this surface also keeps it
   * available in fullscreen. A standalone container can be supplied when no dock is present.
   */
  container: HTMLElement;
}
export interface SetSkinOptions {
  /**
   * Stable identity for the active skin entry. When a subsequent `setSkin` call carries the same
   * `entryPath` the pane is left intact (folder open/close state and scroll position survive); only
   * a different entry triggers a full rebuild against the new schema. Without this guard, every
   * config-change → `replaceSkin` → `refreshBeatorajaSkinOptionsGUI` round-trip would tear down
   * and recreate the panel, snapping the panel back to its initial collapsed state on
   * every controller tweak.
   */
  entryPath: string;
  /** Section title shown at the top of the panel. */
  title: string;
  /** The skins the panel can turn to, in a dropdown above the rows: an LR2 theme has one per screen. */
  screens?: {
    readonly titles: readonly string[];
    readonly current: string;
    readonly onPick: (title: string) => void;
  };
  /** `false` leaves out the note offset, which a CSV skin does not have. */
  noteOffset?: boolean;
  /** Skin header carrying the `property[]` / `filepath[]` / `category[]` schema to expose. */
  header: Pick<BeatorajaSkinHeader, 'property' | 'filepath' | 'category' | 'offset' | 'number'>;
  /** Currently-applied skin config. Dropdowns initialize to these picks. */
  config: BeatorajaSkinConfig;
  /**
   * Per-`filepath[].name` pre-resolved candidates. The dropdown surfaces the file paths verbatim for
   * the user to pick; the player passes whatever `expandBeatorajaWildcard` returned for the entry's
   * pattern. Empty / missing → only the default ("(auto)") is offered.
   */
  fileCandidates?: ReadonlyMap<string, ReadonlyArray<string>>;
  /**
   * Fired whenever the user changes a property or file pick. The receiver is expected to write the new
   * config back to its per-entry cache and re-mount the active scene with the new values applied.
   */
  onChange: (next: BeatorajaSkinConfig) => void;
}
const AUTO_FILE_LABEL = '(auto)';
/**
 * Bottom panel managing skin-config picks for the currently-loaded beatoraja skin.
 */
export class BeatorajaSkinOptionsGUI {
  private readonly container: HTMLElement;
  private gui: OptionFolder | undefined;
  /**
   * Identity of the currently-rendered skin entry. Compared against the next `setSkin`'s
   * `entryPath` so re-applying the SAME entry's config (the common case after a controller
   * onChange triggers `replaceSkin` → `refreshBeatorajaSkinOptionsGUI`) doesn't tear down and
   * rebuild the panel. State is already mutated in place by the controllers — the
   * subsequent `setSkin` is purely informational and should NOT reset folder open/close state
   * or scroll position. Cleared on `clear()` / `dispose()`.
   */
  private activeEntryPath: string | undefined;
  /** The player is picking another of {@link SetSkinOptions.screens}, so the panel made for it stays open. */
  private pickingScreen = false;
  /**
   * Deep-cloned mutable copy of the active config. The panel binds controls to live object fields,
   * so we maintain a target object the controllers mutate; `onChange` callbacks fire with a fresh
   * copy so the consumer never accidentally shares structure with our internal mutator state.
   */
  private state: {
    offset: number;
    option: Record<string, number>;
    file: Record<string, string>;
    /**
     * Per-name custom-offset axes. Mirrors `BeatorajaSkinConfig.customOffset` —
     * `state.customOffset[<offsetName>][<axis>]` holds the user's authored delta for one of
     * the `header.offset[]` slots. The panel binds one control per (name × axis) flagged in
     * the header schema; the controller mutates this nested record live, and `onChange`
     * forwards a deep-cloned snapshot to the host.
     */
    customOffset: Record<
      string,
      {
        x: number;
        y: number;
        w: number;
        h: number;
        r: number;
        a: number;
      }
    >;
    /** The player's value of each `header.number[]`, as in `BeatorajaSkinConfig.customNumber`. */
    customNumber: Record<string, number>;
  } = {
    offset: 0,
    option: {},
    file: {},
    customOffset: {},
    customNumber: {},
  };
  constructor(options: BeatorajaSkinOptionsGUIOptions) {
    this.container = options.container.querySelector<HTMLElement>('#auxiliary-panels') ?? options.container;
  }
  /**
   * Build (or rebuild) the panel for `header`. Tears down the previous panel and
   * constructs a fresh one bound to the new schema.
   *
   * Skipped entirely when `options.entryPath` matches {@link activeEntryPath} — the active pane
   * is already bound to the correct schema, the controllers' onChange handlers have already
   * mutated the state to match the new config, and rebuilding would only collapse the panel
   * back to its initial state. Mid-tweak `replaceSkin` round-trips (the common case) hit this
   * fast path and leave folder open/close state plus scroll position untouched.
   */
  setSkin(options: SetSkinOptions): void {
    if (this.activeEntryPath === options.entryPath && this.gui !== undefined) {
      // Same entry — the pane's controllers already reflect the new config (they fired the
      // onChange that produced it). No-op.
      return;
    }
    this.disposeGUI();
    this.activeEntryPath = options.entryPath;
    // Hydrate customOffset state from the incoming config — every header.offset[] slot gets
    // a zero-filled record by default; existing host-persisted picks pre-populate matching
    // axes. The deep clone ensures the pane's controllers don't mutate the host's stored
    // config in place.
    const customOffsetSeed: Record<
      string,
      {
        x: number;
        y: number;
        w: number;
        h: number;
        r: number;
        a: number;
      }
    > = {};
    for (const slot of options.header.offset ?? []) {
      const prior = options.config.customOffset?.[slot.name];
      customOffsetSeed[slot.name] = {
        x: prior?.x ?? 0,
        y: prior?.y ?? 0,
        w: prior?.w ?? 0,
        h: prior?.h ?? 0,
        r: prior?.r ?? 0,
        a: prior?.a ?? 0,
      };
    }
    const numbers: ReadonlyArray<BeatorajaSkinCustomNumber> = options.header.number ?? [];
    this.state = {
      offset: typeof options.config.offset === 'number' ? options.config.offset : 0,
      option: { ...options.config.option },
      file: { ...options.config.file },
      customOffset: customOffsetSeed,
      customNumber: Object.fromEntries(
        numbers.map((number) => [
          number.name,
          clampBeatorajaSkinCustomNumber(number, options.config.customNumber?.[number.name]),
        ]),
      ),
    };
    const properties: ReadonlyArray<BeatorajaSkinProperty> = options.header.property ?? [];
    const filepaths: ReadonlyArray<BeatorajaSkinFilepath> = options.header.filepath ?? [];
    if (!properties.length && !filepaths.length && !numbers.length && !options.header.offset?.length) {
      // Nothing to configure — leave the panel empty so the user isn't confused by a useless box.
      // Skin selection itself lives in the Options dialog, so a skin without authored
      // property[] / filepath[] schema simply has no controls to surface here.
      return;
    }
    // A panel in the auxiliary dock, closed until the player opens it: settings never open on their own.
    const gui = OptionFolder.panel(this.container, { title: options.title, expanded: this.pickingScreen });
    this.gui = gui;
    gui.element.classList.add('skin-config-pane');
    gui.element.dataset.pane = 'skin-config';
    mountAuxiliaryPanel(gui.element, 'skin-config', this.container);
    const { screens } = options;
    if (screens !== undefined) {
      gui
        .addBinding({ screen: screens.current }, 'screen', {
          label: 'Screen',
          options: screens.titles.map((title) => ({ text: title, value: title })),
        })
        .on('change', ({ value }) => {
          this.pickingScreen = true;
          try {
            screens.onPick(value);
          } finally {
            this.pickingScreen = false;
          }
        });
    }
    const customOffsets = options.header.offset ?? [];
    const noteOffset = options.noteOffset ?? true;
    let refreshing = false;
    const emit = (): void => {
      if (refreshing) return;
      options.onChange({
        offset: this.state.offset,
        option: { ...this.state.option },
        file: { ...this.state.file },
        customOffset: Object.fromEntries(
          Object.entries(this.state.customOffset).map(([name, axes]) => [name, { ...axes }]),
        ),
        customNumber: { ...this.state.customNumber },
      });
    };
    const pageNames = [
      ...(properties.length ? ['Options'] : []),
      ...(filepaths.length ? ['Files'] : []),
      ...(numbers.length ? ['Numbers'] : []),
      ...(noteOffset || customOffsets.length ? [noteOffset ? 'Timing & offsets' : 'Offsets'] : []),
    ];
    const tabs = gui.addTab({ pages: pageNames.map((title) => ({ title })) });
    const page = (name: string) => tabs.pages[pageNames.indexOf(name)]!;
    const labels = new Map<string, string>();
    for (const category of options.header.category ?? []) {
      for (const id of category.item ?? []) labels.set(id, category.name);
    }
    const propertyFolders = new Map<string, OptionFolder>();
    for (const property of properties) {
      if (!property.item.length) continue;
      const label = labels.get(property.category ?? '') ?? 'Options';
      let folder = propertyFolders.get(label);
      if (!folder) {
        folder = page('Options').addFolder({ title: label });
        propertyFolders.set(label, folder);
      }
      const initial = this.state.option[property.name];
      if (!property.item.some((item) => item.op === initial)) {
        this.state.option[property.name] = defaultOpForBeatorajaSkinProperty(property) ?? 0;
      }
      folder
        .addBinding(this.state.option, property.name, {
          label: property.name,
          options: property.item.map((item) => ({ text: item.name, value: item.op })),
        })
        .on('change', emit);
    }
    const fileFolders = new Map<string, OptionFolder>();
    for (const file of filepaths) {
      const label = labels.get(file.category ?? '') ?? 'Files';
      let folder = fileFolders.get(label);
      if (!folder) {
        folder = page('Files').addFolder({ title: label });
        fileFolders.set(label, folder);
      }
      this.state.file[file.name] ??= '';
      folder
        .addBinding(this.state.file, file.name, {
          label: file.name,
          options: [
            { text: AUTO_FILE_LABEL, value: '' },
            ...(options.fileCandidates?.get(file.name) ?? []).map((value) => ({ text: value, value })),
          ],
        })
        .on('change', emit);
    }
    const numberFolders = new Map<string, OptionFolder>();
    for (const number of numbers) {
      const label = labels.get(number.category ?? '') ?? 'Numbers';
      let folder = numberFolders.get(label);
      if (!folder) {
        folder = page('Numbers').addFolder({ title: label });
        numberFolders.set(label, folder);
      }
      folder
        .addBinding(this.state.customNumber, number.name, {
          label: number.name,
          min: number.min,
          max: number.max,
          step: 1,
        })
        .on('change', emit);
    }
    const timing = page(noteOffset ? 'Timing & offsets' : 'Offsets');
    if (noteOffset) {
      timing
        .addBinding(this.state, 'offset', { label: 'Note offset (ms)', min: -200, max: 200, step: 1 })
        .on('change', emit);
    }
    if (customOffsets.length) {
      const offsets = timing.addFolder({ title: 'Custom offsets' });
      for (const slot of customOffsets) {
        const axes = (['x', 'y', 'w', 'h', 'r', 'a'] as const).filter((axis) => slot[axis]);
        const state = this.state.customOffset[slot.name];
        if (!state || !axes.length) continue;
        const folder = axes.length > 1 ? offsets.addFolder({ title: slot.name }) : offsets;
        for (const axis of axes) {
          const limit = axis === 'r' ? 360 : axis === 'a' ? 255 : 400;
          folder
            .addBinding(state, axis, {
              label: axes.length > 1 ? axis : `${slot.name}.${axis}`,
              min: -limit,
              max: limit,
              step: 1,
            })
            .on('change', emit);
        }
      }
      offsets.addButton({ title: 'Reset all to 0' }).on('click', () => {
        refreshing = true;
        try {
          for (const slot of customOffsets) {
            const state = this.state.customOffset[slot.name];
            if (!state) continue;
            for (const axis of ['x', 'y', 'w', 'h', 'r', 'a'] as const) if (slot[axis]) state[axis] = 0;
          }
          gui.refresh();
        } finally {
          refreshing = false;
        }
        emit();
      });
    }
  }

  /**
   * Tear down the panel without disposing the holder. Used when the active scene changes to "no
   * skin" (e.g., empty drop) so the controls don't outlive the skin they describe.
   */
  clear(): void {
    this.disposeGUI();
  }
  /** Tear down the holder. Idempotent. */
  dispose(): void {
    this.disposeGUI();
  }
  /** Unfolds the panel, when a skin is set. */
  open(): void {
    if (this.gui !== undefined) this.gui.expanded = true;
  }

  private disposeGUI(): void {
    if (this.gui !== undefined) {
      this.gui.dispose();
      this.gui = undefined;
    }
    this.activeEntryPath = undefined;
  }
}
