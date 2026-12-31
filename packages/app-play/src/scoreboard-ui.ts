import { localOnly } from './local-only.ts';
import { currentLibraryOwner, UNVERIFIED_OWNER } from './services/library-owner.ts';
import {
  accountIdentityTemplate,
  skeletonGroupTemplate,
  skeletonTemplate,
  type BeMusicStatusElement,
} from '@be-music/service-web-theme/client';
import { html, nothing, render, type TemplateResult } from 'lit';
import { paneOptions, selectBinding, setDisabled, type PaneBinding } from './pane-controls.ts';
import { optionLabel } from './ui/options/labels.ts';
import {
  type BeMusicReplay,
  type ReplayRecorderInfo,
  resolveCoursePlayedRuleset,
} from '@be-music/player-engine/replay';
import { OFFLINE_RANKING, type ChartRanking, type LibraryChart } from '@be-music/player-scene-model';
import type { OptionContainer } from './ui/options-controls.ts';

import {
  keepScoreboardAccount,
  signInToScoreboard,
  describeAccountChip,
  readScoreboardAccount,
  silentSignInPath,
  readStartAccountState,
  rememberStartAccountState,
  startAccountPlaceholder,
  type AccountChip,
  accountPlayerName,
  describeScoreboardAccountForm,
  describeStartAccount,
  shouldTurnOnSubmitting,
  signOutOfScoreboard,
  startAccountActionLabels,
  type AccountActionResult,
  type ScoreboardAccount,
} from './account.ts';
import { Latest } from './latest.ts';
import { onPlayerLangChange, playerLang, playerText } from './player-copy.ts';
import { setPlayerHeaderAccount } from './player-header.ts';
import { defaultStorage } from './player-storage.ts';
import { scoreboardAvatarURL, scoreboardLink } from './service-links.ts';
import type { BeMusicCourseReplay } from '@be-music/player-engine/replay';
import { resolveReplayRecordPolicy } from '@be-music/player-engine/records';
import {
  describeCourseScoreboardResult,
  describeScoreboardResult,
  describeSkippedCourseSubmission,
  describeSkippedSubmission,
  prepareCourseScoreboardSubmission,
  prepareScoreboardSubmission,
} from './scoreboard.ts';
import { ScoreboardOutbox } from './scoreboard-outbox.ts';
import { createIndexedDBOutboxStore } from './services/scoreboard-outbox-database.ts';
import {
  answeredPlayRanking,
  failedPlayRanking,
  sendingPlayRanking,
  unsentPlayRanking,
  withSummaryCounts,
} from './services/sent-play-ranking.ts';
import { resolvePlayStanding, shouldSubmitPlay, type ScoreboardSubmitRule } from './scoreboard-submit-rule.ts';
/** The "Submit when" choices, by their English text (`OPTION_LABELS_JA` has their Japanese). */
const SUBMIT_RULE_CHOICES: Record<string, ScoreboardSubmitRule> = {
  'EX-SCORE improves (first play always)': 'improved',
  Always: 'always',
};
/** What a play is sent by: the "Submit to Scoreboard" toggle and the "Submit when" rule as they were when it started. */
export interface SubmitTerms {
  readonly submit: boolean;
  readonly rule: ScoreboardSubmitRule;
}

