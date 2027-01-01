// The skin family the player draws with, switched from the Options dialog or by a skin dropped. A beatoraja theme
// dropped earlier loads as its family is first picked, which takes a moment, so a switch belongs to a request
// (`Latest`): the family asked for last is the one that stays, whichever theme loads last.

import type { PlayScene } from '@be-music/player-browser/host';
import type { SkinFamilyId } from '@be-music/player-browser/skin';
import { Latest } from '../latest.ts';
import type { PlayerGUIState, PlayerRouter, SkinFamilyOverride } from '../types.ts';
import type { SelectRoute } from './routes/select.ts';

/** What a skin-family switch reaches of the app. */
export interface SkinFamilySwitchDeps {
  readonly router: Pick<PlayerRouter, 'current' | 'play' | 'begin'>;
  readonly selectRoute: Pick<SelectRoute, 'dropSelect' | 'showSelect'>;
  readonly guiState: Pick<PlayerGUIState, 'skinFamilyOverride'>;
  /** Loads the theme a family's drop left waiting, if one is. */
  readonly activatePendingTheme: { readonly lr2: () => void; readonly beatoraja: () => Promise<void> };
  /** Shows the family in the Options dialog. */
  readonly showSkinSystem: (family: SkinFamilyOverride) => void;
  /** Draws the play on the stage with the family in force. */
  readonly switchPlayFamily: (play: PlayScene) => Promise<void>;
}

export class SkinFamilySwitch {
  private readonly deps: SkinFamilySwitchDeps;
  private readonly switches = new Latest();
  /** The last restore asked for, which the next one waits for. */
  private lastRestore: Promise<void> = Promise.resolve();

  public constructor(deps: SkinFamilySwitchDeps) {
    this.deps = deps;
  }

  /**
   * Applies a pick in the Options dialog. While a play is on the stage, that play draws with the new family and keeps
   * its chart. Otherwise the select screen is made again for the family the pick gives, in a navigation begun with the
   * pick: a chart started while a theme loads keeps the stage, and the select screen takes the family on its return.
   */
  public async pick(value: SkinFamilyOverride): Promise<void> {
    const { router, selectRoute } = this.deps;
    const navigation = this.playOnStage() === undefined ? router.begin() : undefined;
    if (!(await this.install(value))) return;
    if (navigation === undefined) {
      const play = this.playOnStage();
      if (play !== undefined) return this.deps.switchPlayFamily(play);
      // The play ended as the theme loaded. Its result stays up; a select screen already back is made again.
      if (router.current?.identity.kind !== 'select') return;
    }
    const shown = navigation ?? router.begin();
    await selectRoute.dropSelect();
    await selectRoute.showSelect(shown);
  }

  /**
   * Applies a confirmed skin drop. While a play is on the stage, that play draws with the new family and keeps its
   * chart. Otherwise the select scene is released so the next `showSelect` builds it for the new family.
   */
  public async drop(family: SkinFamilyId): Promise<void> {
    if (family !== 'lr2' && family !== 'beatoraja') return;
    if (!(await this.install(family))) return;
    const play = this.playOnStage();
    await (play !== undefined ? this.deps.switchPlayFamily(play) : this.deps.selectRoute.dropSelect());
  }

  /**
   * Puts the picked family in force from a remembered folder's skins of `families`. The first select screen can already
   * be showing by then. Folders that finish together take turns: one would otherwise drop the select screen another is
   * making again, and leave the stage empty.
   */
  public restore(families: ReadonlySet<SkinFamilyId>): Promise<void> {
    const restored = this.lastRestore.then(() => this.restoreNow(families));
    this.lastRestore = restored.catch(() => undefined);
    return restored;
  }

  private async restoreNow(families: ReadonlySet<SkinFamilyId>): Promise<void> {
    const { guiState, router } = this.deps;
    const family = guiState.skinFamilyOverride;
    if (family === 'auto' || family === 'default' || !families.has(family)) return;
    if (router.current?.identity.kind === 'select') await this.pick(family);
    else await this.drop(family);
  }

  /** Puts `value` in force once its theme has loaded; `false` when another switch has been asked for since. */
  private async install(value: SkinFamilyOverride): Promise<boolean> {
    const request = this.switches.begin();
    const { activatePendingTheme, guiState, showSkinSystem } = this.deps;
    if (value === 'lr2') activatePendingTheme.lr2();
    else if (value === 'beatoraja') await activatePendingTheme.beatoraja();
    if (!request.current) return false;
    guiState.skinFamilyOverride = value;
    showSkinSystem(value);
    return true;
  }

  private playOnStage(): PlayScene | undefined {
    const { play, current } = this.deps.router;
    return play !== undefined && current === play ? play : undefined;
  }
}
