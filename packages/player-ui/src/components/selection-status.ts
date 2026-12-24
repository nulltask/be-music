import { resolveGenericBmsonKeyCount } from '@be-music/chart-model';
import {
  canStartCourse,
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
  const online = ja ? 'オンライン' : 'Online';
  if (entry.kind === 'course') {
    const { course } = entry;
    const kind = ja ? 'コース' : 'Course';
    if (course.newCourse || course.randomMix) return { kind, facts: '', availability: '', action: 'play' };
    if (!canStartCourse(course))
      return { kind, facts: '', availability: ja ? '開始不可' : 'Cannot start', action: 'details' };
    return {
      kind,
      facts: '',
      availability: course.playable ? (ja ? 'プレイ可能' : 'Playable') : online,
      action: 'play',
    };
  }
  const { chart } = entry;
  const kind = ja ? '譜面' : 'Chart';
  // These table entries open a resolver. Their placeholders cannot tell us the chart's key mode.
  if (chart.availability === 'candidates' || chart.availability === 'looking' || chart.availability === 'unresolved') {
    const availability = {
      candidates: ja ? '候補を選択' : 'Choose a version',
      looking: ja ? '検索中' : 'Searching',
      unresolved: ja ? '譜面が見つかりません' : 'Chart not found',
    }[chart.availability];
    return { kind, facts: '', availability, action: 'details' };
  }
  const obstacle = describeChartUnavailability(chart, ja ? 'ja' : 'en');
  const availability = obstacle ?? (chart.availability === 'online' || chart.availability === 'trial' ? online : '');
  const action = obstacle && chart.unavailableReason !== 'unreachable' ? 'disabled' : 'play';
  const known = chart.chart && chart.availability !== 'unavailable';
  const generic = known ? resolveGenericBmsonKeyCount(chart.chart.bmson.info?.modeHint) : undefined;
  const mode = known ? (generic ? generic + ' KEYS' : formatPlayVariantLabel(chart)) : undefined;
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
