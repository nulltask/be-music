import { BEATORAJA_NUM } from '../runtime-ids.ts';
import type { BeatorajaChartFacts } from './inputs.ts';
import { beatorajaNoteKindNumber } from './note-kinds.ts';
import { beatorajaChartTotalReadout } from './score.ts';

/** What the numbers of a screen's chart read off a play: its facts and what its library entry says. */
export interface BeatorajaSongNumberInput {
  readonly facts?: Partial<BeatorajaChartFacts>;
  /** `#PLAYLEVEL`, as a number or as written. */
  readonly playLevel?: number | string;
  /** The header BPM, which stands in for a main, lowest or highest BPM the facts leave out. */
  readonly bpm?: number;
  /** The main BPM of the chart as played, over the facts' own. */
  readonly mainBPM?: number;
}

const positive = (bpm: number | undefined): number | undefined => (bpm !== undefined && bpm > 0 ? bpm : undefined);

/** Whether a number is a chart's level: 96, or a difficulty's own folder level (45-49), which beatoraja reads alike. */
export function isBeatorajaLevelNumber(id: number): boolean {
  return id === BEATORAJA_NUM.PLAYLEVEL || (id >= BEATORAJA_NUM.FOLDER_BEGINNER && id <= BEATORAJA_NUM.FOLDER_INSANE);
}

/** `#RANK` or the rank in percent (400); beatoraja's parser starts a chart without one at 2, NORMAL. */
export function beatorajaJudgeRankNumber(judgeRank: number | undefined): number {
  return judgeRank !== undefined && Number.isFinite(judgeRank) ? Math.trunc(judgeRank) : 2;
}

/** `#PLAYLEVEL` as a whole number: a number truncated, text parsed; `undefined` without a readable one. */
export function beatorajaPlayLevelNumber(level: number | string | undefined): number | undefined {
  const parsed = typeof level === 'number' ? Math.trunc(level) : Number.parseInt(level ?? '', 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * The numbers of the chart a decide or a result screen is about (`SongData`, `SongInformation`): the BPMs (90-92),
 * truncated as beatoraja's `int`s, `#PLAYLEVEL` (96 and 45-49, 0 without a readable one), the judge rank (400), the
 * `#TOTAL` (368), the length (1163 / 1164), the note kinds and the densities (350-353, 360-365). `undefined` for another id, or for one the
 * chart does not say.
 */
export function beatorajaSongNumber(id: number, song: BeatorajaSongNumberInput): number | undefined {
  const facts = song.facts;
  if (isBeatorajaLevelNumber(id)) return beatorajaPlayLevelNumber(song.playLevel) ?? 0;
  const whole = (bpm: number | undefined): number | undefined => (bpm !== undefined ? Math.trunc(bpm) : undefined);
  switch (id) {
    case BEATORAJA_NUM.MAINBPM:
      return whole(positive(song.mainBPM) ?? positive(facts?.mainBPM) ?? song.bpm);
    case BEATORAJA_NUM.MAXBPM:
      return whole(facts?.bpmRange?.max ?? song.bpm);
    case BEATORAJA_NUM.MINBPM:
      return whole(facts?.bpmRange?.min ?? song.bpm);
    case BEATORAJA_NUM.JUDGERANK:
      return beatorajaJudgeRankNumber(facts?.judgeRank);
    case BEATORAJA_NUM.BMS_TOTAL:
      return beatorajaChartTotalReadout(undefined, facts?.total);
    case BEATORAJA_NUM.SONGLENGTH_MINUTE:
    case BEATORAJA_NUM.SONGLENGTH_SECOND:
      return beatorajaSongLength(id, facts?.lengthSeconds);
    default:
      return facts !== undefined ? beatorajaNoteKindNumber(id, facts) : undefined;
  }
}

/** The song length's minutes, which wrap at an hour as beatoraja's do (`% 60`), or its seconds. */
export function beatorajaSongLength(id: number, seconds: number | undefined): number | undefined {
  if (seconds === undefined || !Number.isFinite(seconds)) return undefined;
  return id === BEATORAJA_NUM.SONGLENGTH_MINUTE ? Math.floor(seconds / 60) % 60 : Math.floor(seconds) % 60;
}
