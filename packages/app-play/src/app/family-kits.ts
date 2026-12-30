import type { ResolvedPlayChart } from '@be-music/player-engine';
// Which family draws each screen, and the kit it draws with: the Options dialog's "Skin system" pick, or the auto chain
// (beatoraja → LR2 → built-in), over what the theme services have loaded (`family-dispatch.ts`).

import type { DecideSceneKit, PlaySceneKit, SelectSceneKit } from '@be-music/player-browser/host';
import { prepareLR2DecideVideos, type SkinFamilyId } from '@be-music/player-browser/skin';
import type { BeatorajaLuaRuntimeContext } from '@be-music/skin-beatoraja';
import { pickLR2PlaySkin } from '@be-music/skin-lr2';
import {
  resolveListedChart,
  type LibraryChart,
  type LibraryCourse,
  type SystemSoundSet,
} from '@be-music/player-scene-model';
import { resolveLR2GradeCoursePlaySettings } from '@be-music/player-engine/course';
import type { BeMusicReplay } from '@be-music/player-engine/replay';
import type { CourseStagePlay } from '../course-flow.ts';
import { pickActiveFamilyForScene, type FamilyDispatchState } from '../family-dispatch.ts';
import type { BeatorajaPlayEntry, BeatorajaThemeService } from '../services/themes/beatoraja.ts';
import type { BuiltInThemeService } from '../services/themes/built-in.ts';
import type { LR2ThemeService } from '../services/themes/lr2.ts';
import type { PlayerGUIState } from '../types.ts';

export interface FamilyKitsOptions {
  /** The LR2 theme: its skins and its select sounds. */
  readonly lr2: Pick<
    LR2ThemeService,
    'playSkins' | 'selectSkin' | 'decideSkin' | 'resultSkin' | 'selectSoundSet' | 'startingSkin'
  >;
  /** The beatoraja theme: its entries loaded as kits, and its select sounds. */
  readonly beatoraja: Pick<
    BeatorajaThemeService,
    'beatorajaTheme' | 'loadBeatorajaPlayKit' | 'loadBeatorajaDecideKit' | 'selectSoundSet'
  >;
  /** The Be-Music Skin the built-in family draws with. */
  readonly builtIn: Pick<BuiltInThemeService, 'beMusicSkin' | 'builtInKit'> &
    Partial<Pick<BuiltInThemeService, 'recordableKit'>>;
  /** The Options dialog's "Skin system" pick (`skinFamilyOverride`) and the battle mode, which picks the LR2 play skin. */
  readonly guiState: Pick<PlayerGUIState, 'skinFamilyOverride' | 'battleMode'> &
    Partial<Pick<PlayerGUIState, 'judgeRuleset' | 'recordGameplay'>>;
}

/** The kit a play is drawn with, and on a beatoraja theme the play entry it was loaded from. */
export interface ResolvedPlayKit {
  readonly kit: PlaySceneKit;
  /** The beatoraja theme's play entry, which the play puts in force as it takes the stage (`activeBeatorajaPlay`). */
  readonly beatorajaPlay?: BeatorajaPlayEntry;
}

/** The family each screen is drawn by, and its kit, from the theme services and the "Skin system" pick. */
export class FamilyKits {
  private readonly lr2: FamilyKitsOptions['lr2'];
  private readonly beatoraja: FamilyKitsOptions['beatoraja'];
  private readonly builtIn: FamilyKitsOptions['builtIn'];
  private readonly guiState: FamilyKitsOptions['guiState'];

  public constructor(options: FamilyKitsOptions) {
    this.lr2 = options.lr2;
    this.beatoraja = options.beatoraja;
    this.builtIn = options.builtIn;
    this.guiState = options.guiState;
  }

  /**
   * Bundle the theme services' skins and the "Skin system" pick into the {@link FamilyDispatchState} shape consumed by
   * `family-dispatch.ts`. Built per call (cheap — a half-dozen direct references) so the pure helpers can stay
   * unaware of where the state lives.
   */
  public familyDispatchState(): FamilyDispatchState {
    return {
      beatorajaTheme: this.beatoraja.beatorajaTheme,
      selectSkin: this.lr2.selectSkin,
      decideSkin: this.lr2.decideSkin,
      resultSkin: this.lr2.resultSkin,
      playSkins: this.lr2.playSkins,
      skinFamilyOverride: this.guiState.skinFamilyOverride,
    };
  }

  /**
   * The select screen's sounds as a `SystemSoundSet` for the family drawing it: a beatoraja theme's cues and select BGM
   * (by path, read from the theme's files; its decide sound plays on its decide screen), or the LR2 theme's select BGM,
   * decide jingle and cues (by bytes); none without a theme.
   */
  public selectSoundSet(family: SelectSceneKit['family']): SystemSoundSet {
    return family === 'beatoraja' ? this.beatoraja.selectSoundSet() : this.lr2.selectSoundSet();
  }

  /** Gets the videos of the LR2 decide screen ready, when that screen follows the select screen about to load. */
  public prepareDecideVideos(): void {
    const { decideSkin } = this.lr2;
    if (decideSkin === undefined || pickActiveFamilyForScene(this.familyDispatchState(), 'decide') !== 'lr2') return;
    prepareLR2DecideVideos(decideSkin);
  }

