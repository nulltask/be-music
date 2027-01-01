import type { Locale } from '@be-music/service-web-theme';
import { html, nothing } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';
import { browseText } from './browse-text.ts';
import type { DraftShareLinks } from './draft-pages.ts';
import { packageText } from './package-text.ts';
import { pageText } from './text.ts';

/** Where the author goes once the track is out: its page, and Be-Music Play. Only links that work are offered. */
export function openView(locale: Locale, share: DraftShareLinks | undefined) {
  if (!share?.trackURL && !share?.playURL) return nothing;
  const t = pageText(locale).publish;
  const button = (url: string, icon: 'Eye' | 'Play', label: string, name: string, main: boolean) =>
    html`<a
      class="btn"
      data-variant=${main ? nothing : 'outline'}
      href=${url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label=${name}
      >${actionIcon(icon)} ${label} ${actionIcon('ExternalLink')}</a
    >`;
  return html`<div class="grid gap-2 sm:flex sm:flex-wrap" data-open-links>
    ${share.trackURL ? button(share.trackURL, 'Eye', t.viewTrack, t.openTrack, true) : nothing}
    ${share.playURL ? button(share.playURL, 'Play', t.play, t.openPlay, !share.trackURL) : nothing}
  </div>`;
}

/** Only show sharing controls when there is a link to share. */
export function shareView(locale: Locale, share: DraftShareLinks | undefined) {
  if (!share?.trackURL && !share?.playURL) return nothing;
  const t = pageText(locale).publish;
  const row = (url: string, label: string, hint: string, copy: string) =>
    html` <div class="grid min-w-0 gap-1 text-sm">
      <h4 class="font-medium">${label}</h4>
      <p class="text-muted-foreground">${hint}</p>
      <div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" data-share-row>
        <input class="input min-w-0 font-mono text-xs" aria-label=${label} readonly value=${url} />
        <registry-embed-copy
          class="contents"
          data-label=${t.copyLink}
          data-name=${copy}
          data-copied=${browseText(locale).copied}
          data-failed=${packageText(locale).manualURL}
        ></registry-embed-copy>
      </div>
    </div>`;
  return html`<div class="grid min-w-0 gap-4" data-share>
    <h3 class="font-medium">${t.share}</h3>
    ${share.trackURL ? row(share.trackURL, t.trackLink, t.trackHint, t.copyTrack) : nothing}
    ${share.playURL ? row(share.playURL, t.playLink, t.playHint, t.copyPlay) : nothing}
  </div>`;
}
