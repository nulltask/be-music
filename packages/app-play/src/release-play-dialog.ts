import { html, nothing, render } from 'lit';
import { accountSignInPath } from './account.ts';
import { playerLang } from './player-copy.ts';
import { isRegistryIssuer, registryOrigin } from './service-links.ts';
import { forgetPlayedRelease, rememberPlayedRelease } from './services/played-releases.ts';
import {
  fetchSubscriptions,
  putSubscription,
  type LibraryFailure,
  type SubscriptionRequest,
} from './services/registry-library.ts';
import { readRegistryReleaseSummary, type RegistryReleaseSummary } from './services/registry-releases.ts';

const TEXT = {
  en: {
    kind: 'Track',
    heading: 'Play in Be-Music Play',
    by: (artist: string) => `by ${artist}`,
    addToLibrary: 'Add to library',
    addLead: 'Follow this track to keep it and its future releases in your library.',
    tryLead: 'Unchecked, the release opens for this visit only. You can add it later in Options → Library.',
    inLibrary: 'Already in your library.',
    external: 'This release comes from another site. It opens for this visit only.',
    play: 'Play',
    cancel: 'Close',
    loading: 'Loading…',
    signIn: 'Sign in to add',
    failures: {
      'sign-in-required': 'Sign in to add it to your library, or uncheck "Add to library" to play it now.',
      'account-required':
        'To add to your library, first add a passkey or link Google or Discord to your guest account.',
      'not-found': 'This release is not published, or no longer available.',
      unavailable: 'The Registry could not be reached. Try again later.',
    } satisfies Record<LibraryFailure, string>,
  },
  ja: {
    kind: '楽曲',
    heading: 'Be-Music Play でプレイ',
    by: (artist: string) => artist,
    addToLibrary: 'ライブラリに追加する',
    addLead: 'この楽曲をフォローし、今後の release も含めてライブラリに入れます。',
    tryLead:
      'チェックしないと、今回だけ開くテストプレイになります。あとから「オプション」の「ライブラリ」で追加できます。',
    inLibrary: 'ライブラリに入っています。',
    external: '他のサイトの release です。今回だけ開きます。',
    play: 'プレイ',
    cancel: '閉じる',
    loading: '読み込み中…',
    signIn: 'ログインして追加',
    failures: {
      'sign-in-required':
        'ライブラリに追加するにはログインしてください。チェックを外せば、ログインせずにテストプレイできます。',
      'account-required':
        'ゲストアカウントではライブラリに追加できません。先にパスキーを追加するか、Google または Discord と連携してください。',
      'not-found': 'この release は公開されていないか、もう利用できません。',
      unavailable: 'Registry に接続できませんでした。あとでもう一度試してください。',
    } satisfies Record<LibraryFailure, string>,
  },
};

/** What the play dialog asks of the player. */
export interface ReleasePlayActions {
  /** Loads the release and opens the select screen on it. */
  play(manifestURL: string): void;
  /** After the track is followed, so the library loads it. */
  subscriptionsChanged(): void;
}

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; failure: LibraryFailure; summary?: RegistryReleaseSummary }
  | {
      kind: 'ready';
      summary: RegistryReleaseSummary;
      /** Whether the track can be followed here: the release is this player's Registry's. */
      followable: boolean;
      following: boolean;
      add: boolean;
      busy: boolean;
      failure?: LibraryFailure;
    };

/**
 * The dialog a play link opens (`?release=<manifest URL>`, docs/registry-spec.md §3.5): one Play button, and an "Add to
 * library" checkbox. Checked, it follows the release's track first, so the track stays in the library; unchecked, the
 * release opens for this visit only, as a test play, and Options → Library keeps it to add later.
 */
