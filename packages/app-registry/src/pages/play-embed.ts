import { html, type TemplateResult } from '@be-music/service-web-theme/server';

/**
 * Be-Music Play's embed in a 16:9 frame (docs/player-browser-integration.md, "Preview a Registry release"): `src` is
 * the embed's URL, or a Registry path that redirects to it. The page's CSP lets it frame Play (`pageCSP`).
 */
export function playEmbedFrame(src: string, title: string): TemplateResult {
  return html`<div class="aspect-video w-full overflow-hidden rounded-lg border bg-black">
    <iframe
      class="block size-full"
      src=${src}
      title=${title}
      allow="autoplay; fullscreen"
      allowfullscreen
      loading="lazy"
    ></iframe>
  </div>`;
}
