import { svg, html, nothing, css, type CSSResultGroup, type PropertyDeclarations, type TemplateResult } from 'lit';
import { DataElement } from '../base.ts';
import type { BeMusicGaugeData } from '../models.ts';
import { structureStyles } from '../styles/structure.ts';
import { stats } from '../templates.ts';

export class BeMusicGaugePanelElement extends DataElement<BeMusicGaugeData> {
  static override properties: PropertyDeclarations = { ...DataElement.properties, compact: { type: Boolean } };
  static override styles: CSSResultGroup = [
    structureStyles,
    css`
      label {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 0.85em;
      }
      .compact {
        display: block;
        position: relative;
        text-align: left;
      }
      .compact .name {
        display: block;
        margin-right: 3em;
        overflow: hidden;
        white-space: nowrap;
      }
      .compact .value {
        position: absolute;
        right: 0;
        top: 0;
      }
      .compact meter {
        display: block;
        width: 100%;
        margin-top: 4px;
      }
      :host([data-preview]) .compact {
        font-variant-numeric: tabular-nums;
        font-size: 0.95em;
      }
      /* Keep the native meter accessible and let forced colors use the system renderer. */
      @media (forced-colors: none) {
        :host([data-preview]) .compact meter {
          position: absolute;
          opacity: 0;
          height: 6px;
        }
        :host([data-preview]) .compact::after {
          content: '';
          display: block;
          height: 6px;
          margin-top: 4px;
          border-radius: 2px;
          background: linear-gradient(to right, var(--fill) var(--value), #303846 var(--value));
          mask: repeating-linear-gradient(to right, black 0 calc(5% - 1px), transparent calc(5% - 1px) 5%);
        }
        :host([data-preview]) .threshold {
          position: absolute;
          z-index: 1;
          bottom: -1px;
          width: 2px;
          height: 8px;
          transform: translateX(-50%);
          background: #fff;
        }
      }
      :host([data-cabinet]) .compact {
        height: 100%;
      }
      :host([data-cabinet]) .name,
      :host([data-cabinet]) .value {
        position: absolute;
        top: var(--gauge-caption-y);
        transform: translateY(-50%);
      }
      :host([data-cabinet]) .compact meter {
        position: absolute;
        top: var(--gauge-bar-y);
        height: var(--gauge-bar-height);
        margin-top: 0;
      }
      meter {
        flex: 1;
        min-width: 0;
        height: 12px;
      }
    `,
  ];
  declare compact: boolean;
  protected override render(): TemplateResult | typeof nothing {
    const d = this.data;
    if (!d) return nothing;
    const value = Math.max(0, Math.min(100, d.value));
    const meter = html`<label part="meter"
      ><span>${d.label ?? 'Gauge'} · ${value.toFixed(1)}%</span
      ><meter min="0" max="100" .value=${value} aria-label=${d.label ?? 'Gauge'}></meter
    ></label>`;
    if (this.compact)
      return html`<label
        class="compact"
        part="meter"
        style=${this.hasAttribute('data-preview') ? `--value:${value}%;--fill:${d.cleared ? '#65d9ca' : '#82b6ff'}` : nothing}
        ><span class="name">${d.label ?? 'Gauge'}</span><span class="value">${value.toFixed(1)}%</span>
        ${this.hasAttribute('data-preview') && !d.survival && d.threshold !== undefined ? html`<span class="threshold" aria-hidden="true" style=${`left:${d.threshold}%`}></span>` : nothing}
        <meter min="0" max="100" .value=${value} aria-label=${d.label ?? 'Gauge'}></meter
      ></label>`;
    const count = Math.min(96, d.history.length);
    const points = Array.from({ length: count }, (_, i) => {
      const sample = d.history[Math.round((i / Math.max(1, count - 1)) * (d.history.length - 1))]!;
      return `${sample.progress * 220},${44 - Math.max(0, Math.min(100, sample.value)) * 0.44}`;
    }).join(' ');
    const threshold = 44 - Math.max(0, Math.min(100, d.threshold ?? 0)) * 0.44;
    return html`<section class="panel" part="panel">
      <h3>Gauge</h3>
      ${meter}${stats([
        ['Clear threshold', d.survival ? 'Survival' : d.threshold === undefined ? '—' : `${d.threshold}%`],
        ['Status', d.survival ? (value > 0 ? 'Surviving' : 'Failed') : d.cleared ? 'Clear' : 'Below threshold'],
      ])}
      <svg part="graph" viewBox="0 0 220 44" preserveAspectRatio="none" role="img" aria-label="Gauge history">
        ${!d.survival && d.threshold !== undefined ? svg`<line x1="0" x2="220" y1=${threshold} y2=${threshold} stroke="currentColor" stroke-dasharray="3 3"></line>` : nothing}
        <polyline
          fill="none"
          stroke="var(--primary,#edf2fa)"
          stroke-width="2"
          stroke-linejoin="round"
          points=${points}
        ></polyline>
      </svg>
    </section>`;
  }
}