export function openReleasePlayDialog(manifestURL: string, actions: ReleasePlayActions): void {
  const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.setAttribute('aria-labelledby', 'release-play-heading');
  dialog.dataset.releasePlay = '';
  document.body.append(dialog);
  let state: State = { kind: 'loading' };
  const playLink = `/?release=${encodeURIComponent(manifestURL)}`;

  const close = () => {
    dialog.close();
    dialog.remove();
    // Leave the play link, so a reload does not ask again.
    history.replaceState(history.state, '', '/');
  };
  const set = (next: State) => {
    state = next;
    draw();
  };

  const play = async () => {
    if (state.kind !== 'ready') return;
    const ready = state;
    const { summary } = ready;
    if (ready.followable && ready.add && !ready.following) {
      set({ ...ready, busy: true });
      const request: SubscriptionRequest = { type: 'track', id: summary.trackId };
      const answer = await putSubscription(request);
      if (!answer.ok) return set({ ...ready, busy: false, failure: answer.failure });
      actions.subscriptionsChanged();
      forgetPlayedRelease(summary.trackId);
    } else if (!ready.following && ready.followable) {
      rememberPlayedRelease({
        manifestURL,
        trackId: summary.trackId,
        title: summary.title,
        artist: summary.artist,
      });
    }
    close();
    actions.play(manifestURL);
  };

  function body() {
    if (state.kind === 'loading') return html`<p role="status">${t.loading}</p>`;
    const summary = state.summary;
    const heading =
      summary === undefined
        ? nothing
        : html`<p class="font-semibold">${summary.title}</p>
            <p class="text-muted-foreground text-sm">${t.by(summary.artist)}</p>`;
    if (state.kind === 'failed')
      return html`${heading}
        <p role="alert">${t.failures[state.failure]}</p>`;
    const ready = state;
    return html`${heading}
    ${
      !ready.followable
        ? html`<p class="text-muted-foreground text-sm">${t.external}</p>`
        : ready.following
          ? html`<p class="text-sm">${t.inLibrary}</p>`
          : html`<label class="flex items-center gap-2">
                <input
                  class="input"
                  type="checkbox"
                  data-add-to-library
                  .checked=${ready.add}
                  ?disabled=${ready.busy}
                  @change=${(event: Event) =>
                    set({ ...ready, add: (event.target as HTMLInputElement).checked, failure: undefined })}
                />
                ${t.addToLibrary}
              </label>
              <p class="text-muted-foreground text-sm">${ready.add ? t.addLead : t.tryLead}</p>`
    }
    ${ready.failure === undefined ? nothing : html`<p role="alert">${t.failures[ready.failure]}</p>`}`;
  }

  function footer() {
    if (state.kind === 'loading') return nothing;
    const cancel = html`<button class="btn" data-variant="outline" type="button" @click=${close}>${t.cancel}</button>`;
    if (state.kind === 'failed') return html`<footer>${cancel}</footer>`;
    const signIn =
      state.failure === 'sign-in-required'
        ? html`<a class="btn no-underline" data-variant="outline" href=${accountSignInPath(playLink)}>${t.signIn}</a>`
        : nothing;
    return html`<footer>
      ${cancel} ${signIn}
      <button class="btn" type="button" ?disabled=${state.busy} @click=${() => void play()}>${t.play}</button>
    </footer>`;
  }

  function draw() {
    render(
      html`<div>
        <header>
          <p class="text-muted-foreground text-sm">${t.kind}</p>
          <h2 id="release-play-heading">${t.heading}</h2>
        </header>
        <section class="grid gap-3">${body()}</section>
        ${footer()}
      </div>`,
      dialog,
    );
  }

  // Keys stay in the dialog, so the select screen behind it does not take them.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  draw();
  dialog.showModal();

  void (async () => {
    let summary: RegistryReleaseSummary;
    try {
      summary = await readRegistryReleaseSummary(manifestURL);
    } catch {
      return set({ kind: 'failed', failure: 'not-found' });
    }
    const followable = isRegistryIssuer(summary.issuer, registryOrigin(location.hostname));
    // Signed out, the dialog cannot tell; checking the box then asks to sign in.
    const subscriptions = followable ? await fetchSubscriptions() : undefined;
    const following =
      subscriptions?.ok === true &&
      subscriptions.value.some((item) => item.type === 'track' && item.id === summary.trackId);
    set({ kind: 'ready', summary, followable, following, add: false, busy: false });
  })();
}
