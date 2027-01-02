import { LitElement, css, html, nothing, type PropertyDeclarations, type TemplateResult } from 'lit';
import { NOTIFICATIONS_PATH, RECENT_PATH } from '../src/paths.ts';
import type { RecentNotification, RecentNotifications } from '../src/requests.ts';
import { offersPush, putOffPush } from './invitation.ts';
import { markReadThrough } from './read.ts';

const TEXT = {
  en: {
    loading: 'Loading…',
    empty: 'No notifications yet.',
    unread: 'Unread',
    failed: 'The notifications could not be loaded.',
    more: 'Loading older notifications…',
    moreFailed: 'The older notifications could not be loaded.',
    retry: 'Try again',
    name: 'Notifications',
    invitation: 'Get these even while the page is closed.',
    see: 'How to receive them',
    later: 'Not now',
  },
  ja: {
    loading: '読み込んでいます…',
    empty: '通知はまだありません。',
    unread: '未読',
    failed: '通知を読み込めませんでした。',
    more: '以前の通知を読み込んでいます…',
    moreFailed: '以前の通知を読み込めませんでした。',
    retry: 'もう一度読み込む',
    name: '通知',
    invitation: 'ページを閉じていても、通知を受け取れます。',
    see: '受け取り方を見る',
    later: '今はしない',
  },
} as const;

/** How near the end of the list, in pixels, it reads on. */
const READ_AHEAD_PX = 200;

/**
 * The notifications in the popover of the header's bell (`notificationBellTemplate`). It asks for the latest each time
 * the popover opens, marks them as read and takes the count off the bell, and reads older ones as it is scrolled. Its
 * shadow root keeps an in-place update of the page from emptying the list while someone reads it.
 */
