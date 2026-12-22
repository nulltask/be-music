import { haloPalette, PEARL, DIM as MUTED } from './palette.ts';
import {
  audioDrive,
  browseEntryBadge,
  browseEntryCount,
  browseEntryTitle,
  canStartCourse,
  CLEAR_LAMP_COLORS,
  describeBestRecord,
  describeChartUnavailability,
  describeCourseCard,
  easeOutCubic,
  folderLampRows,
  formatPlayVariantLabel,
  resolveChartRowFacts,
  resolveChartStats,
  resolveDifficultyName,
  selectListRows,
  stageProgress,
  type BeMusicSelectLayout,
  type LibraryEntry,
} from '@be-music/player-skin-sdk';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import {
  addHitArea,
  addSkinText,
  type PixiSelectFrame,
  type PixiSelectRenderer,
  type PixiSelectSkin,
  type SkinTextOptions,
} from '../../pixi-kit/index.ts';
import { synesthesiaText } from '../copy.ts';
import { canStartFocusedEntry } from '../select-buttons.ts';
import { shownText } from '../select-card.ts';
import { drawSelectEntryIcon, drawSelectEntryMark } from '../select-entry-mark.ts';
import { focusedFolder } from '../select-folder.ts';
import { quickPlayOptions } from '../select-play-options.ts';
import { drawRivalLamp, focusedScoreboard } from '../select-record.ts';
import { SYN_DISPLAY_FONT, SYN_TEXT_FONT } from '../style.ts';
import { HaloField } from './field.ts';
import { stationaryLabel } from './labels.ts';

const FIGURE = { fontFamily: SYN_DISPLAY_FONT, letterSpacing: 0.7 } as const;
// These controls can be drawn before the web fonts arrive. Pixi caches text widths by style, so use a
// face with stable metrics for labels that persist across the first library load.
const CONTROL = { fontFamily: 'system-ui, sans-serif', weight: '600', letterSpacing: 0.8 } as const;
const CENTER = { anchorX: 0.5 } as const;
const RIGHT = { anchorX: 1 } as const;
const WIDE: BeMusicSelectLayout = { listX: 358, listTop: 80, rowHeight: 39, listBottomInset: 49 };
const TALL: BeMusicSelectLayout = { listX: 16, listTop: 452, rowHeight: 43, listBottomInset: 100 };
const OUTRO_MS = 330;

export const haloSelectSkin: PixiSelectSkin = {
  layout: WIDE,
  portraitLayout: TALL,
  searchTextSize: 11,
  portraitSearchTextSize: 13,
  outroMs: OUTRO_MS,
  createRenderer: () => new HaloSelect(),
};

function text(
  layer: Container,
  value: string,
  x: number,
  y: number,
  size: number,
  fill: number,
  style: SkinTextOptions = {},
) {
  return addSkinText(layer, value, x, y, {
    size,
    fill,
    weight: '500',
    anchorY: 0.5,
    squeezeShortOverflow: true,
    fontFamily: SYN_TEXT_FONT,
    ...style,
  });
}

/** Keep the local context in view instead of scrolling the entire ancestry through the header. */
export function haloBreadcrumb(
  frame: Pick<PixiSelectFrame, 'folderPath' | 'folderLabel' | 'searchQuery' | 'lang'>,
): string {
  const copy = synesthesiaText(frame.lang);
  if (frame.searchQuery) return copy.search(frame.searchQuery);
  const path = frame.folderPath ?? (frame.folderLabel ? [frame.folderLabel] : []);
  return [path.length > 2 ? '…' : copy.library, ...path.slice(-2)].join(' › ');
}