/** What the panel needs from the player: the remembered toggle, the status line and the recorder it names as client. */
export interface ScoreboardPanelHost {
  /** The remembered settings holding the "Submit to Scoreboard" toggle (`guiState`), read on use. */
  settings(): {
    submitToScoreboard: boolean;
    scoreboardSubmitRule: ScoreboardSubmitRule;
  };
  /** Remembers {@link settings}, as an edit in the Options dialog does. */
  saveSettings(): void;
  /** The internet ranking of a chart as it is known now, for the result a play of it shows. */
  chartRanking?(chartEntry: LibraryChart): ChartRanking;
  /** The Scoreboard said who is signed in (`undefined`: no one). Not called when it could not be reached. */
  accountRead?(account: { readonly handle: string } | undefined): void;
  /** A play reached the Scoreboard, so what it lists may have changed. */
  submitted?(): void;
  setStatus(text: string): void;
  warn(message: string, error: unknown): void;
  recorder: Omit<ReplayRecorderInfo, 'engine'>;
}
/** The `Be-Music-Client` header a submission carries: `be-music-web/0.5.0 (build abc)`. */
export function describeSubmittingClient(recorder: Omit<ReplayRecorderInfo, 'engine'>): string {
  return `${recorder.name}/${recorder.version}${recorder.build !== undefined ? ` (build ${recorder.build})` : ''}`;
}
/**
 * The start card's account note, hint and actions while the account is read, shaped like the card the player saw last
 * time ({@link startAccountPlaceholder}): a line where the account will be named, then the hint and each action button
 * with their own text, shimmering and unreadable, so the card keeps its size when the account arrives.
 */
export function startAccountLoadingTemplates(state: AccountChip['state'] = readStartAccountState(defaultStorage())): {
  label: TemplateResult;
  hint: TemplateResult;
  actions: TemplateResult;
} {
  const placeholder = startAccountPlaceholder(state);
  const labels = startAccountActionLabels(state);
  return {
    label: skeletonGroupTemplate({
      locale: playerLang(),
      label: playerText().shell.checkingAccount,
      content: skeletonTemplate({ shape: 'line', width: '18ch' }),
    }),
    hint:
      placeholder.hint === undefined
        ? html``
        : html`<span class="be-music-skeleton-fill" aria-hidden="true">${placeholder.hint}</span>`,
    actions: html`${placeholder.actions.map(
      (action) =>
        html`<span class="btn be-music-skeleton-fill" data-size="sm" aria-hidden="true">${labels[action]}</span>`,
    )}`,
  };
}

/** Puts {@link startAccountLoadingTemplates} into the start card, until the account has been read. */
export function renderStartAccountLoading(root: ParentNode = document): void {
  const label = root.querySelector<HTMLElement>('#start-account-label');
  const hint = root.querySelector<HTMLElement>('#start-account-hint');
  const actions = root.querySelector<HTMLElement>('#start-account-actions');
  const view = startAccountLoadingTemplates();
  if (label !== null) render(view.label, label);
  if (hint !== null) render(view.hint, hint);
  if (actions !== null) render(view.actions, actions);
}

/**
 * Everything the player shows of the Scoreboard: the start card's row (submission checkbox, account and its sign-in /
 * sign-up buttons), the Options dialog folder (the same toggle, account row and account buttons), the shared header's
 * account control, and submitting a finished play. Submitting needs an account; a guest one is enough. Keeping a guest
 * account with a passkey, Google or Discord makes it a regular one, and signing in to another account moves the guest's
 * plays into it.
 */
export class ScoreboardPanel {
  private submitController: PaneBinding | undefined;
  private submitRuleController: PaneBinding | undefined;
  /** The Options dialog's account form, rendered again whenever the account or the language changes. */
  private accountForm: HTMLElement | undefined;
  /** The account state last shown, so signing in (or arriving signed in) can be told from a refresh. */
  private shownState: 'signed-in' | 'anonymous' | 'signed-out' | undefined;
  /** The account last painted, so a Help language switch can paint it again. */
  private shownAccount: ScoreboardAccount | undefined;
  private accountReady = false;
  private readonly accountReads = new Latest();
  private firstResult = false;
  private signedOut = false;

  /** Offer sign-in only on the first counted result, after the account service confirms there is no session. */
  public setFirstResult(first: boolean): void {
    if (first === this.firstResult) return;
    this.firstResult = first;
    this.renderRankingInvitation();
  }

