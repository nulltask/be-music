import { css, html, nothing, type CSSResultGroup, type TemplateResult } from 'lit';
import type { BeMusicDOMDecideFrame } from '@be-music/player-skin-sdk';
import { FrameElement } from '../base.ts';
import { screenStyles } from '../styles/screen.ts';

export class BeMusicDecideScreenElement extends FrameElement<BeMusicDOMDecideFrame> {
  static override styles: CSSResultGroup = [
    screenStyles,
    css`
      .center {
        max-width: 36rem;
        gap: 24px;
      }
      .actions .btn {
        min-height: 44px;
      }
      .title-image {
        display: block;
        max-inline-size: 100%;
        max-block-size: 30vh;
        object-fit: contain;
      }
    `,
  ];
  protected override render(): TemplateResult | typeof nothing {
    const f = this.frame;
    if (!f) return nothing;
    const percent = Math.round(Math.min(1, Math.max(0, f.progress ?? 0)) * 1000) / 10;
    return html`<section class="screen" part="screen">
      <div class="center">
        <div class="heading" part="header">
          <p class="eyebrow" part="eyebrow"><slot name="eyebrow">Up next</slot></p>
          <h1 part="title">
            ${f.titleImage ? html`<img class="title-image" src=${f.titleImage} alt=${f.chart.title} />` : f.chart.title}
          </h1>
          <p class="muted">${f.chart.artist ?? ''}</p>
        </div>
        <div
          class="progress"
          part="progress"
          role="progressbar"
          aria-label="Chart loading"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow=${percent}
        >
          <span style=${`width: ${percent}%`}></span>
        </div>
        <div class="actions" part="actions">
          <button class="btn" ?disabled=${!f.inputReady} @click=${() => this.emit('continue-request', undefined)}>
            Start</button
          ><button class="btn" data-variant="outline" @click=${() => this.emit('cancel-request', undefined)}>
            Back
          </button>
        </div>
        <slot></slot>
      </div>
    </section>`;
  }
}