interface Target {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Share the launch destination with the decide screen, even when coming from portrait. */
export function haloOrbit(width: number, height: number, launch: number) {
  const tall = height > width;
  const cx = tall ? width / 2 : WIDE.listX / 2;
  const cy = tall ? 124 : 140;
  const radius = tall ? 66 : 76;
  return {
    cx: cx + (width / 2 - cx) * launch,
    cy: cy + (height / 2 - cy) * launch,
    radius: radius + (166 - radius) * launch,
  };
}

class HaloSelect implements PixiSelectRenderer {
  private readonly field = new HaloField();
  readonly backLayer = this.field.view;
  readonly frontLayer = new Container();
  private readonly hover = new Graphics();
  private readonly targets: Target[] = [];
  private artwork: { image: ImageBitmap; texture: Texture } | undefined;
  private colors = haloPalette();
  private width = 854;
  private height = 480;
  private effects: PixiSelectFrame['effects'] = 'full';
  private changedAt = -Infinity;
  private selection: Container | undefined;
  private level = 0;
  private lastTick?: number;

  constructor() {
    this.frontLayer.addChild(this.hover);
  }

  render(frame: PixiSelectFrame): boolean {
    const { designWidth: width, designHeight: height, layer, effects } = frame;
    this.colors = haloPalette(frame.settings);
    this.width = width;
    this.height = height;
    this.effects = effects;
    this.changedAt = frame.cursorChangedAt;
    this.targets.length = 0;
    this.selection = undefined;
    const tall = height > width;
    const layout = tall ? TALL : WIDE;
    const chrome = layer.addChild(new Graphics());
    const copy = synesthesiaText(frame.lang);
    const { listX: x, listTop: top, rowHeight: h } = layout;
    const w = width - x - 16;
    const cx = tall ? width / 2 : WIDE.listX / 2;
    const searchY = top - (tall ? 44 : 38);
    const searchH = tall ? 38 : 32;

    // An orbital mark and the current path, kept clear of the native search input.
    chrome.circle(28, 23, 9).stroke({ color: this.colors.primary, width: 1.7 });
    chrome.circle(34, 16, 3).fill(this.colors.secondary);
    // Draw the wordmark with the orbital mark's stroke, independent of web font loading.
    chrome
      .moveTo(47, 17)
      .lineTo(47, 29)
      .moveTo(47, 23)
      .lineTo(57, 23)
      .moveTo(57, 17)
      .lineTo(57, 29)
      .moveTo(64, 29)
      .lineTo(70, 17)
      .lineTo(76, 29)
      .moveTo(66, 25)
      .lineTo(74, 25)
      .moveTo(84, 17)
      .lineTo(84, 29)
      .lineTo(93, 29)
      .circle(106, 23, 6.2)
      .stroke({ color: PEARL, width: 1.8, cap: 'round', join: 'round' });
    text(layer, 'MUSIC SELECT', 130, 23, 9, this.colors.primary, { ...CONTROL, letterSpacing: 2 });
    const path = haloBreadcrumb(frame);
    text(layer, path, width - 16, 22, 11, PEARL, { ...RIGHT, maxWidth: tall ? 210 : w * 0.48 });
    if (!tall) text(layer, shownText(copy, frame, frame.entries.length), x, 22, 10, MUTED, { maxWidth: w * 0.47 });

    chrome
      .roundRect(x, searchY, w, searchH, 9)
      .fill(this.colors.panel)
      .stroke({ color: this.colors.primary, alpha: frame.searchEditing ? 1 : 0.23, width: 1 });
    const lensY = searchY + searchH / 2;
    chrome
      .circle(x + 16, lensY - 1, 5)
      .moveTo(x + 20, lensY + 3)
      .lineTo(x + 24, lensY + 7)
      .stroke({ color: this.colors.primary, width: 1.6, cap: 'round' });
    if (!frame.searchEditing) {
      text(
        layer,
        frame.searchQuery || copy.searchPlaceholder,
        x + 36,
        lensY,
        tall ? 13 : 11,
        frame.searchQuery ? PEARL : MUTED,
        { fontFamily: CONTROL.fontFamily, maxWidth: w - 105 },
      );
      text(
        layer,
        `${frame.entries.length ? frame.selectedIndex + 1 : 0} / ${frame.entries.length}`,
        x + w - 12,
        lensY,
        9,
        MUTED,
        { ...FIGURE, ...RIGHT, maxWidth: 54 },
      );
    }
    this.targets.push({ x, y: searchY, w, h: searchH });
    addHitArea(x, searchY, 32, searchH, 'text', frame.actions.activateSearch);
    addHitArea(x + 32, searchY, w - 32, searchH, 'text', frame.actions.activateSearch);
    this.focus(frame, chrome, cx, tall);
    const rows = layer.addChild(new Container());
    const clip = layer.addChild(new Graphics().rect(x - 1, top, w + 2, frame.visibleRows * h).fill(0xffffff));
    rows.mask = clip;
    for (const { entryIndex, slot, alpha } of selectListRows(frame, h)) {
      const entry = frame.entries[entryIndex]!;
      const y = top + slot * h;
      const active = entryIndex === frame.selectedIndex;
      const row = rows.addChild(new Container());
      row.position.set(x, y);
      row.alpha = alpha;
      this.row(frame, row, entry, active, w, h);
      if (active) this.selection = row;
      if (slot >= 0 && slot <= frame.visibleRows - 1) this.targets.push({ x, y: y + 2, w, h: h - 4 });
    }
    this.options(frame, chrome, tall);
    const launch = this.launch(frame.nowMs, frame.launchAt);
    layer.alpha = 1 - launch;
    return false;
  }

