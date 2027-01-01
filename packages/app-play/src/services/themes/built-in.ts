// The Be-Music Skin the built-in family draws with: the one the Options dialog picked (`guiState.builtInSkin`), the
// player's values for its settings, and the skins added while the page is open.

import type { BuiltInKit } from '@be-music/player-browser/host';
import type { BeMusicSkin } from '@be-music/player-skin-sdk';
import type { SkinSettingsStore } from '../../skin-settings.ts';
import { playerLang } from '../../player-copy.ts';
import type { PlayerGUIState } from '../../types.ts';
import { BE_MUSIC_SKINS, loadSkinFonts } from '../built-in-skins.ts';

export interface BuiltInThemeServiceOptions {
  /** The Options dialog's state: the built-in skin picked (`builtInSkin`) and how much motion skins show (`skinEffects`). */
  readonly guiState: Pick<PlayerGUIState, 'builtInSkin' | 'skinEffects'>;
  readonly skinSettings: SkinSettingsStore;
  readonly setStatus: (text: string) => void;
  /** Switches to the skin `id`: it is stored, and the select screen is made again with it. */
  readonly handleBuiltInSkinChange: (id: string) => void;
}

/** The Be-Music Skin the built-in screens draw with, the player's settings for each skin, and adding skins. */
export class BuiltInThemeService {
  /** Each Be-Music Skin's `settings` values by skin id, handed to its scenes. */
  public readonly skinSettings: SkinSettingsStore;
  private readonly guiState: BuiltInThemeServiceOptions['guiState'];
  private readonly setStatus: BuiltInThemeServiceOptions['setStatus'];
  private readonly handleBuiltInSkinChange: BuiltInThemeServiceOptions['handleBuiltInSkinChange'];

  public constructor(options: BuiltInThemeServiceOptions) {
    this.guiState = options.guiState;
    this.skinSettings = options.skinSettings;
    this.setStatus = options.setStatus;
    this.handleBuiltInSkinChange = options.handleBuiltInSkinChange;
  }

  /** The Be-Music Skin the default-family scenes render with. */
  public get beMusicSkin(): BeMusicSkin {
    return BE_MUSIC_SKINS.resolve(this.guiState.builtInSkin);
  }

  /** Registers `skin` (validated), loads its fonts, and switches to it; reports why when it is refused. */
  public addBeMusicSkin(skin: BeMusicSkin): void {
    const problems = BE_MUSIC_SKINS.add(skin);
    if (problems.length > 0) {
      this.setStatus(`Skin "${skin.id}" was not added: ${problems.join('; ')}`);
      return;
    }
    loadSkinFonts(skin);
    this.handleBuiltInSkinChange(skin.id);
    this.setStatus(`Added skin ${skin.label} ${skin.version} by ${skin.author.name}`);
  }

  /**
   * Imports a skin module from `url` and adds its default export. A skin is code that runs with this page's full
   * access, so the user confirms the source first.
   */
  public async addBeMusicSkinFromURL(url: string): Promise<void> {
    const trimmed = url.trim();
    if (!trimmed) {
      this.setStatus('Enter the URL of a skin module first');
      return;
    }
    if (
      !window.confirm(
        `Load the skin at ${trimmed}?\n\nA skin is code that runs with full access to this page. Only load skins you trust.`,
      )
    ) {
      return;
    }
    try {
      const module = (await import(/* @vite-ignore */ trimmed)) as { default?: BeMusicSkin };
      if (!module.default) {
        this.setStatus('That module has no default export to use as a skin');
        return;
      }
      this.addBeMusicSkin(module.default);
    } catch (error) {
      this.setStatus(`Could not load the skin: ${(error as Error).message}`);
    }
  }

  /** The stored values for the active Be-Music Skin's settings, as handed to its scenes (`beMusicSkinSettings`). */
  public get beMusicSkinSettings(): Readonly<Record<string, unknown>> | undefined {
    return this.skinSettings.get(this.beMusicSkin.id);
  }

  /**
   * The kit the built-in scenes draw with: the active Be-Music Skin, its stored settings, the effect level and the
   * player's language.
   */
  public get builtInKit(): BuiltInKit {
    return {
      family: 'built-in',
      skin: this.beMusicSkin,
      settings: this.beMusicSkinSettings,
      effects: this.guiState.skinEffects,
      lang: playerLang(),
    };
  }

  /** Canvas video capture needs a skin that draws both the play and the result on the stage. */
  public get recordableKit(): BuiltInKit {
    const kit = this.builtInKit;
    if (!kit.skin.dom?.gameplay && !kit.skin.dom?.result) return kit;
    const skin = BE_MUSIC_SKINS.resolve('synesthesia');
    return { ...kit, skin, settings: this.skinSettings.get(skin.id) };
  }
}
