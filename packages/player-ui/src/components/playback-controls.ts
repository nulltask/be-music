import { css, html, nothing, svg, type CSSResultGroup, type TemplateResult } from 'lit';
import { DataElement } from '../base.ts';
import type { BeMusicPlaybackOptionChange } from '../events.ts';
import type { BeMusicPlaybackData } from '../models.ts';
import {
  formatPlaybackTime,
  PLAYBACK_HI_SPEED_MAX,
  PLAYBACK_HI_SPEED_MIN,
  resolveHiSpeedPercent,
  resolvePlaybackSeconds,
} from '../playback.ts';
import { structureStyles } from '../styles/structure.ts';
import { renderAutoPlayCheck } from './auto-play-check.ts';

const ICONS = {
  play: svg`<path d="M8 5v14l11-7z" />`,
  pause: svg`<path d="M7 5h4v14H7zM13 5h4v14h-4z" />`,
  volume: svg`<path d="M4 9v6h4l5 4V5L8 9zM15.5 8.5a5 5 0 0 1 0 7l-1.4-1.4a3 3 0 0 0 0-4.2z" />`,
  muted: svg`<path d="M4 9v6h4l5 4V5L8 9zM16 9.4l1.4-1.4 2 2 2-2 1.4 1.4-2 2 2 2-1.4 1.4-2-2-2 2-1.4-1.4 2-2z" />`,
  enter: svg`<path d="M5 5h5v2H7v3H5zM14 5h5v5h-2V7h-3zM5 14h2v3h3v2H5zM17 14h2v5h-5v-2h3z" />`,
  options: svg`<path fill-rule="evenodd" d="M10.1 5.0L10.4 2.1L13.6 2.1L13.9 5.0L15.6 5.8L17.9 3.9L20.1 6.1L18.2 8.4L19.0 10.1L21.9 10.4L21.9 13.6L19.0 13.9L18.2 15.6L20.1 17.9L17.9 20.1L15.6 18.2L13.9 19.0L13.6 21.9L10.4 21.9L10.1 19.0L8.4 18.2L6.1 20.1L3.9 17.9L5.8 15.6L5.0 13.9L2.1 13.6L2.1 10.4L5.0 10.1L5.8 8.4L3.9 6.1L6.1 3.9L8.4 5.8zM12 8.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4z" />`,
  exit: svg`<path d="M8 5h2v5H5V8h3zM14 5h2v3h3v2h-5zM5 14h5v5H8v-3H5zM14 14h5v2h-3v3h-2z" />`,
};

