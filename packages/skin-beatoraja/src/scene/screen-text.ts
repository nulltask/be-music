import {
  formatGaugeLabel,
  scoreTargetLabel,
  SCORE_TARGET_IDS,
  type BrowseSort,
  type PlayOptions,
} from '@be-music/player-scene-model';
import { BEATORAJA_TEXT } from '../runtime-ids.ts';
import {
  resolveBeatorajaHostText,
  resolveBeatorajaSkinText,
  type BeatorajaHostTextInput,
  type BeatorajaSkinTextInput,
} from './chart-text.ts';
import { beatorajaNoteVisibilityLabel } from './option-buttons.ts';
import { beatorajaSortIndex } from './list-buttons.ts';

/** What the texts every screen shows read. */
export interface BeatorajaScreenTextInput {
  readonly skin?: BeatorajaSkinTextInput;
  /** The player's version, and the internet ranking it reads. */
  readonly host?: BeatorajaHostTextInput;
  /** The player's options: the song list's filters and sort, the HIDDEN / SUDDEN modes and the target. */
  readonly options?: Partial<PlayOptions>;
  /** The judge ruleset the play runs or ran under; empty texts without one. */
  readonly judgeRuleset?: string;
  /** What a result was scored under: its gauge and its EX score. The result screen's alone. */
  readonly result?: { readonly gaugeType?: string; readonly exScore: number; readonly notes: number };
}

/** `BarSorter`'s names, in the order of the SORT button's images. */
const SORT_NAMES = ['TITLE', 'ARTIST', 'BPM', 'LENGTH', 'LEVEL', 'CLEAR', 'SCORE', 'MISSCOUNT'] as const;

/** The name of a sort: `BarSorter`'s one of the image the SORT button shows, and its LASTUPDATE for the last play. */
function sortName(sort: BrowseSort): string {
  return sort === 'LASTPLAY' ? 'LASTUPDATE' : (SORT_NAMES[beatorajaSortIndex(sort)] ?? '');
}

/** The names of the judge rulesets. */
const RULESET_NAMES: Readonly<Record<string, string>> = {
  lr2: 'Lunatic Rave 2',
  beatoraja: 'beatoraja',
  ____: 'That-Which-Must-Not-Be-Named',
  plugout: 'plugout',
};

function rulesetName(judgeRuleset: string | undefined): string {
  return judgeRuleset !== undefined ? (RULESET_NAMES[judgeRuleset] ?? judgeRuleset) : '';
}

/** The name of the target `offset` places after the one set in the list of targets, wrapping. */
function targetName(options: Partial<PlayOptions>, offset: number): string {
  const { scoreTarget } = options;
  if (scoreTarget === undefined) return '';
  const count = SCORE_TARGET_IDS.length;
  const index = SCORE_TARGET_IDS.indexOf(scoreTarget);
  return index < 0
    ? ''
    : scoreTargetLabel(SCORE_TARGET_IDS[(index + offset + count) % count]!, options.scoreTargetRate);
}

/** The texts of the player's options: the filters and the sort, the HIDDEN / SUDDEN modes and the targets around. */
function optionText(id: number, options: Partial<PlayOptions>): string | undefined {
  switch (id) {
    case BEATORAJA_TEXT.MODE:
      return options.keysFilter === undefined || options.keysFilter === 'ALL'
        ? 'ALL'
        : options.keysFilter.replace(/^KEYS_(\d+)$/, '$1KEY');
    case BEATORAJA_TEXT.SORT:
      return sortName(options.sort ?? 'OFF');
    case BEATORAJA_TEXT.DIFFICULTY:
      return options.difficultyFilter ?? 'ALL';
    case BEATORAJA_TEXT.NOTE_VISIBILITY_1P:
      return beatorajaNoteVisibilityLabel(options, '1P');
    case BEATORAJA_TEXT.NOTE_VISIBILITY_2P:
      return beatorajaNoteVisibilityLabel(options, '2P');
    case BEATORAJA_TEXT.CHART_REPLICATION:
      return 'NONE';
  }
  const previous = id - BEATORAJA_TEXT.TARGET_NAME_PREVIOUS;
  if (previous >= 0 && previous < 10) return targetName(options, previous - 10);
  const next = id - BEATORAJA_TEXT.TARGET_NAME_NEXT;
  return next >= 0 && next < 10 ? targetName(options, next + 1) : undefined;
}

/** What a result was scored under (`MusicResult.getDisplayScoringSummary`). */
function scoringSummary({ judgeRuleset, result }: BeatorajaScreenTextInput): string {
  if (result === undefined || judgeRuleset === undefined) return '';
  const gaugeName = formatGaugeLabel(result.gaugeType);
  const gauge = gaugeName !== undefined ? ` / ${gaugeName}` : '';
  return `Primary: ${rulesetName(judgeRuleset)}${gauge} / SCORE ${result.exScore} / ${result.notes * 2}`;
}

/**
 * A text no screen owns (`StringPropertyFactory`), `undefined` for another id:
 *
 * - the skin's name and author (50, 51);
 * - the song list's key filter, sort and difficulty filter (60-62), each side's HIDDEN / SUDDEN mode (84 / 85), the
 *   replication of a rival's chart options (86), which Be-Music has not, and the targets around the one set (200-219);
 * - the player's version (1010), the internet ranking's name (1020) and the player's name on it (1021);
 * - the judge ruleset (1011-1013, one for all three) and, on a result, what it was scored under (1014, 1015). beatoraja
 *   scores a play under several rules at once; Be-Music's play has one.
 */
export function resolveBeatorajaScreenText(id: number, input: BeatorajaScreenTextInput): string | undefined {
  switch (id) {
    case BEATORAJA_TEXT.PRIMARY_SCORING_RULE:
    case BEATORAJA_TEXT.DISPLAY_SCORING_RULE:
    case BEATORAJA_TEXT.CONFIGURED_PRIMARY_SCORING_RULE:
      return rulesetName(input.judgeRuleset);
    case BEATORAJA_TEXT.SCORING_RULE:
      return scoringSummary(input);
    case BEATORAJA_TEXT.PRIMARY_SCORING_DETAILS: {
      const name = input.result !== undefined ? rulesetName(input.judgeRuleset) : '';
      return name === '' ? '' : `${name} → ${name}`;
    }
    default:
      return (
        resolveBeatorajaSkinText(id, input.skin) ??
        resolveBeatorajaHostText(id, input.host) ??
        optionText(id, input.options ?? {})
      );
  }
}
