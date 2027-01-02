import { css, html, nothing, type CSSResultGroup, type PropertyDeclarations, type TemplateResult } from 'lit';
import type { BeMusicDOMGameplayFrame } from '@be-music/player-skin-sdk';
import { FrameElement } from '../base.ts';
import type { BeMusicPlaybackOptions, BeMusicPlaylist } from '../models.ts';
import { resolveGameplayPanels } from '../gameplay-data.ts';
import { PREVIEW_PORTRAIT_FONT_RATIO, resolvePreviewInfoBox } from '../preview-layout.ts';
import { structureStyles } from '../styles/structure.ts';

/**
 * The HUD of a preview: the chart's facts, score, combo, gauge and judgments beside or under the BGA
 * (`resolvePreviewInfoBox`), and video-player controls along the bottom of the screen (the host), not of the stage, so
 * a stage letterboxed into a screen turned the other way (a DP chart on a phone held upright) keeps its lanes clear of
 * them. Lay it over `be-music-playfield`; the volume, mute and full-screen state are the
 * host's, set as properties, and so is hiding the controls (`controlsHidden`) while the viewer is idle. A click on the
 * stage pauses and resumes the play unless the host turns it off (`stageTapPauses`), as it does while the viewer plays.
 * With `autoPlay` or `playbackOptions` set, the controls have a gear that opens their options menu
 * (`auto-play-change`, `playback-option-change`). With `playlist` set, a button left of the gear opens it: a row plays
 * another chart or course (`activate-request`, by index), and "Back to list" leaves the play (`quit-request`).
 * A play still loading its samples and BGA shows a centred spinner with the loaded share (`buffering` part).
 * A paused play shows a centred play button and, under it, Back (`quit-request`), which leaves the play.
 */