  private focus(frame: PixiSelectFrame, chrome: Graphics, cx: number, tall: boolean): void {
    const { layer, focusedChart: chart, focusedCourse, actions, lang } = frame;
    const copy = synesthesiaText(lang);
    const folder = focusedFolder(frame);
    const courseRecord = focusedCourse && frame.courseBestRecord?.(focusedCourse);
    const course = focusedCourse && describeCourseCard(focusedCourse, courseRecord, lang);
    const orbit = haloOrbit(this.width, this.height, 0);
    const w = cx * 2 - 48;
    const x = cx - w / 2;
    const center = { ...CENTER, maxWidth: w };
    const title = chart?.title || course?.title || folder?.title || copy.noChartSelected;
    const obstacle = chart && describeChartUnavailability(chart, lang);
    const artist = obstacle ?? (chart?.artist || chart?.subtitle || course?.detail || folder?.detail || '');
    const base = tall ? 217 : 246;
    const entry = frame.entries[frame.selectedIndex];
    const image = chart && frame.chartImage(chart, 'banner');
    if (image !== this.artwork?.image) {
      this.artwork?.texture.destroy(true);
      this.artwork = image ? { image, texture: Texture.from(image) } : undefined;
    }
    if (this.artwork && image) {
      const banner = layer.addChild(new Sprite(this.artwork.texture));
      banner.anchor.set(0.5);
      banner.position.set(cx, orbit.cy);
      banner.scale.set(Math.min((1.48 * orbit.radius) / image.width, orbit.radius / image.height));
    } else if (chart) {
      text(layer, 'LEVEL', cx, orbit.cy - 24, 8, MUTED, { ...FIGURE, ...CENTER, letterSpacing: 2 });
      text(layer, String(chart.playLevel ?? '—'), cx, orbit.cy, 26, PEARL, { ...FIGURE, ...CENTER, maxWidth: 72 });
      text(
        layer,
        resolveDifficultyName(chart) ?? formatPlayVariantLabel(chart),
        cx,
        orbit.cy + 25,
        9,
        this.colors.secondary,
        {
          ...FIGURE,
          ...CENTER,
          maxWidth: 80,
        },
      );
    } else {
      const icon = new Graphics();
      if (entry && entry.kind !== 'chart') drawSelectEntryIcon(icon, entry, 0, 0);
      else icon.circle(0, 0, 6).stroke({ color: this.colors.primary, width: 1 });
      icon.position.set(cx, orbit.cy);
      icon.scale.set(2.3);
      layer.addChild(icon);
    }
    const genre = chart?.genre || (course ? 'COURSE' : folder ? copy.library : '');
    text(layer, genre.toUpperCase(), cx, base, 10, this.colors.primary, {
      ...center,
      letterSpacing: 2,
      stroke: this.colors.outline,
    });
    text(layer, title, cx, base + 23, tall ? 22 : 20, PEARL, center);
    text(layer, artist, cx, base + 46, 12, obstacle ? 0xff9b9b : MUTED, center);
    if (frame.hasReadme && chart) {
      this.button(frame, chrome, 'README', x + w - 65, 47, 65, 27, actions.toggleReadme);
    }
    if (chart) {
      const facts = resolveChartRowFacts(chart);
      const info = [formatPlayVariantLabel(chart), `${facts.bpm} BPM`, `JUDGE ${resolveChartStats(chart).judgeRank}`];
      if (image) info.push(`${resolveDifficultyName(chart) ?? 'LV'} ${chart.playLevel ?? '—'}`);
      text(layer, info.join('   /   '), cx, base + 69, 10, PEARL, { ...FIGURE, ...center });
    }
    if (chart || course) {
      const summary = chart
        ? describeBestRecord(frame.chartBestRecord(chart), chart.totalNotes)
        : describeBestRecord(courseRecord);
      const board = focusedScoreboard(frame);
      const record = summary
        ? [
            summary.lampLabel,
            summary.rank,
            `EX ${summary.exScore ?? '—'}`,
            summary.rateLabel,
            `BP ${summary.missCount ?? '—'}`,
            `${summary.maxCombo ?? '—'} COMBO`,
          ]
        : ['NO PLAY'];
      text(
        layer,
        record.filter(Boolean).join('   ·   '),
        cx,
        base + 90,
        10,
        summary ? this.colors.secondary : MUTED,
        center,
      );
      const standing = [board?.rivalName, board?.rivalScore, board?.standing, board?.clearRate].filter(Boolean);
      if (standing.length) text(layer, standing.join('  '), cx, base + 107, 9, MUTED, center);
      const enabled = canStartFocusedEntry({ chart, course });
      const y = tall ? 350 : 380;
      const h = tall ? 46 : 40;
      const gap = 8;
      const unit = (w - gap * 2) / 10;
      this.button(frame, chrome, 'PLAY', x, y, unit * 4, h, enabled ? actions.play : undefined, true);
      this.button(
        frame,
        chrome,
        'PRACTICE',
        x + unit * 4 + gap,
        y,
        unit * 3.5,
        h,
        enabled && chart ? actions.practice : undefined,
      );
      this.button(
        frame,
        chrome,
        'AUTO',
        x + unit * 7.5 + gap * 2,
        y,
        unit * 2.5,
        h,
        enabled ? actions.autoPlay : undefined,
      );
    } else if (folder?.lamps) {
      const rows = folderLampRows(folder.lamps)
        .filter(({ count }) => count > 0)
        .reverse();
      let left = x;
      for (const { lamp, count } of rows) {
        const part = (w * count) / folder.lamps.total;
        chrome.rect(left, base + 71, part, 3).fill(lamp ? CLEAR_LAMP_COLORS[lamp] : MUTED);
        left += part;
      }
      rows.forEach(({ label, count, lamp }, i) => {
        const column = i % 2;
        const top = base + 90 + 15 * Math.floor(i / 2);
        const start = x + column * (w / 2 + 8);
        text(layer, label, start, top, 9, lamp ? CLEAR_LAMP_COLORS[lamp] : MUTED, { maxWidth: w / 2 - 46 });
        text(layer, String(count), start + w / 2 - 8, top, 9, PEARL, { ...RIGHT, maxWidth: 32 });
      });
    }
  }

