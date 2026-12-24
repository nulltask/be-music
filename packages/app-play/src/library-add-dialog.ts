import { html, nothing, render } from 'lit';
import { registryChartRowId } from './services/registry-catalog-charts.ts';
import type { LibraryMembership } from './services/library-membership.ts';
import { accountSignInPath } from './account.ts';
import { playerLang } from './player-copy.ts';
import { registryOrigin } from './service-links.ts';
import {
  catalogURLOf,
  deleteSubscription,
  fetchRegistryCourse,
  fetchRegistryTable,
  fetchLibraryReasons,
  fetchSubscriptions,
  isSubscriptionRequest,
  libraryAddPath,
  putSubscription,
  otherLibraryReasons,
  readCatalog,
  type LibraryAddRequest,
  type LibraryReason,
  type LibraryFailure,
  type RegistryCourse,
  type SubscriptionRequest,
} from './services/registry-library.ts';

/** Why the dialog cannot go on: a Library failure, a Course the player cannot keep, or an import that failed. */
type AddFailure = LibraryFailure | 'not-imported';

const TEXT = {
  en: {
    heading: 'Add to Be-Music Play',
    kinds: {
      artist: 'Artist',
      team: 'Team',
      package: 'Package',
      track: 'Track',
      chart: 'Chart',
      course: 'Course',
      table: 'Difficulty table',
    },
    releases: (count: number) => `${count} ${count === 1 ? 'release' : 'releases'} now.`,
    stages: (count: number) => `${count} ${count === 1 ? 'stage' : 'stages'}.`,
    lead: 'Add it to your library to get its current and future releases. Be-Music Play downloads the charts now and the remaining files when you play.',
    chartLead:
      'Add this chart alone to your library. It follows the updates of its release. Be-Music Play downloads the chart now and the remaining files when you play.',
    courseLead:
      'Add the published revision to Courses in your library to join its Scoreboard ranking. You can play the course once the charts are in your library. A newer revision is offered when it comes out, never taken for you.',
    tableLead:
      'Add this table and its courses to Options → Difficulty tables. Be-Music Play loads the latest revision each time it starts.',
    folderOnly: 'Keep only in its folder',
    pending: 'Library changes have not synced yet.',
    folderStatus:
      'This subscription adds charts to its folder only. Other subscriptions can still add them to Library and Level.',
    follow: 'Add to library',
    following: 'In your library.',
    unfollow: 'Remove from library',
    reason: (kind: string, name: string) => `${kind} “${name}”`,
    reasonSeparator: ', ',
    through: (reasons: string) => `In your library through ${reasons}.`,
    removeKeeps: (reasons: string) => `It stays in your library through ${reasons}.`,
    removeGone: 'This takes it out of your library. Records, replays, favourites and recent plays stay.',
    keep: 'Keep',
    add: 'Add',
    added: 'Already in your library.',
    cancel: 'Close',
    loading: 'Loading…',
    signIn: 'Sign in to add',
    failures: {
      'sign-in-required': 'Sign in to keep your library on every device.',
      'account-required':
        'To add to your library, first add a passkey or link Google or Discord to your guest account.',
      'not-found': 'This is not published, or no longer available.',
      unavailable: 'The Registry could not be reached. Try again later.',
      'not-imported': 'The difficulty table could not be read. Try again later.',
    } satisfies Record<AddFailure, string>,
  },
  ja: {
    heading: 'Be-Music Play に追加',
    kinds: {
      artist: 'アーティスト',
      team: 'チーム',
      package: 'パッケージ',
      track: '楽曲',
      chart: '譜面',
      course: 'コース',
      table: '難易度表',
    },
    releases: (count: number) => `いま ${count} 件のリリースがあります。`,
    stages: (count: number) => `${count} ステージ。`,
    lead: 'ライブラリに追加すると、公開済みのリリースと今後公開されるリリースがライブラリに入ります。まず譜面だけをダウンロードし、残りのファイルはプレイ時にダウンロードします。',
    chartLead:
      'この譜面だけをライブラリに追加します。リリースが更新されると、新しい版に入れ替わります。まず譜面だけをダウンロードし、残りのファイルはプレイ時にダウンロードします。',
    courseLead:
      '公開されている版をライブラリの「コース」に追加すると、Scoreboard でこのコースのランキングに参加できます。プレイにはライブラリに各ステージの譜面が必要です。新しい版が出ても自動では入れ替えず、更新するかを選べます。',
    tableLead: 'コースと一緒に「オプション」の「難易度表」に追加します。起動時に毎回、最新版を読み込みます。',
    folderOnly: 'フォルダだけに表示する',
    pending: 'ライブラリの変更は未同期です。',
    folderStatus:
      'この登録ではフォルダだけに表示します。ほかの登録に含まれる譜面はライブラリやレベル別にも表示されます。',
    follow: 'ライブラリに追加',
    following: 'ライブラリにあります。',
    unfollow: 'ライブラリから外す',
    reason: (kind: string, name: string) => `${kind}『${name}』`,
    reasonSeparator: '、',
    through: (reasons: string) => `ライブラリにあります（${reasons}）。`,
    removeKeeps: (reasons: string) => `${reasons}にも含まれているため、外してもライブラリに残ります。`,
    removeGone: 'ライブラリから外します。記録、リプレイ、お気に入り、最近のプレイは消えません。',
    keep: 'やめる',
    add: '追加',
    added: 'ライブラリに入っています。',
    cancel: '閉じる',
    loading: '読み込み中…',
    signIn: 'ログインして追加',
    failures: {
      'sign-in-required': 'ログインすると、どの端末でも同じライブラリを使えます。',
      'account-required':
        'ゲストアカウントではライブラリに追加できません。先にパスキーを追加するか、Google または Discord と連携してください。',
      'not-found': 'これは公開されていないか、もう利用できません。',
      unavailable: 'Registry に接続できませんでした。あとでもう一度試してください。',
      'not-imported': '難易度表を読めませんでした。あとでもう一度試してください。',
    } satisfies Record<AddFailure, string>,
  },
};

