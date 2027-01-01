import { serviceFooterTemplate } from '@be-music/service-web-theme/client';
import { playerLang, playerText } from '../player-copy.ts';
import { footerServiceOrigins } from '../service-links.ts';
import { localized } from './localized.ts';
import { PLAYER_BUILD_INFO } from './shell-build-info.ts';

/** Help stays available after the start screen goes away. Its links preserve the loaded session. */
export function playerFooter(place: 'start' | 'help') {
  return localized(() =>
    serviceFooterTemplate({
      current: 'play',
      hostname: typeof location === 'undefined' ? 'localhost' : location.hostname,
      origins: footerServiceOrigins(),
      className: place === 'help' ? 'help-service-footer' : 'service-page-footer',
      buildInfo: PLAYER_BUILD_INFO,
      layout: place === 'help' ? 'stacked' : 'columns',
      serviceLinksNewTab: place === 'help',
      publicBeta: false,
      navLabel: playerText().shell.services,
      locale: playerLang(),
    }),
  );
}
