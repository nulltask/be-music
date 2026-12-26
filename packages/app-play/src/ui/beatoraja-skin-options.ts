// The skin-options panel for the beatoraja or LR2 screen showing (`BeatorajaSkinOptionsGUI`, bottom centre): its skin's
// `property[]` / `filepath[]`, or its `#CUSTOMOPTION` / `#CUSTOMFILE` / `#CUSTOMOFFSET`. A change is kept for the skin
// and handed back to the app, which loads the skin again with it.

import type { BeatorajaSkinConfig, BeatorajaSkinHeader } from '@be-music/skin-beatoraja';
import type { PlayScene } from '@be-music/player-browser/host';
import type { BeatorajaPlayableVariant, BeatorajaSceneKitCaches } from '@be-music/player-browser/skin';
import type { LR2Skin, LR2SkinConfig } from '@be-music/skin-lr2';
import { BeatorajaSkinOptionsGUI, type SetSkinOptions } from '../beatoraja-skin-options-gui.ts';
import type { LR2ScreenSkins } from '../services/themes/lr2-skin-config.ts';
import {
  describeLR2SkinOptions,
  hasLR2SkinOptions,
  listLR2SkinScreens,
  lr2PlaySkinTitle,
  readLR2SkinOptions,
} from './lr2-skin-options.ts';

/** The beatoraja theme's play entry a play on the stage is drawn with. */
export interface ActiveBeatorajaPlay {
  readonly entryPath: string;
  readonly header: BeatorajaSkinHeader;
  readonly variant: BeatorajaPlayableVariant;
}

/** What the panel needs from the app: the beatoraja screens showing, their skins' options, and applying new ones. */
export interface BeatorajaSkinOptionsPanelDeps {
  /** The player shell, which the panel attaches to. */
  readonly container: HTMLElement;
  /** The beatoraja scene kit caches, whose `skinConfigs` keep the options the player picks for each entry. */
  readonly beatorajaKitCaches: Pick<BeatorajaSceneKitCaches, 'skinConfigs'>;
  /** The play: loading behind a decide screen, or on the stage. */
  gameplayView(): PlayScene | undefined;
  /** The beatoraja play entry the play on the stage is drawn with, when it plays on a beatoraja theme. */
  activeBeatorajaPlay(): ActiveBeatorajaPlay | undefined;
  /** The beatoraja select entry as last loaded, while a beatoraja select screen shows it. */
  beatorajaSelectKit(): { readonly entryPath: string; readonly header: BeatorajaSkinHeader } | undefined;
  /** The player's options for an entry, or its header's defaults. */
  beatorajaSkinConfig(entryPath: string, header: BeatorajaSkinHeader): BeatorajaSkinConfig;
  /** The files each of an entry's `filepath[]` wildcards matches in the theme. */
  collectBeatorajaFileCandidates(
    entryPath: string,
    header: BeatorajaSkinHeader,
  ): ReadonlyMap<string, ReadonlyArray<string>>;
  /** Loads the play's entry again with new options and hands it to the play on the stage. */
  applyBeatorajaPlaySkinConfig(entryPath: string, config: BeatorajaSkinConfig): Promise<void>;
  /** Loads the select entry again with new options and hands it to the select screen. */
  applyBeatorajaSelectSkinConfig(entryPath: string, config: BeatorajaSkinConfig): Promise<void>;
  /** The mounted LR2 theme's skins, as read with the player's picks. */
  lr2Skins(): LR2ScreenSkins;
  /** The LR2 skin the play on the stage is drawn with. */
  lr2PlaySkin(): LR2Skin | undefined;
  /** Keeps the picks for the LR2 skin file and hands the skin read with them to the screen showing it. */
  applyLR2SkinConfig(entryPath: string, config: LR2SkinConfig): Promise<void>;
}

/** The skin-options panel for the beatoraja select screen or play showing. */
export class BeatorajaSkinOptionsPanel {
  /**
   * Bottom-right Tweakpane panel exposing the active beatoraja skin's `property[]` / `filepath[]` /
   * note-offset for live editing. Lazily constructed once `start()` mounts the host (the panel is
   * absolute-positioned inside the player shell so the shell needs to exist first).
   */
  private beatorajaSkinOptionsGUI: BeatorajaSkinOptionsGUI | undefined;
  /** The screen of the LR2 theme the panel was last turned to. */
  private lr2Screen = 'Select';
  private readonly deps: BeatorajaSkinOptionsPanelDeps;

  public constructor(deps: BeatorajaSkinOptionsPanelDeps) {
    this.deps = deps;
  }

  /**
   * The skin-options panel for the beatoraja play on the stage: its skin's `property[]` / `filepath[]`. A change reloads
   * the skin with the new options and hands it to the play (`applyBeatorajaPlaySkinConfig`), which carries on.
   */
  public refreshBeatorajaPlaySkinOptions(): void {
    const active = this.deps.activeBeatorajaPlay();
    if (active === undefined || this.deps.gameplayView()?.identity.family !== 'beatoraja') return;
    this.refreshBeatorajaSkinOptionsGUI({
      title: `Skin Config (Play ${active.variant}K)`,
      entryPath: active.entryPath,
      header: active.header,
      onApply: (nextConfig) => {
        void this.deps.applyBeatorajaPlaySkinConfig(active.entryPath, nextConfig);
      },
    });
  }

