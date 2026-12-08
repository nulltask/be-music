import type { CourseDefinition } from '@be-music/player-engine/course';
import { html, nothing, render } from 'lit';
import { accountSignInPath } from './account.ts';
import { playerLang } from './player-copy.ts';
import { registryOrigin } from './service-links.ts';
import {
  catalogURLOf,
  deleteSubscription,
  fetchRegistryCourse,
  fetchRegistryTable,
  fetchSubscriptions,
  isSubscriptionRequest,
  libraryAddPath,
  putSubscription,
  readCatalog,
  type LibraryAddRequest,
  type LibraryFailure,
  type SubscriptionRequest,
} from './services/registry-library.ts';

/** Why the dialog cannot go on: a Library failure, a Course the player cannot keep, or an import that failed. */
type AddFailure = LibraryFailure | 'needs-md5' | 'not-imported';

const TEXT = {
  en: {
    heading: 'Add to Be-Music Play',
    kinds: {
      artist: 'Artist',
      organization: 'Organization',
      compilation: 'Compilation',
      track: 'Track',
      course: 'Course',
      table: 'Difficulty table',
    },
    releases: (count: number) => `${count} ${count === 1 ? 'release' : 'releases'} now.`,
    stages: (count: number) => `${count} ${count === 1 ? 'stage' : 'stages'}.`,
    lead: 'Following adds its releases to your library, and new ones as they are published. Only the charts are fetched now; the rest when you play.',
    courseLead:
      'Adding keeps it in My courses, fixed as it was published, so your plays rank with everyone’s on the Scoreboard. Its charts play once they are in your library.',
    tableLead:
      'Adding puts it in your difficulty tables (Options), with its courses; the latest revision is read on every start.',
    follow: 'Follow',
    following: 'You follow this.',
    unfollow: 'Unfollow',
    add: 'Add',
    added: 'It is in your library.',
    cancel: 'Close',
    loading: 'Loading…',
    signIn: 'Sign in to follow',
    failures: {
      'sign-in-required': 'Sign in to keep what you follow on every device.',
      'account-required': 'A guest account cannot follow. Keep your account with a passkey, Google or Discord first.',
      'not-found': 'This is not published, or no longer available.',
      unavailable: 'The Registry could not be reached. Try again later.',
      'needs-md5': 'This course names a stage without an MD5, which My courses cannot keep.',
      'not-imported': 'The difficulty table could not be read. Try again later.',
    } satisfies Record<AddFailure, string>,
  },
  ja: {
    heading: 'Be-Music Play に追加',
    kinds: {
      artist: 'Artist',
      organization: 'Organization',
      compilation: 'Compilation',
      track: '曲',
      course: 'コース',
      table: '難易度表',
    },
    releases: (count: number) => `いま ${count} 件の release があります。`,
    stages: (count: number) => `${count} ステージ。`,
    lead: 'フォローすると、その release がライブラリーに加わり、新しく公開されたものも加わります。いま取得するのは譜面だけで、ほかのファイルはプレイするときに取得します。',
    courseLead:
      '追加すると、公開されたままの形で「マイコース」に入ります。プレイは Scoreboard でほかのプレイヤーと同じランキングに載ります。譜面がライブラリーにあればプレイできます。',
    tableLead:
      '追加すると、コースとあわせて難易度表（オプション）に入ります。起動するたびに最新のリビジョンを読みます。',
    follow: 'フォロー',
    following: 'フォローしています。',
    unfollow: 'フォローをやめる',
    add: '追加',
    added: 'ライブラリーに入っています。',
    cancel: '閉じる',
    loading: '読み込み中…',
    signIn: 'サインインしてフォロー',
    failures: {
      'sign-in-required': 'サインインすると、フォローがどの端末でも使えます。',
      'account-required':
        'ゲストアカウントではフォローできません。先にパスキー、Google、Discord でアカウントを保存してください。',
      'not-found': 'これは公開されていないか、もう利用できません。',
      unavailable: 'Registry に接続できませんでした。あとでもう一度試してください。',
      'needs-md5': 'このコースには MD5 のないステージがあり、マイコースに入れられません。',
      'not-imported': '難易度表を読めませんでした。あとでもう一度試してください。',
    } satisfies Record<AddFailure, string>,
  },
};

/** What the add dialog asks of the player, beside the Registry. */
export interface LibraryAddActions {
  /** After a follow or unfollow, so the library loads what changed. */
  subscriptionsChanged(): void;
  /** Keeps a Course in My courses; `false` when it cannot be kept. Adding it again is harmless. */
  addCourse(course: CourseDefinition): boolean;
  hasCourse(course: CourseDefinition): boolean;
  /** Imports a difficulty table and remembers its URL; whether it imported. */
  addTable(tableURL: string): Promise<boolean>;
  hasTable(tableURL: string): boolean;
}

type DialogState =
  | { kind: 'loading' }
  | { kind: 'ready'; name: string; detail: string; done: boolean; busy: boolean }
  | { kind: 'failed'; failure: AddFailure; name?: string };

/** What a target is to the dialog once loaded: its name, a line about it, whether it is in already, and the change. */
interface Target {
  name: string;
  detail: string;
  done: boolean;
  /** Follows or adds (`true`), or unfollows (`false`); a failure, or nothing when it went through. */
  toggle(on: boolean): Promise<AddFailure | undefined>;
}