  /**
   * The kit the decide splash of `family` is drawn with, or `undefined` for no splash: the beatoraja theme's decide
   * entry, the LR2 theme's decide skin, or the Be-Music Skin's decide screen. A Be-Music Skin's decide screen hands over
   * to the LR2 / default gameplay preloaded behind it, so it is skipped when the play itself runs on a beatoraja theme.
   * `loadState` is what a beatoraja skin reads of the play as it loads (`createBeatorajaDecideLoadState`).
   */
  public async decideKitFor(
    family: SkinFamilyId,
    chartEntry: LibraryChart,
    playsOnBeatoraja: boolean,
    loadState?: BeatorajaLuaRuntimeContext,
  ): Promise<DecideSceneKit | undefined> {
    switch (family) {
      case 'beatoraja':
        return this.beatoraja.loadBeatorajaDecideKit(chartEntry, loadState);
      case 'lr2':
        return this.lr2.decideSkin !== undefined
          ? { family: 'lr2', skin: this.lr2.startingSkin(this.lr2.decideSkin) }
          : undefined;
      case 'default':
        return this.builtIn.beMusicSkin.decide !== undefined && !playsOnBeatoraja ? this.builtIn.builtInKit : undefined;
    }
  }

  /**
   * The kit `song` plays with, for the gameplay family the Options dialog's "Skin family" pick (or the auto chain) gives it:
   *
   * - **beatoraja** (`playsOnBeatoraja`, a replay and a stitched NONSTOP chart included) → the theme's play entry
   *   (`loadBeatorajaPlayKit`), with the entry; `undefined` when it cannot be loaded.
   * - **LR2** with a play skin for the chart's key mode → an LR2 kit with that skin (parsed again with the course's ops
   *   for a course stage or a NONSTOP run), and the theme's 9-keys skin, whose Pop'n green wide note at index 3 is drawn
   *   over each invisible note when {@link PlayerGUIState.showInvisibleNotes} is on.
   * - otherwise → the built-in kit with the active Be-Music Skin.
   *
   * Nothing is put in force here: the play may load behind a decide screen that is backed out of.
   */
  public async resolvePlayKit(
    chartEntry: LibraryChart,
    overrides: {
      courseStage?: CourseStagePlay;
      nonstop?: { readonly course: LibraryCourse };
      replay?: BeMusicReplay;
      preResolved?: ResolvedPlayChart;
    },
  ): Promise<ResolvedPlayKit | undefined> {
    if (this.playsOnBeatoraja(chartEntry)) {
      const loaded = await this.beatoraja.loadBeatorajaPlayKit(chartEntry);
      return loaded !== undefined
        ? {
            kit: loaded.kit,
            beatorajaPlay: { entryPath: loaded.entryPath, header: loaded.header, variant: loaded.variant },
          }
        : undefined;
    }
    // Picking `'default'` from the Options dialog strips the LR2 skin even when one is loaded for this chart.
    const gameplayFamily = pickActiveFamilyForScene(this.familyDispatchState(), 'gameplay', chartEntry);
    // A battle mode plays on the converted chart's skin (LR2's BATTLE play skin for two players); a replay on its own.
    const definition = overrides.nonstop?.course.definition ?? overrides.courseStage?.definition;
    const picked = { battleMode: this.guiState.battleMode };
    const battle = {
      battleMode: overrides.replay
        ? (overrides.replay.play.battle?.mode ?? 'OFF')
        : (definition === undefined ? picked : resolveLR2GradeCoursePlaySettings(definition, picked)).battleMode,
      judgeRuleset: overrides.replay?.play.rules.ruleset ?? this.guiState.judgeRuleset,
      course: overrides.courseStage !== undefined || overrides.nonstop !== undefined,
    };
    // Without a decide screen's draws, the lanes are the listed chart's: a `#CONDITIONAL` default can add some.
    const skinChart = { ...chartEntry, chart: overrides.preResolved?.chart ?? resolveListedChart(chartEntry.chart) };
    const playSkin = gameplayFamily === 'lr2' ? pickLR2PlaySkin(this.lr2.playSkins, skinChart, battle) : undefined;
    if (playSkin === undefined) {
      const { builtInKit, recordableKit } = this.builtIn;
      return { kit: this.guiState.recordGameplay ? (recordableKit ?? builtInKit) : builtInKit };
    }
    const invisibleNoteSkin = this.lr2.playSkins['9'];
    return {
      kit: {
        family: 'lr2',
        skin: this.lr2.startingSkin(playSkin),
        ...(invisibleNoteSkin !== undefined ? { invisibleNoteSkin } : {}),
      },
    };
  }

  /**
   * Whether a play of `song` runs on the beatoraja play screen: the gameplay family says so, whatever the play is (a
   * replay and a stitched NONSTOP chart included: the play session carries the replay arrangement and the per-stage
   * audio for every family). Every path into gameplay — `playChart`, and the decide splash deciding what to preload — asks
   * this one question.
   */
  public playsOnBeatoraja(chartEntry: LibraryChart): boolean {
    return pickActiveFamilyForScene(this.familyDispatchState(), 'gameplay', chartEntry) === 'beatoraja';
  }
}
