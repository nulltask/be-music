import { html, css, nothing, type CSSResultGroup, type PropertyDeclarations, type TemplateResult } from 'lit';
import {
  browseEntryCount,
  browseEntryTitle,
  describeChartScoreboard,
  type BeMusicDOMSelectFrame,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { BeMusicElement } from '../base.ts';
import { structureStyles } from '../styles/structure.ts';

export class BeMusicChartDetailsElement extends BeMusicElement {
  static override properties: PropertyDeclarations = {
    entry: { attribute: false },
    launching: { type: Boolean },
    readmeAvailable: { attribute: false },
    bestRecord: { attribute: false },
    scoreboard: { attribute: false },
  };
  static override styles: CSSResultGroup = [
    structureStyles,
    css`
      .panel {
        gap: var(--be-music-section-gap, 16px);
        padding: var(--be-music-panel-padding, 16px);
      }
      .heading {
        display: grid;
        gap: 4px;
      }
      h2 {
        font-size: 1.25rem;
        line-height: 1.25;
        overflow-wrap: anywhere;
      }
      /* Keeps its two lines while the Scoreboard has not answered, so nothing under it moves when it does. */
      .scoreboard {
        display: grid;
        grid-auto-rows: 1lh;
        min-height: 2lh;
        font-variant-numeric: tabular-nums;
      }
      .scoreboard > p {
        display: flex;
        gap: 0.5em;
        min-width: 0;
        margin: 0;
        white-space: nowrap;
      }
      .rival-name {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .kind {
        text-transform: capitalize;
      }
      @container be-music-screen (max-width: 40rem) {
        .panel {
          gap: 8px;
        }
        .heading {
          gap: 2px;
        }
        .kind,
        .panel > p:last-of-type {
          display: none;
        }
        h2 {
          font-size: 18px;
        }
        .actions .btn {
          min-height: 40px;
        }
      }
    `,
  ];
  declare entry: LibraryEntry | undefined;
  declare launching: boolean;
  /**
   * Whether the chart has a README to show (`<be-music-readme-dialog>` shows it); `undefined` leaves the Readme button
   * enabled on every chart.
   */
  declare readmeAvailable: boolean | undefined;
  /** The player's best on a chart, for the difference from the opponent's score. */
  declare bestRecord: BeMusicDOMSelectFrame['chartBestRecord'];
  /** What the Scoreboard knows of a chart; without it the panel has no place for it. */
  declare scoreboard: BeMusicDOMSelectFrame['chartScoreboard'];
  private renderScoreboard(): TemplateResult | typeof nothing {
    if (this.scoreboard === undefined || this.entry?.kind !== 'chart') return nothing;
    const { chart } = this.entry;
    const summary = describeChartScoreboard(this.scoreboard(chart), this.bestRecord?.(chart));
    return html`<div class="scoreboard muted" part="scoreboard">
      ${
        summary === undefined
          ? nothing
          : html`<p>${[summary.standing, summary.clearRate].filter((part) => part !== undefined).join(' · ')}</p>`
      }
      ${
        summary?.rivalName === undefined
          ? nothing
          : html`<p><span class="rival-name">${summary.rivalName}</span><span>${summary.rivalScore}</span></p>`
      }
    </div>`;
  }
  protected override render(): TemplateResult {
    const entry = this.entry;
    const playable = !!entry && entry.kind !== 'folder';
    return html`<aside class="panel" part="panel">
      <div class="heading">
        <p class="muted kind">${entry?.kind ?? 'Collection'}</p>
        <h2 part="title">${entry ? browseEntryTitle(entry) : 'No chart selected'}</h2>
        <p class="muted">${entry?.kind === 'chart' ? (entry.chart.artist ?? '') : ''}</p>
      </div>
      <p class="muted">
        ${entry?.kind === 'chart' ? `Level ${entry.chart.playLevel ?? '—'} · ${entry.chart.bpm ?? '—'} BPM` : entry ? (browseEntryCount(entry) ?? '') : ''}
      </p>
      ${this.renderScoreboard()}
      <div class="actions" part="actions">
        <button
          class="btn"
          data-variant=${playable ? nothing : 'outline'}
          ?disabled=${this.launching || !playable}
          @click=${() => this.emit('play-request', { autoPlay: false })}
        >
          Play</button
        ><button
          class="btn"
          data-variant="outline"
          ?disabled=${this.launching || !playable}
          @click=${() => this.emit('play-request', { autoPlay: true })}
        >
          Auto play</button
        ><button
          class="btn"
          data-variant="outline"
          ?disabled=${this.launching || entry?.kind !== 'chart' || this.readmeAvailable === false}
          @click=${() => this.emit('readme-request', undefined)}
        >
          Readme</button
        ><slot name="actions"></slot>
      </div>
      <p class="muted">Arrow keys to browse · Enter to open · Escape to go back.</p>
      <slot></slot>
    </aside>`;
  }
}
