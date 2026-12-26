import type { CourseView } from '@be-music/player-scene-model';
import { resolveBeatorajaCourseText } from './course.ts';
import {
  resolveBeatorajaSkinText,
  resolveBeatorajaChartText,
  resolveBeatorajaHostText,
  resolveBeatorajaPlayerText,
  type BeatorajaSkinTextInput,
  type BeatorajaChartTextInput,
  type BeatorajaHostTextInput,
} from './chart-text.ts';

/** What a play skin's texts read. */
export interface BeatorajaPlayTextInput {
  /** The chart being played. */
  readonly chart?: BeatorajaChartTextInput;
  readonly skin?: BeatorajaSkinTextInput;
  readonly host?: BeatorajaHostTextInput;
  /** The running course, when the play is one of its stages. */
  readonly course?: CourseView;
  /** The player's name (text 2). */
  readonly playerName?: string;
  /** The name of the score the play runs against (texts 1 and 3). */
  readonly targetName?: string;
}

/**
 * A play skin's text (`text[].ref`): the running course's stage titles (150-159), the player's and the target's names,
 * the chart's song texts, the skin's own and the host's; `undefined` for another id.
 */
export function resolveBeatorajaPlayText(id: number, input: BeatorajaPlayTextInput): string | undefined {
  if (input.course !== undefined) {
    const courseText = resolveBeatorajaCourseText(id, input.course);
    if (courseText !== undefined) return courseText;
  }
  return (
    resolveBeatorajaPlayerText(id, input) ??
    resolveBeatorajaChartText(id, input.chart) ??
    resolveBeatorajaSkinText(id, input.skin) ??
    resolveBeatorajaHostText(id, input.host)
  );
}