export class BeMusicNotificationListElement extends LitElement {
  static override properties: PropertyDeclarations = {
    locale: {},
    notifications: { state: true },
    failed: { state: true },
    invites: { state: true },
    next: { state: true },
    moreFailed: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
      max-height: min(24rem, 60dvh);
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .invitation {
      display: grid;
      gap: 0.25rem;
      padding: 0.625rem 0.5rem;
      border-bottom: 1px solid var(--border);
      background: var(--muted);
    }
    .invitation div {
      display: flex;
      flex-wrap: wrap;
      gap: 0.25rem 1rem;
    }
    .invitation :is(a, button),
    .more button {
      padding: 0.25rem 0;
      border: 0;
      background: none;
      color: var(--muted-foreground);
      font: inherit;
      text-decoration: underline;
      text-underline-offset: 0.2em;
      cursor: pointer;
    }
    .invitation a {
      color: inherit;
      font-weight: 500;
    }
    li + li {
      border-top: 1px solid var(--border);
    }
    li a {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
      padding: 0.625rem 0.5rem;
      color: inherit;
      text-decoration: none;
    }
    li a:hover {
      background: var(--muted);
    }
    :is(a, button):focus-visible {
      outline: 2px solid var(--ring);
      outline-offset: -2px;
    }
    .mark {
      flex-shrink: 0;
      width: 0.5rem;
      height: 0.5rem;
      margin-top: 0.375rem;
    }
    .unread .mark {
      background: var(--primary);
    }
    .unread .title {
      font-weight: 500;
    }
    .text {
      display: grid;
      flex: 1;
      gap: 0.125rem;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .body,
    .time,
    p {
      color: var(--muted-foreground);
    }
    .time {
      font-size: 0.75rem;
      line-height: 1rem;
    }
    p {
      margin: 0;
      padding: 1rem 0.5rem;
    }
    .more {
      border-top: 1px solid var(--border);
    }
    .name {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `;
  declare locale: string;
  declare notifications: RecentNotification[] | undefined;
  declare failed: boolean;
  /** Whether to say that this browser can get pushes. */
  declare invites: boolean;
  /** Where the older notifications start, while there are any. */
  declare next: string | undefined;
  /** Older notifications could not be read, which waits for a click to try again. */
  declare moreFailed: boolean;
  private readingOn = false;
  private popoverElement: HTMLElement | null = null;
  private loading: AbortController | undefined;

  constructor() {
    super();
    this.locale = 'en';
    this.failed = false;
    this.invites = false;
    this.moreFailed = false;
  }

  private get text() {
    return this.locale === 'ja' ? TEXT.ja : TEXT.en;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.popoverElement = this.closest<HTMLElement>('[popover]');
    this.popoverElement?.addEventListener('toggle', this.toggled);
    this.addEventListener('scroll', this.readOn, { passive: true });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.popoverElement?.removeEventListener('toggle', this.toggled);
    this.removeEventListener('scroll', this.readOn);
    this.loading?.abort();
  }

  private readonly toggled = (event: Event) => {
    this.loading?.abort();
    if ((event as ToggleEvent).newState === 'open') void this.load();
  };

  private async load(): Promise<void> {
    const loading = new AbortController();
    this.loading = loading;
    this.failed = false;
    // The list of the last time has no older ones to add until the latest are here.
    this.next = undefined;
    this.moreFailed = false;
    this.readingOn = false;
    try {
      const { notifications, next, pushes } = await fetchNotifications(RECENT_PATH, loading.signal);
      if (loading.signal.aborted) return;
      this.scrollTop = 0;
      this.notifications = notifications;
      this.next = next;
      this.invites = pushes && offersPush();
      const latest = notifications[0];
      if ((latest === undefined || latest.read || (await markReadThrough(latest.createdAt))) && this.isConnected)
        this.clearCount();
    } catch {
      if (!loading.signal.aborted) this.failed = true;
    }
  }

  /** Adds the next older notifications once the end of the list is near. */
  private readonly readOn = () => {
    // A closed popover has no height.
    const near = this.clientHeight > 0 && this.scrollHeight - this.scrollTop - this.clientHeight < READ_AHEAD_PX;
    if (near && this.next !== undefined && !this.readingOn && !this.moreFailed) void this.loadOlder(this.next);
  };

  private async loadOlder(cursor: string): Promise<void> {
    const signal = this.loading?.signal;
    if (signal === undefined || signal.aborted) return;
    this.readingOn = true;
    this.moreFailed = false;
    try {
      const older = await fetchNotifications(`${RECENT_PATH}?cursor=${encodeURIComponent(cursor)}`, signal);
      if (signal.aborted) return;
      this.notifications = [...(this.notifications ?? []), ...older.notifications];
      this.next = older.next;
    } catch {
      if (!signal.aborted) this.moreFailed = true;
    } finally {
      // Opened again meanwhile, the list reads on for itself.
      if (!signal.aborted) this.readingOn = false;
    }
  }

  protected override updated(): void {
    // What came may still end within sight.
    this.readOn();
  }

  /** The server counts again on the next page; until then the bell says what the list just did. */
  private clearCount(): void {
    const button = this.popoverElement?.previousElementSibling;
    button?.setAttribute('aria-label', this.text.name);
    const count = button?.querySelector<HTMLElement>('[data-unread-count]');
    if (count) count.hidden = true;
  }

  protected override render(): TemplateResult {
    return html`${this.invites ? this.invitation() : nothing}${this.list()}`;
  }

  private invitation(): TemplateResult {
    const t = this.text;
    return html`<div class="invitation">
      <span>${t.invitation}</span>
      <div>
        <a href=${NOTIFICATIONS_PATH} @click=${() => this.popoverElement?.hidePopover()}>${t.see}</a
        ><button
          type="button"
          @click=${() => {
            putOffPush();
            this.invites = false;
          }}
        >
          ${t.later}
        </button>
      </div>
    </div>`;
  }

  /** The end of a list that goes on. */
  private more(cursor: string): TemplateResult {
    const t = this.text;
    if (!this.moreFailed) return html`<p class="more" role="status">${t.more}</p>`;
    return html`<p class="more" role="alert">
      ${t.moreFailed} <button type="button" @click=${() => this.loadOlder(cursor)}>${t.retry}</button>
    </p>`;
  }

  private list(): TemplateResult {
    const t = this.text;
    if (this.failed) return html`<p role="alert">${t.failed}</p>`;
    if (this.notifications === undefined) return html`<p role="status">${t.loading}</p>`;
    if (this.notifications.length === 0) return html`<p>${t.empty}</p>`;
    return html`<ul @click=${() => this.popoverElement?.hidePopover()}>
        ${this.notifications.map(
          ({ title, body, href, createdAt, read }) =>
            html`<li class=${read ? '' : 'unread'}>
              <a href=${href}
                ><span class="mark"></span
                ><span class="text"
                  ><span class="title">${read ? nothing : html`<span class="name">${t.unread}</span>`}${title}</span
                  >${body === undefined ? nothing : html`<span class="body">${body}</span>`}<span class="time"
                    ><be-music-local-time
                      datetime=${new Date(createdAt).toISOString()}
                      utc=${utcText(createdAt)}
                      precision="minute"
                      locale=${this.locale}
                      >${utcText(createdAt)}</be-music-local-time
                    ></span
                  ></span
                ></a
              >
            </li>`,
        )}
      </ul>
      ${this.next === undefined ? nothing : this.more(this.next)}`;
  }
}

async function fetchNotifications(path: string, signal: AbortSignal): Promise<RecentNotifications> {
  const response = await fetch(path, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as RecentNotifications;
}

const utcText = (time: number) => `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
