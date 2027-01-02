import { release } from '../release.ts';
import { serviceFooterTemplate } from '@be-music/service-web-theme/client';
import { playerLang, playerText } from '../player-copy.ts';
import { footerServiceOrigins } from '../service-links.ts';
import { localized } from './localized.ts';
import { PLAYER_BUILD_INFO } from './shell-build-info.ts';

/** Help stays available after the start screen goes away. Its links preserve the loaded session. */
export function playerFooter() {
  return localized(() =>
    serviceFooterTemplate({
      release,
      current: 'play',
      hostname: typeof location === 'undefined' ? 'localhost' : location.hostname,
      origins: footerServiceOrigins(),
      className: 'help-service-footer',
      buildInfo: PLAYER_BUILD_INFO,
      layout: 'stacked',
      serviceLinksNewTab: true,
      publicBeta: false,
      navLabel: playerText().shell.services,
      locale: playerLang(),
    }),
  );
}
