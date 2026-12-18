import { html, nothing, render } from 'lit';
import { tableSongLinks, type MissingStageLink } from '../course-table-songs.ts';
import { playerLang, playerText } from '../player-copy.ts';
import type { OfferedEntry } from '../services/registry-offer.ts';
import type { TableChartChoice } from '../services/table-charts.ts';

// The dialog a difficulty table's chart opens when it is decided and the library does not hold it (the select list
// spec, §6.5): the releases on the Be-Music Registry that deliver it, to pick the one to try (Be-Music picks none on
// its own), or, when none does, the pages the table names for it, which open in a new tab.

const TEXT = {
  en: {
    pickTitle: 'Pick a release',
    pickHint: (title: string) => `Several releases on the Registry deliver ${title}. Pick the one to try.`,
    by: (publisher: string) => `by ${publisher}`,
    missingTitle: 'Chart not found',
    missingHint: (title: string) =>
      `Neither your library nor the Registry has ${title}. Open its pages to download it, then load it to play.`,
    noLink: 'The table lists no page for it.',
    cancel: 'Cancel',
  },
  ja: {
    pickTitle: 'リリースを選ぶ',
    pickHint: (title: string) => `Registry の複数のリリースに ${title} があります。試遊するものを選んでください。`,
    by: (publisher: string) => `公開: ${publisher}`,
    missingTitle: '譜面が見つかりません',
    missingHint: (title: string) =>
      `${title} はライブラリにも Registry にもありません。ページを開いてダウンロードし、読み込んでから遊んでください。`,
    noLink: '表にページが載っていません。',
    cancel: 'キャンセル',
  },
};

function linkLabel(link: MissingStageLink): string {
  const t = playerText().course.missingStages;
  return link.name !== undefined ? `${t[link.kind]}: ${link.name}` : t[link.kind];
}

/**
 * Opens the dialog for a table's chart the library does not hold: its candidates, of which the one picked goes to
 * `pick`, or the table's pages for it when there are none.
 */
export function openTableChartDialog(choice: TableChartChoice, pick: (entry: OfferedEntry) => void): void {
  const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
  const { song, entries } = choice;
  const title = song.title ?? '';
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog table-chart-dialog';
  dialog.setAttribute('aria-labelledby', 'table-chart-heading');
  document.body.append(dialog);
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  const links = tableSongLinks(song);
  const body =
    entries.length > 0
      ? html`<p class="text-muted-foreground text-sm">${t.pickHint(title)}</p>
          <ul class="grid gap-2">
            ${entries.map(
              (offered) =>
                html`<li>
                  <button
                    class="btn w-full justify-start"
                    data-variant="outline"
                    type="button"
                    @click=${() => {
                      close();
                      pick(offered);
                    }}
                  >
                    <span class="truncate">${offered.entry.title}</span>
                    <span class="text-muted-foreground text-sm truncate">${t.by(offered.entry.publisher.name)}</span>
                  </button>
                </li>`,
            )}
          </ul>`
      : html`<p class="text-muted-foreground text-sm">${t.missingHint(title)}</p>
          ${
            links.length > 0
              ? html`<p class="flex flex-wrap gap-2">
                  ${links.map(
                    (link) =>
                      html`<a
                        class="btn"
                        data-size="sm"
                        data-variant="outline"
                        href=${link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        >${linkLabel(link)}</a
                      >`,
                  )}
                </p>`
              : html`<p class="text-sm">${t.noLink}</p>`
          }`;
  render(
    html`<div>
      <header>
        <h2 id="table-chart-heading">${entries.length > 0 ? t.pickTitle : t.missingTitle}</h2>
      </header>
      <section class="grid gap-3">
        <p class="font-semibold">
          ${title}${song.artist !== undefined ? html` <span class="font-normal">/ ${song.artist}</span>` : nothing}
        </p>
        ${body}
      </section>
      <footer>
        <button class="btn" data-variant="outline" type="button" @click=${close}>
          ${entries.length > 0 ? t.cancel : playerText().shell.ok}
        </button>
      </footer>
    </div>`,
    dialog,
  );
  // Keys stay in the dialog, so the select screen behind it does not take them.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.showModal();
}