/** What the add dialog asks of the player, beside the Registry. */
export interface LibraryAddActions {
  readonly membership: LibraryMembership;
  /** After a follow or unfollow, so the library loads what changed. */
  subscriptionsChanged(): void;
  /** Keeps a Course's current revision in the library, in place of a revision kept before. */
  addCourse(course: RegistryCourse): Promise<void>;
  /** Whether the library keeps this revision of the Course. */
  hasCourse(course: RegistryCourse): boolean;
  /** Imports a difficulty table and remembers its URL; whether it imported. */
  addTable(tableURL: string): Promise<boolean>;
  hasTable(tableURL: string): boolean;
  /** After the dialog closes; `inLibrary` when its target was in it or added to it, before or in the dialog. */
  closed(inLibrary: boolean): void;
}

type DialogState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      name: string;
      detail: string;
      done: boolean;
      busy: boolean;
      /** The other subscriptions that bring the target in, which removing its own leaves (select-library spec §5.4). */
      others: readonly LibraryReason[];
      /** Asking before removing the target's own subscription. */
      confirming: boolean;
    }
  | { kind: 'failed'; failure: AddFailure; name?: string };

/** What a target is to the dialog once loaded: its name, a line about it, whether it is in already, and the change. */
interface Target {
  name: string;
  detail: string;
  done: boolean;
  /** The other subscriptions that bring it into the library; empty for a Course or a table. */
  others: readonly LibraryReason[];
  /** Adds (`true`) or removes (`false`); a failure, or nothing when it went through. */
  toggle(on: boolean): Promise<AddFailure | undefined>;
}

