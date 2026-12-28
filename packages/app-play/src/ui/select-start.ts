import type { LibraryCategorySources } from '@be-music/player-scene-model';

/** Match the Registry folders on selection, including lists that are still loading. */
export function updateDiscoveryShortcuts(
  classes: Pick<DOMTokenList, 'toggle'>,
  offer: LibraryCategorySources['explore'],
): void {
  const { newest, packages } = offer ?? {};
  classes.toggle('has-newest', !!(newest?.charts.length || newest?.moreId || newest?.loading));
  classes.toggle('has-packages', !!(packages?.packages.length || packages?.moreId || packages?.loading));
}