  /** The bottom-centre skin-options panel for the beatoraja select entry shown: its `property[]` / `filepath[]`. */
  public refreshBeatorajaSelectSkinOptions(): void {
    const shown = this.deps.beatorajaSelectKit();
    if (shown === undefined) return;
    this.refreshBeatorajaSkinOptionsGUI({
      title: 'Skin Config (Select)',
      entryPath: shown.entryPath,
      header: shown.header,
      onApply: (nextConfig) => {
        void this.deps.applyBeatorajaSelectSkinConfig(shown.entryPath, nextConfig);
      },
    });
  }

  /** The panel for the play that took the stage, or none when neither a beatoraja nor an LR2 skin draws it. */
  public showPlay(): void {
    const family = this.deps.gameplayView()?.identity.family;
    if (family === 'beatoraja') this.refreshBeatorajaPlaySkinOptions();
    else if (family === 'lr2') this.refreshLR2PlaySkinOptions();
    else this.clear();
  }

  private refreshLR2PlaySkinOptions(): void {
    const skin = this.deps.lr2PlaySkin();
    if (skin?.origin === undefined || !hasLR2SkinOptions(skin)) this.clear();
    else this.showLR2Skin(`Skin Config (${lr2PlaySkinTitle('7', skin)})`, skin.origin.entryPath, skin);
  }

  /**
   * The panel on an LR2 select screen, for every skin of the theme with something to pick: a decide screen passes too
   * fast to pick anything on it, and LR2 sets every screen's skin from the one place as well.
   */
  public refreshLR2SelectSkinOptions(screen = this.lr2Screen): void {
    const screens = listLR2SkinScreens(this.deps.lr2Skins());
    const shown = screens.find((entry) => entry.title === screen) ?? screens[0];
    if (shown === undefined) {
      this.clear();
      return;
    }
    this.lr2Screen = shown.title;
    this.showLR2Skin('Skin Config', shown.entryPath, shown.skin, {
      titles: screens.map((entry) => entry.title),
      current: shown.title,
      onPick: (title) => this.refreshLR2SelectSkinOptions(title),
    });
  }

  private showLR2Skin(title: string, entryPath: string, skin: LR2Skin, screens?: SetSkinOptions['screens']): void {
    this.ensureBeatorajaSkinOptionsGUI().setSkin({
      title,
      // The select screen's panel and a play's are two panels, though both can show one skin file.
      entryPath: `${title}:${entryPath}`,
      ...describeLR2SkinOptions(skin),
      ...(screens !== undefined ? { screens } : {}),
      noteOffset: false,
      onChange: (next) => void this.deps.applyLR2SkinConfig(entryPath, readLR2SkinOptions(skin, next)),
    });
  }

  /**
   * Lazily instantiate the skin-options panel. Deferred from the constructor because the player shell
   * (the parent the panel attaches to) exists only after the shell's Lit template has been rendered.
   */
  private ensureBeatorajaSkinOptionsGUI(): BeatorajaSkinOptionsGUI {
    if (this.beatorajaSkinOptionsGUI === undefined) {
      this.beatorajaSkinOptionsGUI = new BeatorajaSkinOptionsGUI({ container: this.deps.container });
    }
    return this.beatorajaSkinOptionsGUI;
  }

  /**
   * Update the bottom-centre skin-options panel for a freshly-mounted beatoraja scene. Subsequent
   * user changes flow back through `onChange` → cache update → scene re-mount.
   *
   * Skin selection itself is handled by the Options dialog, not this panel — its skin pickers record the override and
   * apply it to the scene showing (`applyBeatorajaSkinSwitchIfActive`).
   */
  private refreshBeatorajaSkinOptionsGUI(args: {
    title: string;
    entryPath: string;
    header: BeatorajaSkinHeader;
    onApply: (updatedConfig: BeatorajaSkinConfig) => void;
  }): void {
    const config = this.deps.beatorajaSkinConfig(args.entryPath, args.header);
    const candidates = this.deps.collectBeatorajaFileCandidates(args.entryPath, args.header);
    const gui = this.ensureBeatorajaSkinOptionsGUI();
    gui.setSkin({
      title: args.title,
      // Forward the entry's stable path so `setSkin` can short-circuit when the same skin entry
      // is being reapplied (the round-trip after every controller tweak). Without this the GUI
      // tears down and rebuilds on every value change, snapping the panel back to its
      // initial collapsed state mid-edit.
      entryPath: args.entryPath,
      header: args.header,
      config,
      fileCandidates: candidates,
      onChange: (next) => {
        // Persist and notify the caller so it can re-mount the active scene with the new config.
        this.deps.beatorajaKitCaches.skinConfigs.set(args.entryPath, next);
        args.onApply(next);
      },
    });
  }

  /** Unfolds the panel, when the screen has one: a skin's own button for its options. */
  public open(): void {
    this.beatorajaSkinOptionsGUI?.open();
  }

  /** Takes the panel down: the beatoraja screen it was for has gone. */
  public clear(): void {
    this.beatorajaSkinOptionsGUI?.clear();
  }
}