async function subscriptionTarget(
  request: SubscriptionRequest,
  t: (typeof TEXT)['en'],
  actions: LibraryAddActions,
): Promise<Target | { failure: AddFailure; name?: string }> {
  let name: string;
  let detail: string;
  let rowId: string | undefined;
  try {
    const catalog = await readCatalog(catalogURLOf(registryOrigin(location.hostname), request));
    name = catalog.target.name;
    // A chart's catalog lists the one release that delivers it now.
    const delivering = catalog.entries[0];
    if (request.type !== 'chart') detail = t.releases(catalog.entries.length);
    else if (delivering === undefined) return { failure: 'not-found', name };
    else {
      detail = delivering.artist;
      rowId = registryChartRowId(catalog.issuer, delivering.releaseId, request.id);
    }
  } catch {
    return { failure: 'not-found' };
  }
  const [subscriptions, reasons] = await Promise.all([fetchSubscriptions(), fetchLibraryReasons(request)]);
  if (!subscriptions.ok) return { failure: subscriptions.failure, name };
  return {
    name,
    detail,
    done: subscriptions.value.some((item) => item.type === request.type && item.id === request.id),
    // Without the reasons (a Scoreboard that cannot ask yet), the dialog says nothing about them.
    others: reasons.ok ? otherLibraryReasons(reasons.value, request) : [],
    async toggle(follow) {
      const answer = follow ? await putSubscription(request) : await deleteSubscription(request);
      if (!answer.ok) return answer.failure;
      if (follow && rowId && actions.membership.isExcluded(rowId)) actions.membership.setExcluded(rowId, false);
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
    return {
      name: course.name,
      detail: t.stages(course.course.stages.length),
      done: actions.hasCourse(course),
      others: [],
      toggle: async () => {
        await actions.addCourse(course);
        return undefined;
      },
    };
  }
  const answer = await fetchRegistryTable(origin, request.id);
  if (!answer.ok) return { failure: answer.failure };
  const { name, tableURL } = answer.value;
  return {
    name,
    detail: tableURL,
    done: actions.hasTable(tableURL),
    others: [],
    toggle: async () => ((await actions.addTable(tableURL)) ? undefined : 'not-imported'),
  };
}

/**
 * The confirmation an add link opens (`/library/add?type=…&id=…`, docs/registry-spec.md §3.5 and §3.7): it shows the
 * target, and only its button changes anything. An Artist, Team, Package or Track is added through the
 * Account (signed out, the dialog sends the player through sign-in and back); a Course joins the library's Courses, and a
 * difficulty table the tables in Options.
 */
export function openLibraryAddDialog(request: LibraryAddRequest, actions: LibraryAddActions): void {
  const t = TEXT[playerLang() === 'ja' ? 'ja' : 'en'];
  const subscription = isSubscriptionRequest(request);
  const container =
    subscription && (request.type === 'package' || request.type === 'artist' || request.type === 'team')
      ? request
      : undefined;
  let folderOnly = container ? actions.membership.folderOnly(container) : false;
  const dialog = document.createElement('dialog');
  dialog.className = 'dialog library-add-dialog';
  dialog.setAttribute('aria-labelledby', 'library-add-heading');
  document.body.append(dialog);
  let state: DialogState = { kind: 'loading' };
  let target: Target | undefined;

  const stopMembership = actions.membership.onChange(() => {
    if (container && state.kind === 'ready' && state.done) folderOnly = actions.membership.folderOnly(container);
    draw();
  });
  const close = () => {
    stopMembership();
    dialog.close();
    dialog.remove();
    // Leave the add link, so a reload does not ask again.
    history.replaceState(history.state, '', '/');
    actions.closed(state.kind === 'ready' && (state.done || state.others.length > 0));
  };
  const set = (next: DialogState) => {
    state = next;
    draw();
  };
  const toggle = async (on: boolean) => {
    if (state.kind !== 'ready' || target === undefined) return;
    const { name } = state;
    set({ ...state, busy: true });
    const failure = await target.toggle(on);
    if (failure !== undefined) return set({ kind: 'failed', failure, name });
    if (container) actions.membership.setFolderOnly(container, on && folderOnly);
    set({ ...state, done: on, busy: false, confirming: false });
  };
  const confirming = (on: boolean) => {
    if (state.kind === 'ready') set({ ...state, confirming: on });
  };
  const reasonsText = (reasons: readonly LibraryReason[]) =>
    reasons.map((reason) => t.reason(t.kinds[reason.kind], reason.name)).join(t.reasonSeparator);

  const lead = subscription
    ? request.type === 'chart'
      ? t.chartLead
      : t.lead
    : request.type === 'course'
      ? t.courseLead
      : t.tableLead;

  function actionButtons(done: boolean, busy: boolean, asking: boolean) {
    if (asking) {
      return html`<button class="btn" data-variant="outline" type="button" @click=${() => confirming(false)}>
          ${t.keep}
        </button>
        <button
          class="btn"
          data-variant="destructive"
          type="button"
          ?disabled=${busy}
          @click=${() => void toggle(false)}
        >
          ${t.unfollow}
        </button>`;
    }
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
          @click=${() => confirming(true)}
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
    const { name, detail, done, others } = state;
    const status = state.confirming
      ? others.length > 0
        ? t.removeKeeps(reasonsText(others))
        : t.removeGone
      : done
        ? subscription
          ? t.following
          : t.added
        : others.length > 0
          ? `${t.through(reasonsText(others))} ${lead}`
          : lead;
    return html`<p class="font-semibold">${name}</p>
      <p class="text-sm break-all">${detail}</p>
      ${
        container && !state.confirming
          ? html`<label
              ><input
                type="checkbox"
                .checked=${folderOnly}
                ?disabled=${state.busy}
                @change=${(event: Event) => {
                  folderOnly = (event.currentTarget as HTMLInputElement).checked;
                  if (done) actions.membership.setFolderOnly(container, folderOnly);
                  draw();
                }}
              />
              ${t.folderOnly}</label
            >`
          : nothing
      }
      <p class="text-muted-foreground text-sm" role=${state.confirming ? 'alert' : nothing}>
        ${container && folderOnly && !state.confirming ? t.folderStatus : status}
        ${container && actions.membership.pending ? t.pending : nothing}
      </p>`;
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
    if (state.confirming) return html`<footer>${actionButtons(state.done, state.busy, true)}</footer>`;
    return html`<footer>${cancel} ${actionButtons(state.done, state.busy, false)}</footer>`;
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
    const { name, detail, done, others } = loaded;
    set({ kind: 'ready', name, detail, done, busy: false, others, confirming: false });
  })();
}