  private row(
    frame: PixiSelectFrame,
    row: Container,
    entry: LibraryEntry,
    active: boolean,
    w: number,
    h: number,
  ): void {
    const chart = entry.kind === 'chart' ? entry.chart : undefined;
    const disabled =
      entry.kind === 'folder'
        ? entry.folder.disabled
        : entry.kind === 'course'
          ? !canStartCourse(entry.course)
          : !canStartFocusedEntry({ chart }) ||
            chart?.availability === 'looking' ||
            chart?.availability === 'unresolved';
    if (disabled) row.alpha *= 0.52;
    const g = row.addChild(new Graphics());
    const mid = h / 2;
    g.roundRect(0, 2, w, h - 4, 8).fill({
      color: active ? this.colors.selected : this.colors.panel,
      alpha: active ? 1 : 0.84,
    });
    if (active) g.roundRect(0, 2, w, h - 4, 8).stroke({ color: this.colors.primary, width: 1.1 });
    const record = chart
      ? frame.chartBestRecord(chart)
      : entry.kind === 'course'
        ? frame.courseBestRecord?.(entry.course)
        : undefined;
    if (record?.lamp) g.roundRect(3, 8, 3, h - 16, 1.5).fill(CLEAR_LAMP_COLORS[record.lamp]);
    drawRivalLamp(g, frame, entry, 8, 5, h - 10);
    if (entry.kind === 'chart') {
      g.circle(26, mid, 11).fill({ color: active ? this.colors.primary : this.colors.badge, alpha: active ? 1 : 0.7 });
      text(row, browseEntryBadge(entry), 26, mid, 10, active ? this.colors.panel : PEARL, {
        ...FIGURE,
        ...CENTER,
        maxWidth: 18,
      });
    } else drawSelectEntryIcon(g, entry, 25, mid);
    const left = drawSelectEntryMark(g, row, entry, 48, mid, 1);
    const facts = chart && resolveChartRowFacts(chart);
    const artist = entry.kind === 'chart' ? entry.note || chart?.artist : undefined;
    const right = w - (facts ? 148 : 142);
    const fit = { maxWidth: Math.max(24, right - left), marquee: active };
    const title = browseEntryTitle(entry);
    text(row, active ? title : stationaryLabel(title, fit.maxWidth, 12), left, mid - (artist ? 7 : 0), 12, PEARL, fit);
    if (artist)
      text(
        row,
        active ? artist : stationaryLabel(artist, fit.maxWidth, 9.5),
        left,
        mid + 8,
        9.5,
        active ? this.colors.subtitle : MUTED,
        fit,
      );
    const meta = { ...FIGURE, ...RIGHT, marquee: active };
    if (facts) {
      text(row, `${facts.bpm} BPM`, w - 13, mid - 7, 10, active ? this.colors.primary : PEARL, {
        ...meta,
        maxWidth: 91,
      });
      text(row, `${facts.notes} NOTES   ${facts.length}`, w - 13, mid + 8, 8.5, MUTED, { ...meta, maxWidth: 126 });
      text(row, facts.tags.join(' '), w - 110, mid - 7, 8, this.colors.secondary, { ...meta, maxWidth: 34 });
    } else {
      text(row, browseEntryCount(entry, frame.lang) ?? '', w - 33, mid, 10, MUTED, { ...RIGHT, maxWidth: 104 });
      if (!disabled)
        g.moveTo(w - 19, mid - 4)
          .lineTo(w - 15, mid)
          .lineTo(w - 19, mid + 4)
          .stroke({ color: this.colors.primary, width: 1.4 });
    }
  }

