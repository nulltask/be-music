import { html, nothing, render } from 'lit';
import { accountSignInPath } from './account.ts';
import { playerLang } from './player-copy.ts';
import { registryOrigin } from './service-links.ts';
import {
  catalogURLOf,
  deleteSubscription,
  fetchSubscriptions,
  libraryAddPath,
  putSubscription,
  readCatalog,
  type LibraryAddRequest,
  type LibraryFailure,
} from './services/registry-library.ts';

const TEXT = {
  en: {
    heading: 'Add to Be-Music Play',
    kinds: { artist: 'Artist', organization: 'Organization', compilation: 'Compilation', track: 'Track' },
    releases: (count: number) => `${count} ${count === 1 ? 'release' : 'releases'} now.`,
    lead: 'Following adds its releases to your library, and new ones as they are published. Only the charts are fetched now; the rest when you play.',
    follow: 'Follow',
    following: 'You follow this.',
    unfollow: 'Unfollow',
    cancel: 'Close',
    loading: 'Loading…',
    signIn: 'Sign in to follow',
    failures: {
      'sign-in-required': 'Sign in to keep what you follow on every device.',
      'account-required': 'A guest account cannot follow. Keep your account with a passkey, Google or Discord first.',
      'not-found': 'This is not published, or no longer available.',
      unavailable: 'The Registry could not be reached. Try again later.',
    } satisfies Record<LibraryFailure, string>,
  },
  ja: {
    heading: 'Be-Music Play に追加',
    kinds: { artist: 'Artist', organization: 'Organization', compilation: 'Compilation', track: '曲' },
    releases: (count: number) => `いま ${count} 件の release があります。`,
    lead: 'フォローすると、その release がライブラリーに加わり、新しく公開されたものも加わります。いま取得するのは譜面だけで、ほかのファイルはプレイするときに取得します。',
    follow: 'フォロー',
    following: 'フォローしています。',
    unfollow: 'フォローをやめる',
    cancel: '閉じる',
    loading: '読み込み中…',
    signIn: 'サインインしてフォロー',
    failures: {
      'sign-in-required': 'サインインすると、フォローがどの端末でも使えます。',
      'account-required':
        'ゲストアカウントではフォローできません。先にパスキー、Google、Discord でアカウントを保存してください。',
      'not-found': 'これは公開されていないか、もう利用できません。',
      unavailable: 'Registry に接続できませんでした。あとでもう一度試してください。',
    } satisfies Record<LibraryFailure, string>,
  },
};

type DialogState =
  | { kind: 'loading' }
  | { kind: 'ready'; name: string; releases: number; following: boolean; busy: boolean }
  | { kind: 'failed'; failure: LibraryFailure; name?: string };

/**
 * The confirmation an add link opens (`/library/add?type=…&id=…`, docs/registry-spec.md §3.5): it shows the target,
 * and only the Follow button subscribes. Signed out, it sends the player through sign-in and back to the same
 * confirmation. `onChanged` runs after a follow or unfollow, so the library loads what changed.
 */
export function openLibraryAddDialog(request: LibraryAddRequest, onChanged: () => void): void {
  const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
  const dialog = document.createElement('dialog');
  dialog.className = 'card library-add-dialog';
  dialog.setAttribute('aria-labelledby', 'library-add-heading');
  document.body.append(dialog);
  let state: DialogState = { kind: 'loading' };

  const close = () => {
    dialog.close();
    dialog.remove();
    // Leave the add link, so a reload does not ask again.
    history.replaceState(history.state, '', '/');
  };
  const set = (next: DialogState) => {
    state = next;
    draw();
  };
  const toggle = async (follow: boolean) => {
    if (state.kind !== 'ready') return;
    const { name, releases } = state;
    set({ ...state, busy: true });
    const answer = follow ? await putSubscription(request) : await deleteSubscription(request);
    if (!answer.ok) return set({ kind: 'failed', failure: answer.failure, name });
    set({ kind: 'ready', name, releases, following: follow, busy: false });
    onChanged();
  };

  function body() {
    if (state.kind === 'loading') return html`<p role="status">${t.loading}</p>`;
    if (state.kind === 'failed') {
      return html`${state.name === undefined ? nothing : html`<p class="font-semibold">${state.name}</p>`}
        <p role="alert">${t.failures[state.failure]}</p>
        <p class="flex flex-wrap gap-2">
          ${
            state.failure === 'sign-in-required'
              ? html`<a class="btn no-underline" href=${accountSignInPath(libraryAddPath(request))}>${t.signIn}</a>`
              : nothing
          }
          <button class="btn" data-variant="outline" type="button" @click=${close}>${t.cancel}</button>
        </p>`;
    }
    const { name, releases, following, busy } = state;
    return html`<p class="font-semibold">${name}</p>
      <p class="text-sm">${t.releases(releases)}</p>
      <p class="text-muted-foreground text-sm">${following ? t.following : t.lead}</p>
      <p class="flex flex-wrap gap-2">
        ${
          following
            ? html`<button
                class="btn"
                data-variant="outline"
                type="button"
                ?disabled=${busy}
                @click=${() => void toggle(false)}
              >
                ${t.unfollow}
              </button>`
            : html`<button class="btn" type="button" ?disabled=${busy} @click=${() => void toggle(true)}>
                ${t.follow}
              </button>`
        }
        <button class="btn" data-variant="outline" type="button" @click=${close}>${t.cancel}</button>
      </p>`;
  }

  function draw() {
    render(
      html`<header>
          <p class="text-muted-foreground text-sm">${t.kinds[request.type]}</p>
          <h2 id="library-add-heading">${t.heading}</h2>
        </header>
        <section class="grid gap-3">${body()}</section>`,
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
    let name: string | undefined;
    let releases = 0;
    try {
      const catalog = await readCatalog(catalogURLOf(registryOrigin(location.hostname), request));
      name = catalog.target.name;
      releases = catalog.entries.length;
    } catch {
      return set({ kind: 'failed', failure: 'not-found' });
    }
    const subscriptions = await fetchSubscriptions();
    if (!subscriptions.ok) return set({ kind: 'failed', failure: subscriptions.failure, name });
    const following = subscriptions.value.some((item) => item.type === request.type && item.id === request.id);
    set({ kind: 'ready', name, releases, following, busy: false });
  })();
}
