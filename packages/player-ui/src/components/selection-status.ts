import {
  canStartCourse,
  describeChartAvailability,
  describeChartUnavailability,
  formatPlayVariantLabel,
  resolveDifficultyName,
  type BeMusicClearLamp,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';

interface SelectionStatus {
  kind: string;
  facts: string;
  availability: string;
  action: 'disabled' | 'play' | 'details';
}

/** Shared by the focused row's accessible name and the visible details panel. */
export function selectionStatus(
  entry: LibraryEntry,
  ja: boolean,
  lamp?: BeMusicClearLamp,
  rival?: BeMusicClearLamp,
): SelectionStatus {
  if (entry.kind === 'folder')
    return { kind: ja ? 'フォルダ' : 'Folder', facts: '', availability: '', action: 'disabled' };
  const lang = ja ? 'ja' : 'en';
  if (entry.kind === 'course') {
    const { course } = entry;
    const kind = ja ? 'コース' : 'Course';
    if (course.newCourse || course.randomMix) return { kind, facts: '', availability: '', action: 'play' };
    if (!canStartCourse(course))
      return { kind, facts: '', availability: ja ? '開始不可' : 'Cannot start', action: 'details' };
    return {
      kind,
      facts: '',
      availability: course.playable
        ? ja
          ? 'プレイ可能'
          : 'Playable'
        : (describeChartAvailability({ availability: 'online' }, lang) ?? ''),
      action: 'play',
    };
  }
  const { chart } = entry;
  const kind = ja ? '譜面' : 'Chart';
  const availability = describeChartAvailability(chart, lang) ?? '';
  // These table entries open a resolver. Their placeholders cannot tell us the chart's key mode.
  if (chart.availability === 'candidates' || chart.availability === 'looking' || chart.availability === 'unresolved') {
    return { kind, facts: '', availability, action: 'details' };
  }
  const obstacle = describeChartUnavailability(chart, lang);
  const action = obstacle && chart.unavailableReason !== 'unreachable' ? 'disabled' : 'play';
  const known = chart.chart && chart.availability !== 'unavailable';
  const mode = known ? formatPlayVariantLabel(chart) : undefined;
  const difficulty = known ? resolveDifficultyName(chart) : undefined;
  const facts = [
    mode,
    difficulty === 'UNSPECIFIED' ? undefined : difficulty,
    lamp && (ja ? 'ランプ ' : 'Lamp ') + lamp.replaceAll('_', ' '),
    rival && (ja ? 'ライバル ' : 'Rival ') + rival.replaceAll('_', ' '),
  ]
    .filter(Boolean)
    .join(' · ');
  return { kind, facts, availability, action };
}