export class BeMusicPreviewHUDElement extends FrameElement<BeMusicDOMGameplayFrame> {
  static override properties: PropertyDeclarations = {
    ...FrameElement.properties,
    volume: { type: Number },
    muted: { type: Boolean },
    fullscreen: { type: Boolean },
    controlsHidden: { type: Boolean, attribute: 'controls-hidden', reflect: true },
    stageTapPauses: { type: Boolean, attribute: false },
    autoPlay: { attribute: false },
    playbackOptions: { attribute: false },
    playlist: { attribute: false },
  };
  static override styles: CSSResultGroup = [
    structureStyles,
    css`
      :host {
        display: block;
        position: absolute;
        inset: 0;
        container-type: size;
        container-name: preview-hud;
        pointer-events: none;
      }
      .stage {
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        width: min(100cqw, calc(100cqh * var(--stage-ratio, 1)));
        height: min(100cqh, calc(100cqw / var(--stage-ratio, 1)));
        container-type: size;
        font-size: clamp(9px, 2.6cqh, 15px);
        font-variant-numeric: tabular-nums;
      }
      /* A tall stage sets the facts in their own band, so their type follows the stage's width to fit it. */
      .stage[data-orientation='portrait'] {
        font-size: max(9px, calc(min(100cqw, 100cqh * var(--stage-ratio, 1)) * var(--portrait-font-ratio)));
      }
      .stage-hit {
        position: absolute;
        inset: 0;
        padding: 0;
        border: 0;
        border-radius: 0;
        background: transparent;
        pointer-events: auto;
        cursor: pointer;
      }
      /* The shared button hover fills the control; this hit target must stay clear of the lanes and BGA. */
      .stage-hit:hover,
      .stage-hit:active,
      .stage-hit:focus,
      .stage-hit:focus-visible {
        background: transparent;
        border-color: transparent;
      }
      .info {
        position: absolute;
        display: grid;
        /* Rows keep their height in a box too short for them: the facts clip at the bottom instead of overlapping. */
        grid-auto-rows: max-content;
        align-content: start;
        gap: 0.4em;
        overflow: hidden;
        pointer-events: none;
        container-type: inline-size;
        container-name: preview-info;
      }
      @container preview-info (max-width: 22rem) {
        .judgments {
          gap: 0 0.45em;
        }
      }
      h2 {
        font-size: 1.15em;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .line {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .judgments {
        display: flex;
        flex-wrap: wrap;
        gap: 0 0.9em;
        margin: 0;
      }
      .judgments div {
        display: flex;
        gap: 0.35em;
      }
      dd {
        margin: 0;
      }
      .info[data-placement] {
        gap: 0.35em;
        line-height: 1.25;
      }
      .info[data-placement] .score {
        white-space: normal;
        text-wrap: balance;
      }
      .info[data-placement] .score span {
        white-space: nowrap;
      }
      .info[data-placement='beside'] .score {
        display: flex;
        flex-wrap: wrap;
        gap: 0.15em 0.8em;
      }
      .info[data-placement='beside'] .separator {
        display: none;
      }
      .info[data-placement='beside'] .combo {
        flex-basis: 100%;
      }
      .info[data-placement='beside'] .judgments .fast {
        grid-column: 1;
      }
      .info[data-placement='beside'] .judgments {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.45em 1.5em;
        margin-top: 0.65em;
      }
      .info[data-placement='beside'] .judgments div {
        justify-content: space-between;
        padding-bottom: 0.25em;
        border-bottom: 1px solid #ffffff24;
      }
      .info[data-placement] dt {
        color: var(--muted-foreground, #abc);
      }
      .info[data-placement='below'] .judgments {
        justify-content: space-between;
        gap: 0.35em;
        font-size: 0.9em;
      }
      .info[data-placement='below']:has([part='course']) .artist {
        display: none;
      }
      .info[data-keyboard] {
        gap: 3px;
      }
      .info[data-keyboard] .score .separator:has(+ .combo) {
        display: none;
      }
      .info[data-keyboard] .score .combo {
        display: block;
      }
      @container preview-info (width < 120px) {
        .info[data-keyboard] .facts {
          line-height: 1.15;
        }
        .info[data-keyboard] .facts .separator {
          display: none;
        }
        .info[data-keyboard] .facts .bpm {
          display: block;
        }
      }
      @container preview-info (width < 390px) {
        .info[data-keyboard] .score {
          font-size: 0.9em;
        }
        .info[data-keyboard] .judgments {
          font-size: 0.8em;
          gap: 3px 10px;
          justify-content: flex-start;
        }
        .info[data-keyboard] .judgments .fast {
          flex-basis: 24%;
        }
      }
      @container preview-hud (height < 480px) {
        .info[data-placement='below'] [part='course'],
        .info[data-placement='below'] .artist,
        .info[data-placement='below'] .judgments {
          display: none;
        }
      }
      @container preview-hud (height < 320px) {
        .info[data-placement] [part='course'],
        .info[data-placement] .artist,
        .info[data-placement] .judgments,
        .info[data-placement='below'] .score,
        .info[data-placement='below'] be-music-gauge-panel {
          display: none;
        }
        .info[data-placement] {
          gap: 3px;
        }
      }
      .resume {
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        /* Sized by its icon, which follows the stage's height, not by the theme's fixed icon-button size. */
        width: auto;
        height: auto;
        padding: 0.6em;
        pointer-events: auto;
      }
      .resume svg {
        width: clamp(30px, 10cqh, 52px);
        height: clamp(30px, 10cqh, 52px);
        margin-left: 6%;
        background: none;
        fill: currentColor;
      }
      /* Appears after a moment, so a play that loads at once does not flash it. */
      .buffering {
        position: absolute;
        left: 50%;
        top: 50%;
        display: grid;
        justify-items: center;
        gap: 0.6em;
        padding: 1em 1.2em;
        border-radius: 0.75em;
        background: #05070bb3;
        transform: translate(-50%, -50%);
        animation: buffering-appear 0.2s ease-out 0.2s backwards;
      }
      .spinner {
        box-sizing: border-box;
        width: clamp(30px, 10cqh, 52px);
        height: clamp(30px, 10cqh, 52px);
        border: 3px solid color-mix(in srgb, currentColor 25%, transparent);
        border-top-color: currentColor;
        border-radius: 50%;
        animation: buffering-spin 0.9s linear infinite;
      }
      @keyframes buffering-appear {
        from {
          opacity: 0;
        }
      }
      @keyframes buffering-spin {
        to {
          transform: rotate(1turn);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .spinner {
          animation: none;
        }
      }
      /* Leaves a paused play: the way back to the list for a phone or tablet, which has no Escape key. */
      .back {
        position: absolute;
        left: 50%;
        top: calc(50% + clamp(30px, 10cqh, 52px) / 2 + 2.4em);
        transform: translateX(-50%);
        pointer-events: auto;
      }
      be-music-playback-controls {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        pointer-events: auto;
        transition: opacity 0.3s ease;
      }
      :host([controls-hidden]) be-music-playback-controls {
        opacity: 0;
        pointer-events: none;
      }
    `,
  ];
  declare volume: number;
  declare muted: boolean;
  declare fullscreen: boolean;
  /** Fades the video controls out; the host sets it when the viewer has been idle during a play. */
  declare controlsHidden: boolean;
  /** A click on the stage pauses and resumes the play. Off, the stage takes no clicks: only the controls pause. */
  declare stageTapPauses: boolean;
  /** AUTO plays the chart by itself; off, the viewer plays it. No checkbox while unset. */
  declare autoPlay: boolean | undefined;
  /** The options menu's sounds, invisible notes and hi-speed. Not in the menu while unset. */
  declare playbackOptions: BeMusicPlaybackOptions | undefined;
  /** The list the play was picked from. No playlist button while unset. */
  declare playlist: BeMusicPlaylist | undefined;

  constructor() {
    super();
    this.volume = 1;
    this.muted = false;
    this.fullscreen = false;
    this.controlsHidden = false;
    this.stageTapPauses = true;
  }

