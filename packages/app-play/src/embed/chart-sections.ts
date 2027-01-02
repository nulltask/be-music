// The releases a `?catalog=` embed heads its list with (docs/player-browser-integration.md, "Preview screens").
import type { LibraryChart } from '@be-music/player-scene-model';
import type { BeMusicPreviewSection } from '@be-music/player-ui';

/** A release as the list heads it: its track's names, and the folder its charts are in. */
export interface EmbedListedRelease {
  readonly folder: string;
  readonly title: string;
  readonly artist: string;
}

/**
 * A section for each release that lists several of `charts`. A release with one chart gets none: its row says the same.
 * `undefined` for fewer than two releases, whose list is headed with the release itself.
 */
export function embedChartSections(
  charts: readonly LibraryChart[],
  releases: readonly EmbedListedRelease[],
): BeMusicPreviewSection[] | undefined {
  if (releases.length < 2) return undefined;
  return releases.flatMap(({ folder, title, artist }) => {
    const chartIds = charts.filter(({ chartPath }) => chartPath.startsWith(`${folder}/`)).map(({ id }) => id);
    return chartIds.length < 2 ? [] : [{ title, artist, chartIds }];
  });
}
