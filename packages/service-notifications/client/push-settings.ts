import { LitElement, css, html, nothing, type PropertyDeclarations, type TemplateResult } from 'lit';
import {
  asksForPermission,
  readPushState,
  showTrialNotification,
  turnOffPush,
  turnOnPush,
  watchPermission,
  type PushState,
} from './push.ts';

const TEXT = {
  en: {
    unsupported:
      'This browser does not support push notifications. Notifications still appear in the list on this page.',
    browser: 'This browser',
    only: 'Save types without turning on notifications',
    off: 'Off',
    on: 'On',
    start: 'Turn on notifications',
    explain: 'Before you turn them on',
    what: 'When you allow notifications, we’ll save your choices for all browsers.',
    stop: 'You can stop them on this page at any time. Signing out stops them too.',
    next: 'Your browser asks next whether this site may send notifications. Choose “Allow”.',
    proceed: 'Open browser permission prompt',
    cancel: 'Not now',
    asking: 'Choose “Allow” in the question your browser shows.',
    saving: 'Turning push notifications on…',
    dismissed: 'Nothing was allowed, so nothing changed. You can try again whenever you like.',
    done: 'All set. New notifications arrive here even while the page is closed.',
    trial: 'Show test notification',
    trialShown: 'Test notification sent.',
    trialHelp:
      "If nothing appeared, check that your device's settings allow notifications from this browser, and that no focus or do-not-disturb mode is on.",
    trialTitle: 'Notifications are on',
    trialBody: 'This is how they appear on this device.',
    turnOff: 'Turn off notifications',
    denied: 'Notifications from this site are blocked in your browser. To receive them:',
    deniedSteps: [
      'Open the site settings, from the icon beside the address or from the settings of your browser.',
      'Set “Notifications” to “Allow”.',
      'Come back to this page and check again.',
    ],
    recheck: 'Check again',
    install: 'On iPhone and iPad, push notifications need this site on the Home Screen:',
    installSteps: [
      'Open the Share menu of Safari and choose “Add to Home Screen”.',
      'Open the site from its new icon, and sign in if it asks.',
      'Open this page there and turn push notifications on.',
    ],
    failed: 'That did not work. Check your connection and try again in a moment.',
  },
  ja: {
    unsupported: 'このブラウザは Push 通知に対応していません。通知は、このページの一覧でいつでも確認できます。',
    browser: 'このブラウザ',
    only: '通知を有効にせずに種類だけ保存する',
    off: 'オフ',
    on: 'オン',
    start: '通知を有効にする',
    explain: '有効にする前に',
    what: '通知を許可すると、選んだ種類をすべてのブラウザに適用します。',
    stop: 'このページでいつでも止められます。ログアウトしたときも止まります。',
    next: '次に、ブラウザが通知を許可するかどうかを確認します。「許可」を選んでください。',
    proceed: 'ブラウザの許可画面を開く',
    cancel: '今はしない',
    asking: 'ブラウザに表示された確認で「許可」を選んでください。',
    saving: 'Push 通知を有効にしています…',
    dismissed: '許可されなかったため、何も変更していません。いつでもやり直せます。',
    done: 'このブラウザで通知を受け取れるようになりました。',
    trial: 'テスト通知を表示',
    trialShown: 'テスト通知を送信しました。',
    trialHelp:
      '何も表示されないときは、端末の設定でこのブラウザの通知が許可されているか、集中モードやおやすみモードになっていないかを確認してください。',
    trialTitle: '通知は有効です',
    trialBody: 'この端末では、このように表示されます。',
    turnOff: '通知をオフにする',
    denied: 'ブラウザで、このサイトの通知がブロックされています。受け取るには、次の手順で許可してください。',
    deniedSteps: [
      'アドレスの横のアイコンか、ブラウザの設定から、このサイトの設定を開きます。',
      '「通知」を「許可」に変えます。',
      'このページに戻り、もう一度確認します。',
    ],
    recheck: 'もう一度確認する',
    install: 'iPhone と iPad で Push 通知を受け取るには、このサイトをホーム画面に追加してください。',
    installSteps: [
      'Safari の共有メニューを開き、「ホーム画面に追加」を選びます。',
      '追加されたアイコンからサイトを開き、必要ならログインします。',
      '開いたサイトでこのページを表示し、Push 通知を有効にします。',
    ],
    failed: '変更できませんでした。接続を確認し、少し待ってからもう一度お試しください。',
  },
} as const;

