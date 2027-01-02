import { LitElement, css, html, nothing, svg, type PropertyDeclarations, type TemplateResult } from 'lit';
import { localTimePresentation, type LocalTimePrecision } from './local-time-model.ts';

/** A client message with server-rendered fallback text, isolated from htmx's light-DOM morphs. */
export class BeMusicStatusElement extends LitElement {
  static override properties: PropertyDeclarations = {
    message: { attribute: false },
    state: { attribute: false },
    detail: { attribute: false },
  };
  static override styles = css`
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
    .line {
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
    }
    .error {
      color: var(--destructive);
    }
    svg {
      flex-shrink: 0;
      width: 1rem;
      height: 1rem;
      margin-top: 0.125rem;
    }
    details {
      margin-top: 0.5rem;
      color: var(--muted-foreground);
    }
    summary {
      cursor: pointer;
    }
    .detail {
      font-family: ui-monospace, monospace;
      font-size: 0.75rem;
      word-break: break-all;
    }
  `;
  declare message: string | undefined;
  /** Adds the icon of a finished action to the message. */
  declare state: 'success' | 'error' | undefined;
  /** Technical information, folded under the message. */
  declare detail: { label: string; text: string } | undefined;

  protected override render(): TemplateResult {
    if (this.message === undefined) return html`<slot></slot>`;
    const message = html`<span part="message">${this.message}</span>`;
    if (this.state === undefined && this.detail === undefined) return message;
    const icon =
      this.state === 'success' ? svg`<path d="m5 12 4 4L19 6"/>` : svg`<path d="M12 3 2 21h20L12 3ZM12 10v4m0 3v.1"/>`;
    return html`<div class=${this.state === 'error' ? 'line error' : 'line'}>
        ${
          this.state === undefined
            ? nothing
            : html`<svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                fill="none"
              >
                ${icon}
              </svg>`
        }${message}
      </div>
      ${
        this.detail === undefined
          ? nothing
          : html`<details>
              <summary>${this.detail.label}</summary>
              <div class="detail">${this.detail.text}</div>
            </details>`
      }`;
  }
}

/** A time in the viewer's zone over the server's UTC fallback (`localTimeTemplate`), isolated from htmx's morphs. */
export class BeMusicLocalTimeElement extends LitElement {
  static override properties: PropertyDeclarations = {
    dateTime: { attribute: 'datetime' },
    utc: {},
    precision: {},
    locale: {},
  };
  declare dateTime: string;
  declare utc: string;
  declare precision: LocalTimePrecision;
  declare locale: string | undefined;

  constructor() {
    super();
    this.dateTime = '';
    this.utc = '';
    this.precision = 'minute';
  }

  protected override render(): TemplateResult {
    // Server rendering has no document: the server's UTC text stays.
    if (!this.isConnected) return html`<slot></slot>`;
    const language = this.closest<HTMLElement>('[lang]')?.lang ?? this.ownerDocument.documentElement.lang;
    const presentation = localTimePresentation({
      dateTime: this.dateTime,
      utc: this.utc,
      precision: this.precision,
      locale: this.locale ?? language,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      now: Date.now(),
    });
    return presentation === undefined
      ? html`<slot></slot>`
      : html`<time datetime=${this.dateTime} title=${presentation.title}>${presentation.text}</time>`;
  }
}

const SERVICE_ELEMENTS: ReadonlyArray<readonly [string, CustomElementConstructor]> = [
  ['be-music-status', BeMusicStatusElement],
  ['be-music-local-time', BeMusicLocalTimeElement],
];

/** Register on the client explicitly; importing the module has no registration side effect. */
export function defineServiceUI(registry: CustomElementRegistry = customElements): void {
  for (const [name, element] of SERVICE_ELEMENTS) {
    const existing = registry.get(name);
    if (existing === undefined) registry.define(name, element);
    else if (existing !== element) throw new Error(`Conflicting ${name} element`);
  }
}

export { serviceHeaderTemplate, serviceSkipLinkTemplate } from './header-template.ts';
export type { ServiceHeaderInput } from './header-model.ts';

export { buildInfoTemplate, publicBetaNoticeTemplate, serviceFooterTemplate } from './footer-template.ts';
export { localTimeTemplate, type LocalTimeInput } from './local-time-template.ts';
export type { LocalTimePrecision } from './local-time-model.ts';

export { authButtonTemplate, authPanelTemplate, type AuthButtonInput } from './auth-template.ts';
export { dialogCloseTemplate } from './dialog-template.ts';
export { avatarTemplate, accountIdentityTemplate } from './account-identity-template.ts';
export type { ServiceAccountIdentity } from './account-model.ts';
export { skeletonGroupTemplate, skeletonTemplate } from './skeleton-template.ts';
export type { SkeletonInput, SkeletonLength, SkeletonShape } from './skeleton-model.ts';
export { progressTemplate } from './progress-template.ts';
export type { ProgressInput } from './progress-model.ts';
export { showActivity, startAction, watchPageLoads } from './activity.ts';
export { percentDecoded } from './percent-decode.ts';
export {
  holdControls,
  watchInPlaceUpdates,
  type InPlaceFailure,
  type InPlaceRequest,
  type InPlaceUpdate,
} from './in-place-updates.ts';
export {
  popoverTemplate,
  languageMenuTemplate,
  languageLinksTemplate,
  type PopoverInput,
  type LanguageChoice,
} from './popover-template.ts';
