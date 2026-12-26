import { BEATORAJA_TEXT } from '../runtime-ids.ts';

/** What a skin's song texts read of a chart. */
export interface BeatorajaChartTextInput {
  readonly title?: string;
  readonly subtitle?: string;
  readonly genre?: string;
  readonly artist?: string;
  /** The sub-artist line: BMS `#SUBARTIST`, or bmson's `subartists` joined. */
  readonly subartist?: string;
  /** The hashes of the chart's file, in lowercase hex, when the host knows them. */
  readonly md5?: string;
  readonly sha256?: string;
  /** The difficulty table and its level the play was picked from, as they are listed. */
  readonly table?: { readonly name: string; readonly level: string };
}

/** What a skin's own texts read: the skin header's name and author. */
export interface BeatorajaSkinTextInput {
  readonly name?: string;
  readonly author?: string;
}

/** What the texts about the player's host read. */
export interface BeatorajaHostTextInput {
  /** The player's version. */
  readonly version?: string;
  /** The internet ranking's name and the player's name on it; absent offline. */
  readonly rankingName?: string;
  readonly rankingPlayerName?: string;
}

/** The non-empty parts joined with a space, as beatoraja's full title and full artist join them. */
export function joinBeatorajaText(...parts: readonly (string | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join(' ');
}

/**
 * A song text (`text[].ref`, `StringPropertyFactory`) of a chart, or `undefined` for another id: the title (10), the
 * subtitle (11), the full title (12, title and subtitle), the genre (13), the artist (14), the sub-artist (15) and the
 * full artist (16, artist and sub-artist), the hashes of its file (1030 MD5, 1031 SHA-256), and the difficulty table the
 * play was picked from: its name (1001), the level (1002) and both (1003). Each reads empty without a chart or without
 * the field. The folder (1000) reads empty off the select screen, as beatoraja's does.
 */
export function resolveBeatorajaChartText(
  id: number,
  chartEntry: BeatorajaChartTextInput | undefined,
): string | undefined {
  switch (id) {
    case BEATORAJA_TEXT.TITLE:
      return chartEntry?.title ?? '';
    case BEATORAJA_TEXT.SUBTITLE:
      return chartEntry?.subtitle ?? '';
    case BEATORAJA_TEXT.FULLTITLE:
      return joinBeatorajaText(chartEntry?.title, chartEntry?.subtitle);
    case BEATORAJA_TEXT.GENRE:
      return chartEntry?.genre ?? '';
    case BEATORAJA_TEXT.ARTIST:
      return chartEntry?.artist ?? '';
    case BEATORAJA_TEXT.SUBARTIST:
      return chartEntry?.subartist ?? '';
    case BEATORAJA_TEXT.FULLARTIST:
      return joinBeatorajaText(chartEntry?.artist, chartEntry?.subartist);
    case BEATORAJA_TEXT.SONG_HASH_MD5:
      return chartEntry?.md5 ?? '';
    case BEATORAJA_TEXT.SONG_HASH_SHA256:
      return chartEntry?.sha256 ?? '';
    case BEATORAJA_TEXT.TABLE_NAME:
      return chartEntry?.table?.name ?? '';
    case BEATORAJA_TEXT.TABLE_LEVEL:
      return chartEntry?.table?.level ?? '';
    case BEATORAJA_TEXT.TABLE_FULL:
      return joinBeatorajaText(chartEntry?.table?.name, chartEntry?.table?.level);
    case BEATORAJA_TEXT.DIRECTORY:
      return '';
    default:
      return undefined;
  }
}

/**
 * The player's name (2) and the target's (1 as the rival, 3 as the target, `StringPropertyFactory`), empty without one;
 * `undefined` for another id. beatoraja's rival is a player and its target may be a rank too; Be-Music has the target
 * alone, which stands for both.
 */
export function resolveBeatorajaPlayerText(
  id: number,
  names: { readonly playerName?: string; readonly targetName?: string },
): string | undefined {
  switch (id) {
    case BEATORAJA_TEXT.PLAYER:
      return names.playerName ?? '';
    case BEATORAJA_TEXT.RIVAL:
    case BEATORAJA_TEXT.TARGET:
      return names.targetName ?? '';
    default:
      return undefined;
  }
}

/**
 * The player's version (1010), the internet ranking's name (1020) and the player's name on it (1021), empty without
 * one; `undefined` for another id.
 */
export function resolveBeatorajaHostText(id: number, host: BeatorajaHostTextInput | undefined): string | undefined {
  switch (id) {
    case BEATORAJA_TEXT.VERSION:
      return host?.version ?? '';
    case BEATORAJA_TEXT.IR_NAME:
      return host?.rankingName ?? '';
    case BEATORAJA_TEXT.IR_USER_NAME:
      return host?.rankingPlayerName ?? '';
    default:
      return undefined;
  }
}

/** The skin's name (50) or author (51) text, empty when its header has none; `undefined` for another id. */
export function resolveBeatorajaSkinText(id: number, skin: BeatorajaSkinTextInput | undefined): string | undefined {
  switch (id) {
    case BEATORAJA_TEXT.SKIN_NAME:
      return skin?.name ?? '';
    case BEATORAJA_TEXT.SKIN_AUTHOR:
      return skin?.author ?? '';
    default:
      return undefined;
  }
}