function icon(name: keyof typeof ICONS): TemplateResult {
  return html`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
}

/**
 * Video-player controls for a preview: play / pause, a seek bar, the time, mute and volume, and full screen. Dragging
 * the bar requests `seek-request` as the thumb moves, and again when it is let go. While it is held, the thumb stays
 * where it was dragged instead of being pulled back by the play clock. With `autoPlay` or `options` set, a gear before
 * the full-screen button opens a menu: the AUTO checkbox (`auto-play-change`), and the key sounds, the BGM, the
 * invisible notes and the hi-speed (`playback-option-change`). Escape, the gear or a press outside closes it.
 */
export class BeMusicPlaybackControlsElement extends DataElement<BeMusicPlaybackData> {
  static override styles: CSSResultGroup = [
    structureStyles,
    css`
      :host {
        display: block;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .bar {
        position: relative;
        display: grid;
        gap: 0;
        padding: 0 0 6px;
        background: linear-gradient(transparent, #05070be6 32%);
      }
      .row {
        display: flex;
        align-items: center;
        gap: 2px;
        padding: 0 6px;
      }
      .sound {
        display: flex;
        align-items: center;
        min-width: 0;
      }
      button {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        padding: 0;
      }
      svg {
        width: 22px;
        height: 22px;
        fill: currentColor;
      }
      input[type='range'] {
        padding: 0;
        border: 0;
        background: transparent;
        accent-color: transparent;
      }
      .seek {
        width: 100%;
        height: 16px;
        margin: 0;
        appearance: none;
        cursor: pointer;
        --seek: 0%;
      }
      .seek::-webkit-slider-runnable-track {
        height: 3px;
        border-radius: 999px;
        background: linear-gradient(to right, var(--primary, #abcaff) var(--seek), #ffffff3d var(--seek));
      }
      .bar:hover .seek::-webkit-slider-runnable-track,
      .seek:focus-visible::-webkit-slider-runnable-track {
        height: 5px;
      }
      .seek::-webkit-slider-thumb {
        appearance: none;
        width: 13px;
        height: 13px;
        margin-top: -5px;
        border: 0;
        border-radius: 50%;
        background: var(--primary, #abcaff);
        opacity: 0;
      }
      .bar:hover .seek::-webkit-slider-thumb,
      .seek:active::-webkit-slider-thumb,
      .seek:focus-visible::-webkit-slider-thumb {
        opacity: 1;
      }
      .bar:hover .seek::-webkit-slider-thumb {
        margin-top: -4px;
      }
      .seek::-moz-range-track {
        height: 3px;
        border: 0;
        border-radius: 999px;
        background: #ffffff3d;
      }
      .seek::-moz-range-progress {
        height: 3px;
        border-radius: 999px;
        background: var(--primary, #abcaff);
      }
      .seek::-moz-range-thumb {
        width: 13px;
        height: 13px;
        border: 0;
        border-radius: 50%;
        background: var(--primary, #abcaff);
        opacity: 0;
      }
      .bar:hover .seek::-moz-range-thumb,
      .seek:active::-moz-range-thumb,
      .seek:focus-visible::-moz-range-thumb {
        opacity: 1;
      }
      .volume {
        width: 0;
        height: 14px;
        margin: 0;
        opacity: 0;
        pointer-events: none;
        appearance: none;
        cursor: pointer;
        transition:
          width 0.15s ease,
          opacity 0.15s ease;
      }
      .sound:hover .volume,
      .sound:focus-within .volume {
        width: 72px;
        opacity: 1;
        pointer-events: auto;
      }
      .volume::-webkit-slider-runnable-track {
        height: 3px;
        border-radius: 999px;
        background: #ffffff3d;
      }
      .volume::-webkit-slider-thumb {
        appearance: none;
        width: 12px;
        height: 12px;
        margin-top: -4.5px;
        border: 0;
        border-radius: 50%;
        background: #edf2fa;
      }
      .volume::-moz-range-track {
        height: 3px;
        border: 0;
        border-radius: 999px;
        background: #ffffff3d;
      }
      .volume::-moz-range-thumb {
        width: 12px;
        height: 12px;
        border: 0;
        border-radius: 50%;
        background: #edf2fa;
      }
      .time {
        margin-left: 6px;
        white-space: nowrap;
      }
      .spacer {
        flex: 1;
      }
      .menu {
        position: absolute;
        right: 6px;
        bottom: 100%;
        z-index: 1;
        display: grid;
        gap: 10px;
        width: min(15rem, calc(100% - 12px));
        /* Scrolls in a frame too short for it, clear of the bar under it. */
        max-height: calc(100cqh - 60px);
        overflow-y: auto;
        padding: 12px;
        border: 1px solid var(--border, #ffffff1a);
        border-radius: var(--radius, 0.625rem);
        background: #05070bf2;
        outline: none;
      }
      .menu label {
        display: flex;
        align-items: center;
        gap: 8px;
        color: inherit;
        white-space: nowrap;
        cursor: pointer;
      }
      .menu .hi-speed {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 6px 8px;
      }
      .menu .hi-speed input {
        grid-column: 1 / -1;
        width: 100%;
        height: 14px;
        margin: 0;
      }
      @container be-music (max-width: 22rem) {
        .volume {
          display: none;
        }
      }
    `,
  ];
  /** Set from the moment the thumb is pressed until it is let go, so a frame cannot overwrite it mid-drag. */
  private scrubbing = false;
  private scrubSeconds: number | undefined;

  /** The options menu is open. */
  private menuOpen = false;

  /** Whether the options menu is open, for a host that takes Escape before the menu sees it. */
  public get optionsOpen(): boolean {
    return this.menuOpen;
  }

  public closeOptions(): void {
    if (!this.menuOpen) return;
    const focused = this.renderRoot.querySelector('.menu')?.matches(':focus-within') === true;
    this.setMenuOpen(false);
    if (focused) this.renderRoot.querySelector<HTMLElement>('[part=options]')?.focus();
  }

  public override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.setMenuOpen(false);
  }

  private setMenuOpen(open: boolean): void {
    if (open === this.menuOpen) return;
    this.menuOpen = open;
    const document = this.ownerDocument;
    if (open) {
      document.addEventListener('pointerdown', this.closeOutside, true);
      // The menu holds the focus, so a host that hides idle controls keeps them while it is open.
      void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.menu')?.focus());
    } else document.removeEventListener('pointerdown', this.closeOutside, true);
    this.requestUpdate();
  }

  private readonly closeOutside = (event: Event): void => {
    const inside = event
      .composedPath()
      .some((target) => target instanceof Element && target.matches('.menu, [part=options]'));
    if (!inside) this.setMenuOpen(false);
  };

  protected override updated(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>('input.seek');
    if (!input) return;
    if (!this.scrubbing) {
      const next = String(this.shownSeconds());
      if (input.value !== next) input.value = next;
    }
    const duration = Math.max(0, this.data?.durationSeconds ?? 0);
    const value = Number(input.value);
    const progress = duration > 0 && Number.isFinite(value) ? Math.min(100, Math.max(0, (value / duration) * 100)) : 0;
    input.style.setProperty('--seek', `${progress}%`);
    // Basecoat's range track (the `.input` class) fills to `--slider-value`.
    input.style.setProperty('--slider-value', `${progress}%`);
  }

  /** The second the bar and the time show: the held thumb, or the play clock. */
  private shownSeconds(): number {
    return resolvePlaybackSeconds(this.data?.currentSeconds ?? 0, this.data?.durationSeconds ?? 0, this.scrubSeconds);
  }

  private readSeconds(event: Event): number {
    return Number((event.currentTarget as HTMLInputElement).value);
  }

  /** The thumb moved. Seek there now and keep the bar on that second until the drag ends. */
  private previewSeek(event: Event): void {
    const seconds = this.readSeconds(event);
    this.scrubbing = true;
    this.scrubSeconds = seconds;
    this.emit('seek-request', { seconds });
    this.requestUpdate();
  }

  /**
   * The drag ended. A `change` always seeks, including a host that only dispatches that event. A pointer release seeks
   * only after the thumb actually moved, then the bar follows the play clock again.
   */
  private finishSeek(event: Event): void {
    const seconds = this.readSeconds(event);
    const moved = this.scrubSeconds !== undefined;
    this.scrubbing = false;
    this.scrubSeconds = undefined;
    if (event.type === 'change' || moved) this.emit('seek-request', { seconds });
    this.requestUpdate();
  }

  protected override render(): TemplateResult {
    const data = this.data;
    const duration = Math.max(0, data?.durationSeconds ?? 0);
    const current = this.shownSeconds();
    const playing = data?.playing === true;
    const muted = data?.muted === true;
    const volume = data?.volume ?? 1;
    const fullscreen = data?.fullscreen === true;
    return html`<div class="bar" part="bar">
      <input
        class="input seek"
        part="seek"
        type="range"
        aria-label="Seek"
        aria-valuetext=${`${formatPlaybackTime(current)} of ${formatPlaybackTime(duration)}`}
        min="0"
        max=${duration}
        step="0.1"
        ?disabled=${data?.seekable !== true || duration <= 0}
        @pointerdown=${() => {
          this.scrubbing = true;
        }}
        @input=${(event: Event) => this.previewSeek(event)}
        @change=${(event: Event) => this.finishSeek(event)}
        @pointerup=${(event: Event) => this.finishSeek(event)}
        @pointercancel=${(event: Event) => this.finishSeek(event)}
      />
      <div class="row">
        <button
          class="btn"
          data-variant="ghost"
          data-size="icon-sm"
          part="play"
          aria-label=${playing ? 'Pause' : 'Play'}
          data-tooltip=${playing ? 'Pause' : 'Play'}
          data-align="start"
          @click=${() => this.emit('pause-request', undefined)}
        >
          ${icon(playing ? 'pause' : 'play')}
        </button>
        <div class="sound">
          <button
            class="btn"
            data-variant="ghost"
            data-size="icon-sm"
            part="mute"
            aria-label=${muted ? 'Unmute' : 'Mute'}
            data-tooltip=${muted ? 'Unmute' : 'Mute'}
            @click=${() => this.emit('volume-change', { volume, muted: !muted })}
          >
            ${icon(muted || volume === 0 ? 'muted' : 'volume')}
          </button>
          <input
            class="input volume"
            part="volume"
            type="range"
            aria-label="Volume"
            min="0"
            max="1"
            step="0.01"
            style=${`--slider-value: ${(muted ? 0 : Math.min(1, Math.max(0, volume))) * 100}%`}
            .value=${String(muted ? 0 : volume)}
            @input=${(event: Event) => {
              const value = Number((event.currentTarget as HTMLInputElement).value);
              this.emit('volume-change', { volume: value, muted: value === 0 });
            }}
          />
        </div>
        <span class="time" part="time">${formatPlaybackTime(current)} / ${formatPlaybackTime(duration)}</span>
        <span class="spacer"></span>
        ${
          data?.autoPlay === undefined && data?.options === undefined
            ? nothing
            : html`<button
                class="btn"
                data-variant="ghost"
                data-size="icon-sm"
                part="options"
                aria-label="Options"
                data-tooltip="Options"
                aria-expanded=${this.menuOpen}
                @click=${() => this.setMenuOpen(!this.menuOpen)}
              >
                ${icon('options')}
              </button>`
        }
        <button
          class="btn"
          data-variant="ghost"
          data-size="icon-sm"
          part="fullscreen"
          aria-label=${fullscreen ? 'Exit full screen' : 'Full screen'}
          data-tooltip=${fullscreen ? 'Exit full screen' : 'Full screen'}
          data-align="end"
          @click=${() => this.emit('fullscreen-request', undefined)}
        >
          ${icon(fullscreen ? 'exit' : 'enter')}
        </button>
      </div>
      ${this.menuOpen ? this.renderMenu() : nothing}
    </div>`;
  }

  private renderMenu(): TemplateResult {
    const options = this.data?.options;
    const change = (detail: BeMusicPlaybackOptionChange): void => this.emit('playback-option-change', detail);
    const check = (key: 'keySound' | 'bgm' | 'invisibleNotes', label: string, checked: boolean): TemplateResult =>
      html`<label>
        <input
          class="input"
          type="checkbox"
          .checked=${checked}
          @change=${(event: Event) => change({ key, value: (event.currentTarget as HTMLInputElement).checked })}
        />
        <span>${label}</span>
      </label>`;
    return html`<div
      class="menu"
      part="options-menu"
      role="group"
      aria-label="Options"
      tabindex="-1"
      @keydown=${(event: KeyboardEvent) => {
        if (event.code !== 'Escape') return;
        event.stopPropagation();
        this.closeOptions();
      }}
    >
      ${renderAutoPlayCheck(this.data?.autoPlay, (autoPlay) => this.emit('auto-play-change', { autoPlay }))}
      ${
        options === undefined
          ? nothing
          : html`${check('keySound', 'Key sounds', options.keySound)} ${check('bgm', 'BGM', options.bgm)}
              ${check('invisibleNotes', 'Show invisible notes', options.invisibleNotes)}
              <label class="hi-speed">
                <span>Hi-speed</span>
                <output>${options.hiSpeed.toFixed(1)}x</output>
                <input
                  class="input"
                  type="range"
                  aria-label="Hi-speed"
                  min=${PLAYBACK_HI_SPEED_MIN}
                  max=${PLAYBACK_HI_SPEED_MAX}
                  step="0.1"
                  ?disabled=${options.hiSpeedLocked === true}
                  style=${`--slider-value: ${resolveHiSpeedPercent(options.hiSpeed)}%`}
                  .value=${String(options.hiSpeed)}
                  @input=${(event: Event) =>
                    change({ key: 'hiSpeed', value: Number((event.currentTarget as HTMLInputElement).value) })}
                />
              </label>`
      }
    </div>`;
  }
}
