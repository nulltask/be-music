import {
  buildChartOptionTimeline,
  compileChartOptions,
  isChartPlayOptionDeclaration,
  type ChartOptionDiagnostic,
  type ChartOptionState,
  type ChartOptionStateCue,
  type ResolvedChart,
} from '@be-music/chart-model';
import type { NonstopStagePlacement } from './plan.ts';
import { toMicroseconds } from '../../microseconds.ts';

export interface NonstopChartOptionDiagnostic extends ChartOptionDiagnostic {
  stage: number;
  /** Unplaced source-chart time, when the diagnostic came from A6. `seconds` uses the course clock. */
  sourceSeconds?: number;
}

/** Place a stage's effective operations in its exclusive course window, including a trimmed initial selection. */
export function placeNonstopChartOptions(
  chart: ResolvedChart,
  placement: Pick<NonstopStagePlacement, 'offsetSeconds' | 'rate'>,
  window: { start: number; end: number },
  stage: number,
): { cues: ChartOptionStateCue[]; diagnostics: NonstopChartOptionDiagnostic[]; hasOperations: boolean } {
  const timeline = buildChartOptionTimeline(chart.source, chart.timing);
  const { program, diagnostics: compiledDiagnostics } = compileChartOptions(timeline);
  // One stitched play runs one ruleset and one arrangement, so a stage's RANDOM and gameplay CRAZY (#844) do not apply.
  const sourceDiagnostics: ChartOptionDiagnostic[] = [
    ...timeline.initial
      .filter(isChartPlayOptionDeclaration)
      .map((declaration) => ({ code: 'unsupported-option' as const, declaration })),
    ...compiledDiagnostics,
  ];
  const place = (seconds: number) => placement.offsetSeconds + seconds / placement.rate;
  const startUs = Math.max(0, toMicroseconds(window.start));
  const endUs = Number.isFinite(window.end) ? toMicroseconds(window.end) : Infinity;
  const freezeUs = chart.reversal ? toMicroseconds(chart.reversal.seconds) : Infinity;
  const placed = program.cues
    .filter((cue) => cue.timeUs <= freezeUs)
    .map((cue) => ({ timeUs: toMicroseconds(place(cue.timeUs / 1_000_000)), state: { ...cue.state } }));
  let initial: ChartOptionState = { ...program.initial };
  for (const cue of placed) {
    if (cue.timeUs > startUs) break;
    initial = { ...cue.state };
  }
  const cues = [
    { timeUs: startUs, state: initial },
    ...placed.filter((cue) => cue.timeUs > startUs && cue.timeUs < endUs),
  ];
  const diagnostics = sourceDiagnostics.flatMap((diagnostic): NonstopChartOptionDiagnostic[] => {
    const sourceSeconds = diagnostic.seconds;
    if (
      sourceSeconds !== undefined &&
      (sourceSeconds * 1_000_000 > freezeUs || place(sourceSeconds) * 1_000_000 >= endUs)
    )
      return [];
    return [
      {
        ...diagnostic,
        stage,
        seconds:
          sourceSeconds === undefined ? startUs / 1_000_000 : Math.max(startUs / 1_000_000, place(sourceSeconds)),
        ...(sourceSeconds !== undefined ? { sourceSeconds } : {}),
      },
    ];
  });
  return { cues, diagnostics, hasOperations: cues.some((cue) => Object.keys(cue.state).length > 0) };
}
