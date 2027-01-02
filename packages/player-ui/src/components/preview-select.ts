import { css, html, nothing, type CSSResultGroup, type PropertyDeclarations, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { LibraryChart, LibraryCourse } from '@be-music/player-skin-sdk';
import { BeMusicElement } from '../base.ts';
import type { BeMusicPreviewSection } from '../models.ts';
import { resolvePreviewGroups, type PreviewGroup } from '../preview-rows.ts';
import { structureStyles } from '../styles/structure.ts';
import { renderAutoPlayCheck } from './auto-play-check.ts';
import { renderPreviewStats } from './preview-stats.ts';

/**
 * The charts or courses of a previewed track; picking one requests it (`activate-request`, by index). A row shows the
 * title, the artist, the keys, the BPM, the notes and the length, with the difficulty, the level and the genre beside
 * them. Charts in one of the `sections` stand under its heading, which stays in view while they scroll and has their
 * picture; their rows leave out the names the heading says. With `autoPlay` set, the header has an AUTO checkbox, whose change requests `auto-play-change`.
 */
export class BeMusicPreviewSelectElement extends BeMusicElement {
  static override properties: PropertyDeclarations = {
    charts: { attribute: false },
    courses: { attribute: false },
    /** The headings over the charts. */
    sections: { attribute: false },
    heading: {},
    /** Object URLs of each chart's `#STAGEFILE`, or its `#BANNER` when it has no stage file. Keyed by chart id. */
    images: { attribute: false },
    /** AUTO plays the pick by itself; off, the viewer plays it. No checkbox while unset. */
    autoPlay: { attribute: false },
  };
  static override styles: CSSResultGroup = [
    structureStyles,
    css`
      :host {
        height: 100%;
      }
      /* Padded inside the shadow root: a page reset such as "* { padding: 0 }" outranks :host rules. */
      .layout {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        gap: 10px;
        height: 100%;
        padding: 16px;
      }
      header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-width: 0;
        /* Ends where the rows do, short of the list's scrollbar gutter. */
        padding-right: 12px;
      }
      h2 {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .auto-play {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 0.9em;
        white-space: nowrap;
        cursor: pointer;
      }
      ul {
        display: grid;
        align-content: start;
        gap: 6px;
        margin: 0;
        /* Room for an overlay scrollbar, which takes no gutter of its own, so it does not cover the level. */
        padding: 0 12px 0 0;
        overflow: auto;
        list-style: none;
        overscroll-behavior: contain;
      }
      /* A section holds its own list, so its heading stays in view only as long as its rows do. */
      li {
        min-width: 0;
      }
      ul ul {
        gap: 0;
        padding: 0;
        overflow: visible;
      }
      /* A row reached by the keyboard scrolls clear of the heading. */
      .sectioned {
        gap: 14px;
        scroll-padding-top: 66px;
      }
      .section-header {
        position: sticky;
        z-index: 1;
        top: 0;
        display: grid;
        grid-template-columns: 64px minmax(0, 1fr);
        align-items: center;
        gap: 12px;
        /* A row's padding and border, so the two line up. */
        padding: 7px;
      }
      .section-header .thumb {
        max-height: 48px;
      }
      h3 {
        overflow: hidden;
        font-size: 1em;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      button {
        display: grid;
        grid-template-columns: 96px minmax(0, 1fr);
        align-items: center;
        gap: 12px;
        width: 100%;
        height: auto;
        padding: 6px;
        text-align: left;
        white-space: normal;
      }
      /* The heading has the picture of its rows. */
      ul ul button {
        grid-template-columns: minmax(0, 1fr);
        padding-block: 8px;
      }
      /* A picture keeps its own shape (a 4:3 #STAGEFILE, a wide #BANNER); the blank stands in for a stage file. */
      .thumb {
        display: block;
        width: 100%;
        max-height: 96px;
        object-fit: contain;
      }
      span.thumb {
        aspect-ratio: 4 / 3;
      }
      .title,
      .artist {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* The level sits on the title's baseline, and the genre on the artist's. */
      .text {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: baseline;
        column-gap: 12px;
      }
      .artist,
      .stats,
      .genre {
        font-size: 0.85em;
        line-height: 1.5;
      }
      .stats {
        display: block;
        font-variant-numeric: tabular-nums;
      }
      .stats span,
      .level {
        white-space: nowrap;
      }
      /* A long genre wraps instead of squeezing the title out. */
      .facts {
        display: grid;
        max-width: 14em;
        text-align: right;
      }
      @container be-music (max-width: 32rem) {
        button {
          grid-template-columns: 64px minmax(0, 1fr);
        }
        ul ul button {
          grid-template-columns: minmax(0, 1fr);
        }
        .text {
          grid-template-columns: minmax(0, 1fr);
        }
        .facts {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          column-gap: 8px;
          max-width: none;
          text-align: left;
        }
      }
    `,
  ];
  /** When set, list fixed courses instead of charts. Missing stages disable the row. */
  declare courses: readonly LibraryCourse[] | undefined;
  declare charts: readonly LibraryChart[] | undefined;
  declare sections: readonly BeMusicPreviewSection[] | undefined;
  declare heading: string | undefined;
  declare images: ReadonlyMap<string, string> | undefined;
  declare autoPlay: boolean | undefined;

  protected override render(): TemplateResult {
    const courses = this.courses;
    const groups = resolvePreviewGroups({ charts: this.charts, courses, sections: this.sections });
    const sectioned = groups.some(({ section }) => section !== undefined);
    return html`<div class="layout">
      <header part="header">
        <h2 part="heading">${this.heading ?? (courses !== undefined ? 'Choose a course' : 'Choose a chart')}</h2>
        ${renderAutoPlayCheck(this.autoPlay, (autoPlay) => this.emit('auto-play-change', { autoPlay }))}
      </header>
      <ul
        class=${sectioned ? 'sectioned' : nothing}
        part="list"
        aria-label=${courses !== undefined ? 'Courses' : 'Charts'}
      >
        ${groups.map(({ section, rows }) =>
          section === undefined ? this.renderRows(rows, true) : this.renderSection(section, rows),
        )}
      </ul>
    </div>`;
  }

  private renderSection(section: BeMusicPreviewSection, rows: PreviewGroup['rows']): TemplateResult {
    const artwork = section.chartIds.map((id) => this.images?.get(id)).find((image) => image !== undefined);
    return html`<li part="section">
      <div class="section-header" part="section-header">
        ${renderArtwork(artwork)}
        <div>
          <h3 title=${section.title}>${section.title}</h3>
          <span class="artist">${section.artist}</span>
        </div>
      </div>
      <ul aria-label=${section.title}>
        ${this.renderRows(rows, false)}
      </ul>
    </li>`;
  }

  /** `pictured` rows have a picture of their own. */
  private renderRows(rows: PreviewGroup['rows'], pictured: boolean): unknown {
    return repeat(
      rows,
      ({ row }) => row.id,
      ({ row, index }) => {
        const level = [row.difficulty, row.level].filter(Boolean).join(' · ');
        return html`<li>
          <button
            class="btn"
            data-variant="outline"
            data-size="lg"
            part="row"
            ?disabled=${row.disabled}
            @click=${() => this.emit('activate-request', { index })}
          >
            ${pictured ? renderArtwork(this.images?.get(row.id)) : nothing}
            <span class="text">
              <span>
                ${row.title === '' ? nothing : html`<span class="title">${row.title}</span>`}
                ${row.artist === '' ? nothing : html`<span class="artist">${row.artist}</span>`}
                ${renderPreviewStats(row.stats)}
              </span>
              <span class="facts">
                ${level === '' ? nothing : html`<span class="level">${level}</span>`}
                ${row.genre === '' ? nothing : html`<span class="genre">${row.genre}</span>`}
              </span>
            </span>
          </button>
        </li>`;
      },
    );
  }
}

/** A picture, or the blank that stands in for it. */
function renderArtwork(image: string | undefined): TemplateResult {
  return image
    ? html`<img class="thumb" part="artwork" alt="" src=${image} />`
    : html`<span class="thumb" part="artwork"></span>`;
}
