import { DEFAULT_TEXT_FONT, type BeMusicSkin } from '@be-music/player-skin-sdk';
import { ACCENT, DANGER, FONT, PANEL } from './plain/theme.ts';
import { SYN_CYAN, SYN_DISPLAY_FONT, SYN_GLASS, SYN_MAGENTA } from './synesthesia/style.ts';

/**
 * The BPM-change warning's look. The source's blue for a rising tempo and red for a falling one stay; a skin gives its
 * own blue and red (the ones its FAST and SLOW take), type and a frame like its panels', so the box reads as part of it.
 * The display-area readouts take the same type and frame (`DisplayAreaInfoStyle`). Lengths are in units of the text size.
 */
export interface BPMChangeWarningStyle {
  /** A CSS font family list, used by Canvas and DOM skins alike. */
  readonly fontFamily: string;
  readonly fontWeight: '500' | '600' | '700' | '800' | '900';
  readonly letterSpacing: number;
  readonly rising: number;
  readonly falling: number;
  readonly background: number;
  readonly backgroundAlpha: number;
  readonly borderWidth: number;
  readonly radius: number;
}

/** The look on a skin that names none: the framed monospace box of the introduction. */
export const DEFAULT_BPM_CHANGE_WARNING_STYLE: BPMChangeWarningStyle = {
  fontFamily: 'monospace',
  fontWeight: '700',
  letterSpacing: 0,
  rising: 0x4aa8ff,
  falling: 0xff5a5a,
  background: 0x000000,
  backgroundAlpha: 0.65,
  borderWidth: 0.125,
  radius: 0.15,
};

/** What the player does around a Be-Music Skin, for the matters that the public skin API has no field for. */
export interface BeMusicSkinFeatures {
  /** The skin draws each side's LIFT, and its play takes the lane cover keys. */
  readonly drawsLift: boolean;
  /** The player draws the BPM-change warning over the skin, in this look. */
  readonly bpmChangeWarning: BPMChangeWarningStyle;
  /** The select screen's own controls run along the bottom of its stage, so a host puts its panels below the stage. */
  readonly selectControlsAtBottom: boolean;
}

/** An added skin (`BeMusicSkinRegistry.add`) says nothing of these, so the player keeps to what suits any skin. */
export const ADDED_SKIN_FEATURES: BeMusicSkinFeatures = {
  drawsLift: false,
  bpmChangeWarning: DEFAULT_BPM_CHANGE_WARNING_STYLE,
  selectControlsAtBottom: false,
};

/** The skins of `built-in.ts`. One added here does not compile until it has its features below and its skin there. */
export type BuiltInSkinId = 'synesthesia' | 'plain' | 'native';

/**
 * Each built-in skin's features. They are apart from the skins because the play view reads them, and a page that draws
 * a skin of its own (the embed) should not load the built-in ones for it.
 */
const BUILT_IN_SKIN_FEATURES: Readonly<Record<BuiltInSkinId, BeMusicSkinFeatures>> = {
  synesthesia: {
    drawsLift: true,
    // Wide technical numerals, electric blue and magenta, a sharp hairline frame on its dark glass.
    bpmChangeWarning: {
      fontFamily: SYN_DISPLAY_FONT,
      fontWeight: '700',
      letterSpacing: 0.08,
      rising: SYN_CYAN,
      falling: SYN_MAGENTA,
      background: SYN_GLASS,
      backgroundAlpha: 0.75,
      borderWidth: 0.06,
      radius: 0,
    },
    selectControlsAtBottom: true,
  },
  plain: {
    drawsLift: true,
    // The system sans-serif at its label weight, on its panel colour, with a square hairline frame.
    bpmChangeWarning: {
      fontFamily: FONT,
      fontWeight: '800',
      letterSpacing: 0,
      rising: Number.parseInt(ACCENT.slice(1), 16),
      falling: Number.parseInt(DANGER.slice(1), 16),
      background: Number.parseInt(PANEL.slice(1), 16),
      backgroundAlpha: 0.9,
      borderWidth: 0.08,
      radius: 0.12,
    },
    selectControlsAtBottom: false,
  },
  native: {
    drawsLift: true,
    // The page's sans-serif on a soft dark chip with rounded corners, as its HUD panels.
    bpmChangeWarning: {
      fontFamily: DEFAULT_TEXT_FONT,
      fontWeight: '700',
      letterSpacing: 0,
      rising: 0x8ab8ff,
      falling: 0xff8a8a,
      background: 0x101014,
      backgroundAlpha: 0.8,
      borderWidth: 0.07,
      radius: 0.4,
    },
    selectControlsAtBottom: false,
  },
};

const FEATURES_BY_ID: ReadonlyMap<string, BeMusicSkinFeatures> = new Map(Object.entries(BUILT_IN_SKIN_FEATURES));

/** The features of `skin`: a built-in skin's own, {@link ADDED_SKIN_FEATURES} for any other. */
export function resolveBeMusicSkinFeatures(skin: Pick<BeMusicSkin, 'id'>): BeMusicSkinFeatures {
  return FEATURES_BY_ID.get(skin.id) ?? ADDED_SKIN_FEATURES;
}