  private button(
    frame: PixiSelectFrame,
    g: Graphics,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    action?: () => void,
    primary = false,
  ): void {
    const lit = primary && action;
    g.roundRect(x, y, w, h, 10)
      .fill(lit ? this.colors.primary : this.colors.panel)
      .stroke({ color: this.colors.primary, alpha: action ? 0.36 : 0.08, width: 1 });
    if (lit) g.poly([x + 17, y + h / 2 - 6, x + 26, y + h / 2, x + 17, y + h / 2 + 6]).fill(this.colors.panel);
    text(frame.layer, label, x + w / 2 + (lit ? 7 : 0), y + h / 2, primary ? 13 : 9, lit ? this.colors.panel : PEARL, {
      ...FIGURE,
      ...CENTER,
      alpha: action ? 1 : 0.38,
      maxWidth: w - 12,
    });
    if (action) {
      this.targets.push({ x, y, w, h });
      addHitArea(x, y, w, h, 'pointer', action);
    }
  }

  private options(frame: PixiSelectFrame, g: Graphics, tall: boolean): void {
    const items = quickPlayOptions(frame);
    const columns = tall ? Math.ceil(items.length / 2) : items.length;
    const w = (this.width - 32 - (columns - 1) * 6) / columns;
    const h = tall ? 40 : 35;
    const side = tall ? 24 : 20;
    items.forEach(({ label, value, step, reset }, i) => {
      const x = 16 + (i % columns) * (w + 6);
      const y = this.height - (tall ? 94 : 43) + Math.floor(i / columns) * (h + 5);
      const mid = x + w / 2;
      g.roundRect(x, y, w, h, 7).fill(this.colors.control);
      text(frame.layer, label, mid, y + h * 0.29, 8, MUTED, { ...CONTROL, ...CENTER, maxWidth: w - 14 });
      text(frame.layer, value, mid, y + h * 0.69, 10, step ? PEARL : MUTED, {
        fontFamily: CONTROL.fontFamily,
        ...CENTER,
        maxWidth: w - 2 * side,
      });
      if (!step || !reset) return;
      for (const direction of [-1, 1] as const) {
        const edge = direction === -1 ? x : x + w - side;
        text(frame.layer, direction === -1 ? '‹' : '›', edge + side / 2, y + h / 2, 16, this.colors.primary, CENTER);
        this.targets.push({ x: edge, y, w: side, h });
        addHitArea(edge, y, side, h, 'pointer', () => step(direction));
      }
      this.targets.push({ x: x + side, y, w: w - side * 2, h });
      addHitArea(x + side, y, w - side * 2, h, 'pointer', reset);
    });
  }

