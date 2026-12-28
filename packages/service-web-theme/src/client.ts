import { LitElement, css, html, type PropertyDeclarations, type TemplateResult } from 'lit';
import { localTimePresentation, type LocalTimePrecision } from './local-time-model.ts';

/** A client message with server-rendered fallback text, isolated from htmx's light-DOM morphs. */
export class BeMusicStatusElement extends LitElement {
  static override properties: PropertyDeclarations = { message: { attribute: false } };
  static override styles = css`
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
  `;
  declare message: string | undefined;

  protected override render(): TemplateResult {
    return this.message === undefined ? html`<slot></slot>` : html`<span part="message">${this.message}</span>`;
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
export { avatarTemplate, accountIdentityTemplate } from './account-identity-template.ts';
export type { ServiceAccountIdentity } from './account-model.ts';
export { skeletonGroupTemplate, skeletonTemplate } from './skeleton-template.ts';
export type { SkeletonInput, SkeletonLength, SkeletonShape } from './skeleton-model.ts';
export { progressTemplate } from './progress-template.ts';
export type { ProgressInput } from './progress-model.ts';
export { percentDecoded } from './percent-decode.ts';
export {
  popoverTemplate,
  languageMenuTemplate,
  languageLinksTemplate,
  type PopoverInput,
  type LanguageChoice,
} from './popover-template.ts';