/** Where the person is between the browser's states: reading what happens next, answering the browser, or done. */
type Step = 'explain' | 'asking' | 'saving' | 'dismissed' | 'done' | 'trial';

/**
 * Turns the pushes to this browser on and off, isolated from htmx's light-DOM morphs. A browser asks for permission only
 * once, so the element first says what will arrive and what the browser will ask.
 */
export class BeMusicPushSettingsElement extends LitElement {
  static override properties: PropertyDeclarations = {
    publicKey: { attribute: 'public-key' },
    locale: {},
    state: { state: true },
    step: { state: true },
    busy: { state: true },
    failed: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
      min-height: 2rem;
      font-size: 0.875rem;
      line-height: 1.5;
    }
    :host,
    .panel {
      display: grid;
      gap: 0.75rem;
    }
    .heading {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .badge {
      padding: 0.125rem 0.5rem;
      border-radius: 1rem;
      background: var(--muted);
      font-size: 0.75rem;
      font-weight: 500;
    }
    summary {
      cursor: pointer;
      color: var(--muted-foreground);
    }
    details[open] summary {
      margin-bottom: 0.5rem;
    }
    .panel {
      padding: 1rem;
      border: 1px solid var(--border);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    p,
    h3,
    ul,
    ol {
      margin: 0;
      font-size: inherit;
    }
    h3 {
      font-weight: 600;
    }
    ul,
    ol {
      display: grid;
      gap: 0.25rem;
      padding-inline-start: 1.25rem;
    }
    .quiet {
      color: var(--muted-foreground);
    }
    .error {
      color: var(--destructive);
    }
    button {
      min-height: 2rem;
      padding: 0 0.75rem;
      border: 1px solid var(--border);
      border-radius: var(--radius-md, 0.375rem);
      background: var(--background);
      color: var(--foreground);
      font: inherit;
      font-weight: 500;
      cursor: pointer;
    }
    .badge.on,
    button.primary {
      border-color: var(--primary);
      background: var(--primary);
      color: var(--primary-foreground);
    }
    :focus-visible {
      outline: 2px solid var(--ring);
      outline-offset: 2px;
    }
    h3:focus-visible {
      outline: none;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `;
  declare publicKey: string;
  declare locale: string;
  declare state: PushState | undefined;
  declare step: Step | undefined;
  declare busy: boolean;
  declare failed: boolean;
  private stopWatching: (() => void) | undefined;

  constructor() {
    super();
    this.publicKey = '';
    this.locale = 'en';
    this.busy = false;
    this.failed = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.read();
    // Someone who allows or blocks the site in the browser's settings sees it here at once.
    this.stopWatching = watchPermission(() => {
      if (!this.busy) void this.read();
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopWatching?.();
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.failed = false;
    try {
      await action();
    } catch {
      this.failed = true;
      this.step = undefined;
      // Whatever failed, the button offers the way on.
      this.state ??= 'off';
    } finally {
      this.busy = false;
    }
  }

  private readonly read = () =>
    this.run(async () => {
      const state = await readPushState(this.publicKey);
      if (state !== this.state) this.step = undefined;
      this.state = state;
    });

  private start(): void {
    this.failed = false;
    // A browser that was asked before does not ask again.
    if (!asksForPermission()) return void this.turnOn();
    this.step = 'explain';
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('h3')?.focus());
  }

  private readonly cancel = () => {
    this.step = undefined;
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLButtonElement>('button.primary')?.focus());
  };

  private readonly turnOn = () =>
    this.run(async () => {
      this.step = asksForPermission() ? 'asking' : 'saving';
      const kinds = Array.from(
        this.querySelectorAll<HTMLInputElement>('input[name="kind"]:checked'),
        (input) => input.value,
      );
      const answer = await turnOnPush(this.publicKey, () => (this.step = 'saving'), kinds);
      this.state = answer === 'dismissed' ? 'off' : answer;
      this.step = answer === 'dismissed' ? 'dismissed' : answer === 'on' ? 'done' : undefined;
    });

  private readonly turnOff = () =>
    this.run(async () => {
      this.state = await turnOffPush();
      this.step = undefined;
    });

  private readonly showTrial = () =>
    this.run(async () => {
      await showTrialNotification(this.text.trialTitle, this.text.trialBody);
      this.step = 'trial';
    });

  private get text() {
    return this.locale === 'ja' ? TEXT.ja : TEXT.en;
  }

  private button(label: string, action: () => unknown, primary = false): TemplateResult {
    return html`<button type="button" class=${primary ? 'primary' : ''} ?disabled=${this.busy} @click=${action}>
      ${label}
    </button>`;
  }

  protected override render(): TemplateResult | typeof nothing {
    const t = this.text;
    const on = this.state === 'on';
    const off = this.state === 'off';
    return html`<div class="heading">
        <slot name="heading"></slot>
        ${on || off ? html`<span role="status" class=${on ? 'badge on' : 'badge'}>${t.browser} · ${on ? t.on : t.off}</span>` : nothing}
      </div>
      ${off || on ? html`<slot name="lead"></slot>` : nothing} ${this.state && !off ? this.view(this.state) : nothing}
      <div ?inert=${this.busy}><slot></slot></div>
      ${off ? this.view('off') : nothing} ${this.failed ? html`<p class="error" role="alert">${t.failed}</p>` : nothing}
      ${
        off
          ? html`<details ?inert=${this.busy}>
              <summary>${t.only}</summary>
              <slot name="save"></slot>
            </details>`
          : html`<div ?inert=${this.busy}><slot name="save"></slot></div>`
      }`;
  }

  private view(state: PushState): TemplateResult {
    const t = this.text;
    const steps = (lines: readonly string[]) =>
      html`<ol>
        ${lines.map((line) => html`<li>${line}</li>`)}
      </ol>`;
    if (state === 'unsupported') return html`<p>${t.unsupported}</p>`;
    if (state === 'install')
      return html`<p>${t.install}</p>
        ${steps(t.installSteps)}`;
    if (state === 'denied')
      return html`<p role="status">${t.denied}</p>
        ${steps(t.deniedSteps)}
        <div class="row">${this.button(t.recheck, this.read)}</div>`;
    if (state === 'on')
      return html`${this.step === 'done' || this.step === 'trial' ? html`<p role="status">${this.step === 'done' ? t.done : t.trialShown}</p>` : nothing}
        ${this.step === 'trial' ? html`<p class="quiet">${t.trialHelp}</p>` : nothing}
        <div class="row">${this.button(t.trial, this.showTrial)}${this.button(t.turnOff, this.turnOff)}</div>`;
    if (this.step === 'explain')
      return html`<section class="panel" aria-labelledby="explain">
        <h3 id="explain" tabindex="-1">${t.explain}</h3>
        <ul>
          <li>${t.what}</li>
          <li>${t.stop}</li>
        </ul>
        <p>${t.next}</p>
        <div class="row">${this.button(t.proceed, this.turnOn, true)}${this.button(t.cancel, this.cancel)}</div>
      </section>`;
    if (this.step === 'asking' || this.step === 'saving')
      return html`<p class="panel" role="status">${this.step === 'asking' ? t.asking : t.saving}</p>`;
    return html`${this.step === 'dismissed' ? html`<p role="status">${t.dismissed}</p>` : nothing}
      <div class="row">${this.button(t.start, () => this.start(), true)}</div>`;
  }
}