  private launch(now: number, at?: number): number {
    return at === undefined || this.effects === 'off' ? 0 : easeOutCubic(stageProgress(now - at, 0, OUTRO_MS));
  }

  tick(
    now: number,
    chart: PixiSelectFrame['focusedChart'],
    launchAt?: number,
    audio?: PixiSelectFrame['audio'],
    pointer?: PixiSelectFrame['pointer'],
  ): void {
    const launch = this.launch(now, launchAt);
    const { cx, cy, radius } = haloOrbit(this.width, this.height, launch);
    const drive = audioDrive(audio, this.effects);
    const dt = Math.max(0, now - (this.lastTick ?? now));
    this.lastTick = now;
    const pulse = (1 - (((now * (chart?.bpm || 120)) / 60000) % 1)) ** 3;
    this.level = Math.max(this.level * Math.exp(-dt / 190), drive.bass, drive.level, drive.onset, pulse * 0.26);
    const snap = this.effects === 'full' ? 1 - easeOutCubic(stageProgress(now - this.changedAt, 0, 210)) : 0;
    if (this.selection) {
      this.selection.scale.x = 1 - 0.012 * snap;
      this.selection.x = (this.height > this.width ? TALL : WIDE).listX + 5 * snap;
    }
    this.field.update(
      this.width,
      this.height,
      now / 1000,
      Math.max(snap, this.level),
      this.effects,
      cx,
      cy,
      radius,
      this.colors,
    );
    this.hover.clear();
    if (pointer && launchAt === undefined) {
      const target = this.targets.find(
        ({ x, y, w, h }) => pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h,
      );
      if (target) {
        const { x, y, w, h } = target;
        this.hover
          .roundRect(x, y, w, h, 7)
          .fill({ color: PEARL, alpha: 0.1 })
          .stroke({ color: this.colors.primary, width: 1, alpha: 0.52 });
      }
    }
  }

  dispose(): void {
    this.artwork?.texture.destroy(true);
    this.field.destroy();
    this.frontLayer.destroy({ children: true });
  }
}
