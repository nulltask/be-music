import type { Locale } from '@be-music/service-web-theme';
import { html, type TemplateResult } from '@be-music/service-web-theme/server';
import { actionIcon } from './action-icon.ts';

/** The ID of the play dialog the layout renders for a signed-in Account; `client/play-dialog.ts` opens it. */
export const PLAY_DIALOG_ID = 'play-dialog';

/** Where the play dialog posts: it follows the track when asked, then leads to Be-Music Play. */
export const PLAY_PATH = '/play';

const TEXT = {
  en: {
    heading: 'Play in Be-Music Play',
    addToLibrary: 'Add to library',
    lead: 'Checked, the track is followed: it and its future releases stay in your library. Unchecked, the release opens for this visit only, and you can add it later in Be-Music Play under Options → Library.',
    following: 'This track is already in your library.',
    play: 'Play',
    close: 'Close',
  },
  ja: {
    heading: 'Be-Music Play でプレイ',
    addToLibrary: 'ライブラリーに追加する',
    lead: 'チェックすると楽曲をフォローし、今後の release も含めてライブラリーに入れます。チェックしないと今回だけのテストプレイになり、あとから Be-Music Play の「オプション」→「ライブラリー」で追加できます。',
    following: 'この楽曲はライブラリーに追加済みです。',
    play: 'プレイ',
    close: '閉じる',
  },
} satisfies Record<Locale, Record<string, string>>;

/**
 * The dialog a play link (`a[data-play]`) opens for a signed-in Account: one Play button and an "Add to library"
 * checkbox. The client script fills in the release and the track's name from the link; without it the link plays
 * the release directly, as a test play.
 */
export function playDialog(locale: Locale): TemplateResult {
  const t = TEXT[locale];
  const formId = `${PLAY_DIALOG_ID}-form`;
  const headingId = `${PLAY_DIALOG_ID}-title`;
  return html`<dialog class="dialog" id=${PLAY_DIALOG_ID} aria-labelledby=${headingId} data-play-dialog>
    <div class="max-w-md">
      <header>
        <h2 id=${headingId}>${t.heading}</h2>
        <p data-play-track></p>
      </header>
      <section>
        <form class="grid gap-3" method="post" action=${PLAY_PATH} id=${formId}>
          <input type="hidden" name="release" value="" />
          <label class="label gap-3" data-play-add>
            <input class="input" type="checkbox" name="add" value="1" />
            ${t.addToLibrary}
          </label>
          <p class="text-muted-foreground text-sm" data-play-add>${t.lead}</p>
          <p class="text-sm" data-play-following hidden>${t.following}</p>
        </form>
      </section>
      <footer>
        <form method="dialog">
          <button class="btn" data-variant="outline">${actionIcon('X')} ${t.close}</button>
        </form>
        <button class="btn" type="submit" form=${formId}>${actionIcon('Play')} ${t.play}</button>
      </footer>
    </div>
  </dialog>`;
}