  private renderRankingInvitation(): void {
    const root = document.querySelector<HTMLElement>('#result-ranking');
    if (!root) return;
    const copy = playerText().lb;
    render(
      this.firstResult && this.signedOut && !localOnly
        ? html`<aside class="ranking-invitation" aria-label="Scoreboard">
            <div><strong>${copy.joinRanking}</strong><span id="ranking-hint">${copy.joinRankingHint}</span></div>
            <button
              class="btn"
              data-size="sm"
              type="button"
              aria-describedby="ranking-hint"
              @click=${() => this.openSignIn()}
            >
              <span>${copy.joinRankingAction}</span><span>${copy.joinRankingCompact}</span>
            </button>
          </aside>`
        : nothing,
      root,
    );
  }

  private signedInName: string | undefined;
  /** The name of a kept (non-guest) account, which a play shows; `undefined` signed out or as a guest. */
  get playerName(): string | undefined {
    return this.signedInName;
  }
  private latchedTerms: SubmitTerms = { submit: false, rule: 'improved' };
  /**
   * What the current play is sent by. Take it as the play ends, before any wait: the next play's start replaces it.
   */
  get submitTerms(): SubmitTerms {
    return this.latchedTerms;
  }
  private playing = false;
  /** The plays on their way to the Scoreboard, kept while it cannot be reached. */
  private readonly outbox: ScoreboardOutbox;
  private readonly host: ScoreboardPanelHost;
  constructor(host: ScoreboardPanelHost) {
    this.host = host;
    this.outbox = new ScoreboardOutbox({
      store: createIndexedDBOutboxStore(),
      owner: currentLibraryOwner,
      client: describeSubmittingClient(host.recorder),
      maySendKept: () => !localOnly && !this.playing && host.settings().submitToScoreboard,
      settledKept: (sent, refused) => {
        const copy = playerText().lb;
        host.setStatus(
          [
            ...(sent > 0 ? [copy.sentKept(sent)] : []),
            ...(refused.length > 0 ? [copy.notSubmitted(refused.join(', '))] : []),
          ].join(' · '),
        );
        if (sent === 0) return;
        host.submitted?.();
        // Not in a play that has started meanwhile: a changed account reloads the page.
        if (!this.playing) void this.refreshAccount();
      },
      warn: (message, error) => host.warn(message, error),
    });
    renderStartAccountLoading();
    onPlayerLangChange(() => {
      if (!this.accountReady) {
        renderStartAccountLoading();
        return;
      }
      this.renderRankingInvitation();
      this.renderAccountForm();
      this.renderStartAccount(this.shownAccount);
    });
  }
  /** Fills the Options dialog's Scoreboard folder, placing each row by its id in `options-layout.json`. */
  buildFolder(place: (id: string) => Pick<OptionContainer, 'addElement' | 'addBinding'>): void {
    // The account first, as a sign-in form: who plays are sent as, and how to sign in, keep the account or sign out.
    this.accountForm = document.createElement('div');
    this.accountForm.className = 'scoreboard-account-form';
    place('scoreboardAccount').addElement(this.accountForm);
    this.renderAccountForm();
    // Submission — OFF by default. When enabled, a finished manual play is sent to the Scoreboard API (same origin,
    // `/api/*`) as the result scene mounts; the result shows the rank in the status line.
    const settings = this.host.settings();
    const startCheckbox = document.querySelector<HTMLInputElement>('#start-submit');
    this.submitController = place('submitToScoreboard')
      .addBinding(settings, 'submitToScoreboard', { label: 'Submit to Scoreboard' })
      .on('change', ({ value }) => {
        settings.submitToScoreboard = value;
        if (startCheckbox !== null) startCheckbox.checked = value;
      });
    // When a play is sent: only when it beats the player's best EX-SCORE on the chart (its first play always), or always.
    const submitRule = selectBinding(
      place('scoreboardSubmitRule'),
      settings,
      'scoreboardSubmitRule',
      'Submit when',
      SUBMIT_RULE_CHOICES,
    );
    submitRule.on('change', ({ value }) => {
      settings.scoreboardSubmitRule = value;
    });
    // The dialog relabels its controls, not a select's choices: these follow the player's language here.
    const relabelChoices = () => {
      submitRule.options = paneOptions(SUBMIT_RULE_CHOICES).map((choice) => ({
        ...choice,
        text: optionLabel(choice.text, playerLang()),
      }));
    };
    relabelChoices();
    onPlayerLangChange(relabelChoices);
    this.submitRuleController = submitRule;
    // The start card's checkbox is the same setting, and is remembered like any Options dialog change.
    if (startCheckbox !== null) {
      startCheckbox.checked = settings.submitToScoreboard;
      startCheckbox.addEventListener('change', () => {
        this.setSubmitting(startCheckbox.checked);
        this.host.saveSettings();
      });
    }
    void this.refreshAccount({ signInSilently: true });
    // A page restored from the back-forward cache missed what happened on other hosts meanwhile.
    addEventListener('pageshow', (event) => {
      if (event.persisted) void this.refreshAccount({ signInSilently: true });
    });
    addEventListener('online', () => void this.outbox.flush());
  }
  /** Runs an account action, reporting it in the status line and under the start card's account row. */
  private async runAccountAction(
    label: string,
    action: () => Promise<AccountActionResult>,
    onSuccess?: () => void,
  ): Promise<void> {
    const status = document.querySelector<BeMusicStatusElement>('#start-account-status');
    const say = (text: string) => {
      this.host.setStatus(text);
      if (status !== null) status.message = text;
    };
    say(`${label}…`);
    try {
      const result = await action();
      say(result.ok ? '' : `${label} failed: ${result.error}`);
      if (result.ok) {
        this.host.setStatus(`${label}: done`);
        onSuccess?.();
      }
    } catch (error) {
      say(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    await this.refreshAccount();
  }
  /**
   * Latches the toggle and the "Submit when" rule for the play about to start, and locks both until {@link unlock}.
   */
  lockForPlay(): void {
    this.playing = true;
    const settings = this.host.settings();
    this.latchedTerms = { submit: !localOnly && settings.submitToScoreboard, rule: settings.scoreboardSubmitRule };
    setDisabled(this.submitController, true);
    setDisabled(this.submitRuleController, true);
  }
  unlock(): void {
    this.playing = false;
    setDisabled(this.submitController, false);
    setDisabled(this.submitRuleController, false);
    void this.outbox.flush();
  }
  /**
   * Sends the play to the Scoreboard when "Submit to Scoreboard" was on at song start and the "Submit when" rule
   * latched with it (`terms`, the play's own {@link submitTerms}) lets the play through (`shouldSubmitPlay`, for
   * `exScore`, the play's own EX-SCORE). Runs in the background: the result screen never waits for it, and its outcome
   * (rank, or why it was not sent) goes to the status line. A play the Scoreboard does not answer for is kept and sent
   * later ({@link ScoreboardOutbox}). Returns the ranking the play was sent to as it stands whenever it is asked, for the
   * result skins: offline until it is known whether the play is sent. `undefined` when plays are not submitted.
   */
  maybeSubmit(
    { submit, rule }: SubmitTerms,
    replay: BeMusicReplay | undefined,
    chartEntry: LibraryChart,
    exScore?: number,
  ): (() => ChartRanking) | undefined {
    if (!submit || replay === undefined) return undefined;
    let shown = OFFLINE_RANKING;
    this.submitPlay(rule, replay, chartEntry, exScore, (ranking) => (shown = ranking)).catch((error: unknown) =>
      this.host.warn('scoreboard submission failed', error),
    );
    return () => withSummaryCounts(shown, this.host.chartRanking?.(chartEntry));
  }
  /** {@link maybeSubmit} once the play is one to submit; `show` takes the ranking whenever it changes. */
  private async submitPlay(
    rule: ScoreboardSubmitRule,
    replay: BeMusicReplay,
    chartEntry: LibraryChart,
    exScore: number | undefined,
    show: (ranking: ChartRanking) => void,
  ): Promise<void> {
    const before = this.host.chartRanking?.(chartEntry);
    const notSent = (message: string): void => {
      this.host.setStatus(message);
      show(unsentPlayRanking(message));
    };
    const standing = resolvePlayStanding(replay, exScore);
    const best = rule === 'always' || standing === undefined ? undefined : await this.outbox.best(standing);
    if (!shouldSubmitPlay(rule, exScore, best)) return notSent(playerText().lb.notImproved);
    const prepared = prepareScoreboardSubmission(replay, chartEntry.chart, chartEntry.chartPath);
    if (!prepared.ok) return notSent(describeSkippedSubmission(prepared.reason));
    const playedRuleset = replay.play.rules.ruleset;
    const board = resolveReplayRecordPolicy(replay).scoreboard;
    const sending = sendingPlayRanking(before, board, performance.now());
    show(sending);
    const { result, error, kept } = await this.outbox.send('play', prepared.submission, standing);
    const now = performance.now();
    if (result === undefined || result.status === 'failed') {
      if (result === undefined) this.host.warn('scoreboard submission failed', error);
      const copy = playerText().lb;
      const reason = result?.error ?? copy.networkError;
      const message = kept ? copy.kept(reason) : copy.notSubmitted(reason);
      this.host.setStatus(message);
      show(failedPlayRanking(sending, now, message));
    } else {
      const outcome = describeScoreboardResult(result, playedRuleset, board);
      this.host.setStatus(outcome);
      // A ranked play's place has readouts of its own: the message says only that it was sent.
      const message = result.unranked === undefined ? playerText().lb.submitted : outcome;
      show(answeredPlayRanking(sending, result, playedRuleset, now, message));
      this.host.submitted?.();
    }
    // Refresh the account row; the submission may have changed what it shows.
    if (result !== undefined) void this.refreshAccount();
  }
  /**
   * Sends a finished course run to the Scoreboard when "Submit to Scoreboard" was on when its last stage started,
   * whatever the "Submit when" rule (a run is ranked by more than its EX-SCORE, and it is few requests), as
   * {@link maybeSubmit} does for one play. `stageSongs` are the course's stages as it played them, in order (their
   * charts rebuild each played stage's fingerprint documents, and go to the server for the stages it rebuilds: the
   * unreached ones, and all of a NONSTOP run). The course rank goes to the status line.
   */
  maybeSubmitCourse(courseReplay: BeMusicCourseReplay, stageSongs: readonly LibraryChart[]): void {
    if (!this.latchedTerms.submit) return;
    const prepared = prepareCourseScoreboardSubmission(
      courseReplay,
      stageSongs.map((chartEntry) => ({ chart: chartEntry.chart, chartPath: chartEntry.chartPath })),
    );
    if (!prepared.ok) {
      this.host.setStatus(describeSkippedCourseSubmission(prepared.reason));
      return;
    }
    // Every stage of a ranked run is judged under one ruleset (the server refuses mixed ones).
    const playedRuleset = resolveCoursePlayedRuleset(courseReplay) ?? 'lr2';
    void this.outbox.send('course', prepared.submission).then(({ result, error, kept }) => {
      const copy = playerText().lb;
      if (kept) this.host.setStatus(copy.courseKept(result?.status === 'failed' ? result.error : copy.networkError));
      else if (result === undefined) this.host.setStatus(copy.courseNotSubmitted(copy.networkError));
      else this.host.setStatus(describeCourseScoreboardResult(result, playedRuleset));
      if (result === undefined) this.host.warn('scoreboard course submission failed', error);
      else void this.refreshAccount();
    });
  }
  /**
   * Re-reads the account into the Options dialog's "Account" row and the shared header. With `signInSilently`, a page
   * that is signed out while someone signed in on another host goes to pick that sign-in up, as a page load through
   * the Worker does; the service worker's cached shell and the back-forward cache skip the Worker. A read that fails
   * says nothing of the account, so what the answer before it said stays.
   */
  async refreshAccount({ signInSilently = false }: { signInSilently?: boolean } = {}): Promise<void> {
    const request = this.accountReads.begin();
    const { account, reached, silentSignIn, owner } = await readScoreboardAccount();
    if (!request.current) return;
    const signIn = signInSilently && silentSignIn === true && window.top === window;
    if (!reached && this.accountReady && !signIn) return;
    if (
      owner &&
      currentLibraryOwner() &&
      currentLibraryOwner() !== UNVERIFIED_OWNER &&
      owner !== currentLibraryOwner()
    ) {
      location.reload();
      return;
    }
    if (signIn) {
      location.assign(silentSignInPath(`${location.pathname}${location.search}${location.hash}`));
      return;
    }
    this.showAccount(account, reached);
  }
  /** Shows `account` everywhere the page does; `reached` is false before the Scoreboard ever answered. */
  private showAccount(account: ScoreboardAccount | undefined, reached: boolean): void {
    this.shownAccount = account;
    this.accountReady = true;
    this.signedInName = accountPlayerName(account);
    const state = describeAccountChip(account).state;
    // A player who is signed in takes part: submitting turns on when they arrive signed in or sign in, not on every
    // refresh, so unticking it during a session sticks.
    if (shouldTurnOnSubmitting(this.shownState, state)) this.setSubmitting(true);
    this.shownState = state;
    this.signedOut = reached && state === 'signed-out';
    this.renderRankingInvitation();
    // Only an answer shapes the next visit's placeholder: a failed request (offline, a reload mid-request) says nothing.
    if (reached) rememberStartAccountState(state, defaultStorage());
    if (reached) this.host.accountRead?.(account);
    // The Scoreboard answers, and someone is signed in to it: what is kept from before can go.
    if (account !== undefined) void this.outbox.flush();
    this.renderAccountForm();
    this.renderStartAccount(account);
    setPlayerHeaderAccount(
      account === undefined
        ? undefined
        : {
            handle: account.handle,
            displayName: account.displayName,
            anonymous: account.anonymous,
            avatarUrl: account.avatarUrl,
          },
    );
  }
  /** Shows account controls in Options. Accounts owns registration, guest creation and sign-in. */
  private renderAccountForm(): void {
    const root = this.accountForm;
    if (root === undefined) return;
    if (!this.accountReady) {
      render(
        skeletonGroupTemplate({
          locale: playerLang(),
          label: playerText().shell.checkingAccount,
          content: html`${skeletonTemplate({ shape: 'circle', width: '40px' })}${skeletonTemplate({ shape: 'line', width: '18ch' })}`,
        }),
        root,
      );
      return;
    }
    const account = this.shownAccount;
    const view = describeScoreboardAccountForm(account);
    const copy = playerText().account;
    const locale = playerLang();
    const has = (action: Parameters<typeof view.actions.includes>[0]) => view.actions.includes(action);
    const takePart = () => this.setSubmitting(true);
    render(
      html`<section class="grid gap-3 border-b pb-4" data-state=${view.state}>
        ${
          account === undefined
            ? html`<header class="space-y-1">
                <h3 class="text-base font-semibold">${view.title}</h3>
                <p class="text-muted-foreground text-sm">${view.lead}</p>
              </header>`
            : html`<div class="flex items-center justify-between gap-3">
                  ${accountIdentityTemplate({
                    account: {
                      handle: account.handle,
                      displayName: account.displayName,
                      anonymous: account.anonymous,
                      ...(account.avatarUrl === undefined
                        ? {}
                        : { avatarURL: scoreboardAvatarURL(account.avatarUrl, location.hostname) }),
                    },
                    locale,
                  })}
                  <div class="flex shrink-0 items-center gap-2">
                    <a
                      class="btn shrink-0"
                      data-size="sm"
                      data-variant="ghost"
                      href=${scoreboardLink(`/players/${encodeURIComponent(account.handle)}`, location.hostname)}
                      target="_blank"
                      rel="noopener"
                      title=${playerText().shell.yourPage}
                      >${copy.myPage}</a
                    >
                    <button
                      class="btn"
                      type="button"
                      data-size="sm"
                      data-variant="outline"
                      @click=${() => this.signOut()}
                    >
                      ${copy.signOut}
                    </button>
                  </div>
                </div>
                <p class="text-muted-foreground text-sm">${view.lead}</p>`
        }
        ${
          has('keep')
            ? html`<button
                class="btn w-full"
                type="button"
                @click=${() => void this.runAccountAction(copy.keep, keepScoreboardAccount, takePart)}
              >
                ${copy.keep}
              </button>`
            : nothing
        }
        ${has('sign-in') ? html`<button class="btn w-full" type="button" data-variant=${view.state === 'anonymous' ? 'outline' : nothing} @click=${() => this.openSignIn()}>${view.state === 'anonymous' ? copy.signIn : copy.entry}</button>` : nothing}
      </section>`,
      root,
    );
  }
  /** Continue on Accounts and return to the current Play URL. */
  public openSignIn(): void {
    signInToScoreboard(this.shownAccount?.anonymous === true);
  }
  /** Signs out, as the account form's Sign out does; the header's account menu calls it. */
  public signOut(): void {
    // Signed out for certain, whether or not the account can be read after it.
    void this.runAccountAction(playerText().account.signOut, signOutOfScoreboard, () =>
      this.showAccount(undefined, true),
    );
  }
  /** Fills the start card's account row: who the plays go to, a link to their page, and the actions that fit. */
  private renderStartAccount(account: ScoreboardAccount | undefined): void {
    const row = document.querySelector<HTMLElement>('#start-account');
    const label = document.querySelector<HTMLElement>('#start-account-label');
    const actions = document.querySelector<HTMLElement>('#start-account-actions');
    if (row === null || label === null || actions === null) return;
    const view = describeStartAccount(account);
    row.dataset.state = view.state;
    const hint = document.querySelector<HTMLElement>('#start-account-hint');
    if (hint !== null) render(view.hint ?? '', hint);
    render(
      view.href !== undefined
        ? html`<a
            href=${scoreboardLink(view.href, location.hostname)}
            target="_blank"
            rel="noopener"
            title=${playerText().shell.yourPage}
            >${view.label}</a
          >`
        : view.label,
      label,
    );
    // Localization must not restore the boot's loading placeholder over the current account.
    render(
      view.actions.map(
        (action) =>
          html`<button
            class="btn"
            type="button"
            data-size="sm"
            data-variant=${action !== 'keep' && view.state !== 'signed-out' ? 'outline' : nothing}
            @click=${() => {
              if (action === 'sign-out') this.signOut();
              else if (action === 'keep')
                void this.runAccountAction(playerText().account.manage, keepScoreboardAccount);
              else this.openSignIn();
            }}
          >
            ${startAccountActionLabels(view.state)[action]}
          </button>`,
      ),
      actions,
    );
  }
  /**
   * Turns submitting on or off everywhere it shows. Signing in turns it on without saving the settings, as arriving
   * signed in does again: a save would make this browser's options look newer than the account's, about to be read.
   */
  private setSubmitting(value: boolean): void {
    this.host.settings().submitToScoreboard = value;
    const checkbox = document.querySelector<HTMLInputElement>('#start-submit');
    if (checkbox) checkbox.checked = value;
    this.submitController?.refresh();
  }
}