async function subscriptionTarget(
  request: SubscriptionRequest,
  t: (typeof TEXT)['en'],
  actions: LibraryAddActions,
): Promise<Target | { failure: AddFailure; name?: string }> {
  let name: string;
  let releases: number;
  try {
    const catalog = await readCatalog(catalogURLOf(registryOrigin(location.hostname), request));
    name = catalog.target.name;
    releases = catalog.entries.length;
  } catch {
    return { failure: 'not-found' };
  }
  const subscriptions = await fetchSubscriptions();
  if (!subscriptions.ok) return { failure: subscriptions.failure, name };
  return {
    name,
    detail: t.releases(releases),
    done: subscriptions.value.some((item) => item.type === request.type && item.id === request.id),
    async toggle(follow) {
      const answer = follow ? await putSubscription(request) : await deleteSubscription(request);
      if (!answer.ok) return answer.failure;
      actions.subscriptionsChanged();
      return undefined;
    },
  };
}

async function listTarget(
  request: LibraryAddRequest,
  t: (typeof TEXT)['en'],
  actions: LibraryAddActions,
): Promise<Target | { failure: AddFailure; name?: string }> {
  const origin = registryOrigin(location.hostname);
  if (request.type === 'course') {
    const answer = await fetchRegistryCourse(origin, request.id);
    if (!answer.ok) return { failure: answer.failure };
    const course = answer.value;
    if (course.stages.some((stage) => stage.md5 === undefined)) return { failure: 'needs-md5', name: course.name };
    return {
      name: course.name,
      detail: t.stages(course.stages.length),
      done: actions.hasCourse(course),
      toggle: async () => (actions.addCourse(course) ? undefined : 'needs-md5'),
    };
  }
  const answer = await fetchRegistryTable(origin, request.id);
  if (!answer.ok) return { failure: answer.failure };
  const { name, tableURL } = answer.value;
  return {
    name,
    detail: tableURL,
    done: actions.hasTable(tableURL),
    toggle: async () => ((await actions.addTable(tableURL)) ? undefined : 'not-imported'),
  };
}

/**
 * The confirmation an add link opens (`/library/add?type=…&id=…`, docs/registry-spec.md §3.5 and §3.7): it shows the
 * target, and only its button changes anything. An Artist, Organization, Compilation or Track is followed through the
 * Account (signed out, the dialog sends the player through sign-in and back); a Course joins My courses, and a
 * difficulty table the tables in Options.
 */
export function openLibraryAddDialog(request: LibraryAddRequest, actions: LibraryAddActions): void {
  const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
  const subscription = isSubscriptionRequest(request);
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.setAttribute('aria-labelledby', 'library-add-heading');
  document.body.append(dialog);
  let state: DialogState = { kind: 'loading' };
  let target: Target | undefined;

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
  const toggle = async (on: boolean) => {
    if (state.kind !== 'ready' || target === undefined) return;
    const { name, detail } = state;
    set({ ...state, busy: true });
    const failure = await target.toggle(on);
    if (failure !== undefined) return set({ kind: 'failed', failure, name });
    set({ kind: 'ready', name, detail, done: on, busy: false });
  };

  const lead = subscription ? t.lead : request.type === 'course' ? t.courseLead : t.tableLead;

  function actionButtons(done: boolean, busy: boolean) {
    if (!subscription) {
      return done
        ? nothing
        : html`<button class="btn" type="button" ?disabled=${busy} @click=${() => void toggle(true)}>${t.add}</button>`;
    }
    return done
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
        </button>`;
  }

  function body() {
    if (state.kind === 'loading') return html`<p role="status">${t.loading}</p>`;
    if (state.kind === 'failed') {
      return html`${state.name === undefined ? nothing : html`<p class="font-semibold">${state.name}</p>`}
        <p role="alert">${t.failures[state.failure]}</p>`;
    }
    const { name, detail, done } = state;
    return html`<p class="font-semibold">${name}</p>
      <p class="text-sm break-all">${detail}</p>
      <p class="text-muted-foreground text-sm">${done ? (subscription ? t.following : t.added) : lead}</p>`;
  }

  function footer() {
    const cancel = html`<button class="btn" data-variant="outline" type="button" @click=${close}>${t.cancel}</button>`;
    if (state.kind === 'loading') return nothing;
    if (state.kind === 'failed') {
      return html`<footer>
        ${cancel}
        ${
          state.failure === 'sign-in-required'
            ? html`<a class="btn no-underline" href=${accountSignInPath(libraryAddPath(request))}>${t.signIn}</a>`
            : nothing
        }
      </footer>`;
    }
    return html`<footer>${cancel} ${actionButtons(state.done, state.busy)}</footer>`;
  }

  function draw() {
    render(
      html`<div>
        <header>
          <p class="text-muted-foreground text-sm">${t.kinds[request.type]}</p>
          <h2 id="library-add-heading">${t.heading}</h2>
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
    const loaded = subscription ? await subscriptionTarget(request, t, actions) : await listTarget(request, t, actions);
    if ('failure' in loaded) {
      return set({
        kind: 'failed',
        failure: loaded.failure,
        ...(loaded.name === undefined ? {} : { name: loaded.name }),
      });
    }
    target = loaded;
    set({ kind: 'ready', name: loaded.name, detail: loaded.detail, done: loaded.done, busy: false });
  })();
}
