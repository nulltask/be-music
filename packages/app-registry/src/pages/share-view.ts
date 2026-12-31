import type { Locale } from '@be-music/service-web-theme';
import { html, nothing } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';
import type { DraftShareLinks } from './draft-pages.ts';
import { packageText } from './package-text.ts';
import { pageText } from './text.ts';

/** Only show sharing controls when there is a link to share. */
export function shareView(locale: Locale, share: DraftShareLinks | undefined) {
  if (!share?.trackURL && !share?.playURL) return nothing;
  const t = pageText(locale).publish;
  const row = (url: string, label: string, hint: string, copy: string, open: string) =>
    html` <div class="grid min-w-0 gap-1 text-sm">
      <h4 class="font-medium">${label}</h4>
      <p class="text-muted-foreground">${hint}</p>
      <div class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2" data-share-row>
        <input class="input min-w-0 font-mono text-xs" aria-label=${label} readonly value=${url} />
        <registry-embed-copy
          class="contents"
          data-label=${copy}
          data-copied=${browseText(locale).copied}
          data-failed=${packageText(locale).manualURL}
        ></registry-embed-copy>
        <a
          class="btn col-start-3 row-start-1"
          data-size="icon"
          data-variant="outline"
          href=${url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label=${open}
          data-tooltip=${open}
          data-align="end"
          >${actionIcon('ExternalLink')}</a
        >
      </div>
    </div>`;
  return html`<div class="grid min-w-0 gap-4" data-share>
    <h3 class="font-medium">${t.share}</h3>
    ${share.trackURL ? row(share.trackURL, t.trackLink, t.trackHint, t.copyTrack, t.openTrack) : nothing}
    ${share.playURL ? row(share.playURL, t.playLink, t.playHint, t.copyPlay, t.openPlay) : nothing}
  </div>`;
}
