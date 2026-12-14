// The Options dialog's list of Registry releases played without adding them (a play link opened while the track
// was not in the library), in the Library folder: each with an Add button that opens the follow dialog for its track.
import { html, render } from 'lit';
import { onPlayerLangChange, playerLang } from '../../player-copy.ts';
import { PLAYED_RELEASES_EVENT, readPlayedReleases } from '../../services/played-releases.ts';
import type { LibraryAddRequest } from '../../services/registry-library.ts';

const TEXT = {
  en: {
    heading: 'Played without adding',
    hint: 'Releases you played from a link without adding them to your library. Add one to keep it.',
    add: 'Add to library',
    addLabel: (title: string) => `Add ${title} to your library`,
  },
  ja: {
    heading: 'ライブラリに追加せずにプレイした曲',
    hint: 'リンクから、ライブラリに追加せずにプレイした release です。追加するとライブラリに残ります。',
    add: 'ライブラリに追加',
    addLabel: (title: string) => `${title} をライブラリに追加`,
  },
};

/** Mounts the list into `root`, which it owns; it draws nothing while the list is empty. */
export function mountPlayedReleaseList(
  root: HTMLElement,
  { openLibraryAdd }: { openLibraryAdd: (request: LibraryAddRequest) => void },
): void {
  function update(): void {
    const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
    const releases = readPlayedReleases();
    render(
      releases.length === 0
        ? html``
        : html`<section aria-labelledby="played-releases-heading" data-played-releases>
            <h3 id="played-releases-heading">${t.heading}</h3>
            <p>${t.hint}</p>
            <ul class="remembered-folder-list">
              ${releases.map(
                (release) =>
                  html`<li>
                    <span title=${release.manifestURL}>${release.title} — ${release.artist}</span>
                    <button
                      type="button"
                      class="btn"
                      aria-label=${t.addLabel(release.title)}
                      @click=${() => openLibraryAdd({ type: 'track', id: release.trackId })}
                    >
                      ${t.add}
                    </button>
                  </li>`,
              )}
            </ul>
          </section>`,
      root,
    );
  }
  window.addEventListener(PLAYED_RELEASES_EVENT, update);
  // Another tab's play changes the stored list too.
  window.addEventListener('storage', update);
  onPlayerLangChange(update);
  update();
}