  protected override render(): TemplateResult | typeof nothing {
    const f = this.frame;
    if (!f) return nothing;
    const { stage } = f.layout;
    const info = resolvePreviewInfoBox(f.layout, f.runtime.playVariant);
    const { score, gauge, judgments, title, facts, seconds } = resolveGameplayPanels(f, {
      includeGenre: !info.placement,
    });
    const artist = info.placement ? [f.chart?.artist, f.chart?.genre].filter(Boolean).join(' · ') : f.chart?.artist;
    const box = `left:${(info.left / stage.width) * 100}%;top:${(info.top / stage.height) * 100}%;width:${((info.right - info.left) / stage.width) * 100}%;bottom:${((stage.height - info.bottom) / stage.height) * 100}%`;
    const bpm = f.bpm === undefined ? undefined : `BPM ${Math.round(f.bpm)}`;
    const rate = score.maximum > 0 ? `${((score.exScore / score.maximum) * 100).toFixed(2)}%` : '—';
    const playing = f.stage !== 'paused' && f.stage !== 'ending';
    return html`<section
        class="stage"
        part="stage"
        data-orientation=${stage.height > stage.width ? 'portrait' : 'landscape'}
        style=${`--stage-ratio:${stage.width / stage.height};--portrait-font-ratio:${PREVIEW_PORTRAIT_FONT_RATIO}`}
      >
        ${
          this.stageTapPauses
            ? html`<button
                class="stage-hit"
                part="stage-hit"
                aria-label=${playing ? 'Pause' : 'Play'}
                @click=${() => this.emit('pause-request', undefined)}
              ></button>`
            : nothing
        }
        <div
          class="info"
          data-placement=${info.placement ?? nothing}
          ?data-keyboard=${info.placement === 'below' && (f.runtime.playVariant === '24' || f.runtime.playVariant === '48')}
          part="info"
          style=${box}
          aria-label="Chart and play status"
        >
          ${
            f.course === undefined
              ? nothing
              : html`<p class="line muted" part="course">
                  ${f.course.title} ·
                  ${f.course.stageIndex === undefined ? `${f.course.stages.length} stages` : `Stage ${f.course.stageIndex + 1} / ${f.course.stages.length}`}
                </p>`
          }
          <h2 title=${title}>${title}</h2>
          <p class="line muted artist">${artist ?? ''}</p>
          <p class="line muted facts">
            ${facts}${bpm ? html`<span class="separator">${facts ? ' · ' : ''}</span><span class="bpm">${bpm}</span>` : nothing}
          </p>
          <p class="line score">
            <span>EX SCORE <b>${score.exScore}</b></span> <span class="separator">·</span>
            <span>${score.rank ?? '—'} · ${rate}</span> <span class="separator">·</span>
            <span class="combo">Combo <b>${score.combo}</b> / ${score.maxCombo}</span>
          </p>
          <be-music-gauge-panel
            compact
            ?data-preview=${!!info.placement}
            exportparts="meter:gauge-meter"
            .data=${gauge}
          ></be-music-gauge-panel>
          <dl class="judgments" part="judgments">
            ${(
              [
                ['PG', judgments.perfect],
                ['GR', judgments.great],
                ['GD', judgments.good],
                ['BD', judgments.bad],
                // Every POOR, the empty ones too, under every ruleset.
                ['PR', score.missCount - judgments.bad],
                ['FAST', judgments.fast],
                ['SLOW', judgments.slow],
              ] as const
            ).map(
              ([label, value]) =>
                html`<div class=${label === 'FAST' ? 'fast' : nothing}>
                  <dt>${label}</dt>
                  <dd>${value}</dd>
                </div>`,
            )}
          </dl>
        </div>
        ${f.stage === 'loading' ? renderBuffering(f.progress) : nothing}
        ${
          f.stage === 'paused'
            ? html`<button
                  class="btn resume"
                  data-size="icon-lg"
                  part="resume"
                  aria-label="Play"
                  data-tooltip="Play"
                  @click=${() => this.emit('pause-request', undefined)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
                </button>
                <button
                  class="btn back"
                  data-size="sm"
                  data-variant="outline"
                  part="back"
                  @click=${() => this.emit('quit-request', undefined)}
                >
                  Back
                </button>`
            : nothing
        }
      </section>
      <be-music-playback-controls
        exportparts="bar:controls,seek,play,mute,volume,time,playlist,playlist-menu,playlist-header,playlist-row,playlist-back,options,options-menu,auto-play,fullscreen"
        .data=${{
          currentSeconds: seconds,
          durationSeconds: f.state.totalSeconds,
          playing,
          seekable: f.seekable,
          volume: this.volume,
          muted: this.muted,
          fullscreen: this.fullscreen,
          ...(this.autoPlay === undefined ? {} : { autoPlay: this.autoPlay }),
          ...(this.playbackOptions === undefined ? {} : { options: this.playbackOptions }),
          ...(this.playlist === undefined ? {} : { playlist: this.playlist }),
        }}
      ></be-music-playback-controls>`;
  }
}

/** The loading sign over the stage; `progress` is the loaded share from 0 to 1. */
function renderBuffering(progress = 0): TemplateResult {
  const percent = Math.round(progress * 100);
  return html`<div
    class="buffering"
    part="buffering"
    role="progressbar"
    aria-label="Loading"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow=${percent}
  >
    <span class="spinner" aria-hidden="true"></span>
    <span>Loading ${percent}%</span>
  </div>`;
}
