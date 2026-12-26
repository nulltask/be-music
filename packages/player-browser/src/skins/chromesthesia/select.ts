import {
  audioDrive,
  effectProfile,
  hash01,
  selectListRows,
  type BeMusicAudioFrame,
  type LibraryChart,
} from '@be-music/player-skin-sdk';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { addHitArea, type PixiSelectFrame, type PixiSelectRenderer, type PixiSelectSkin } from '../pixi-kit/index.ts';
import { SelectEntryIcons } from './select-entry-icons.ts';
import { listScope, resolveQuickPlayOptions } from './select-model.ts';
import { spectrumHex, textHue } from './color.ts';
import { formatBreadcrumb, screenText, type ScreenText } from './copy.ts';
import { ClearLamps } from './lamps.ts';
import { drawLaunchTitle, launchBand } from './launch-title.ts';
import {
  SELECT_OUTRO_MS,
  diveSpeed,
  leaveHandoff,
  passBody,
  resolveDecideLayout,
  resolveLaunchPose,
  type LaunchPose,
} from './launch.ts';
import { LightField, type FieldBody, type FieldRect, type GlassPanel } from './light-field.ts';
import { Entrances } from './motion.ts';
import { drawSelectCard, type SelectDraw } from './select-card.ts';
import { SelectCursor } from './select-cursor.ts';
import {
  PORTRAIT_FOOTER_H,
  PORTRAIT_SELECT_LAYOUT,
  SELECT_LAYOUT,
  resolveBanner,
  resolveSelectPlan,
  type SelectPlan,
} from './select-layout.ts';
import { drawSelectOptions, optionSlabs } from './select-options.ts';
import { drawSelectRow } from './select-rows.ts';
import { DRIFT_FEEL, stepSpring, type Spring } from './spring.ts';
import { AZURE, DIM, MIST, STAR, VOID } from './style.ts';
import { addText, caption, display } from './text.ts';
import { TouchSurface } from './touch.ts';

export const chromesthesiaSelectSkin: PixiSelectSkin = {
  outroMs: SELECT_OUTRO_MS,
  searchTextSize: 10,
  portraitSearchTextSize: 11,
  layout: SELECT_LAYOUT,
  portraitLayout: PORTRAIT_SELECT_LAYOUT,
  createRenderer: () => new ChromesthesiaSelectRenderer(),
};

/** How long a bar takes to come in when the screen opens, and how far behind the one above it is, ms. */
const BAR_ENTRANCE_MS = 380;
const BAR_STAGGER_MS = 28;

/** The pieces of the screen, each moved as one when a chart is picked. */
interface Pieces {
  readonly header: Container;
  readonly card: Container;
  readonly list: Container;
  readonly foot: Container;
}

/**
 * Chromesthesia's select screen. The list floats over open space with the body of light drifting behind it; the space
 * takes the colour of the chart under the cursor. The cursor is a slab of light on a spring that pushes the current
 * along as it goes, and everything that can be clicked answers the pointer.
 */
class ChromesthesiaSelectRenderer implements PixiSelectRenderer {
  public readonly backLayer = new Container();
  public readonly frontLayer = new Container();
  private readonly field = new LightField('select');
  private readonly cursor = new SelectCursor();
  private readonly touch = new TouchSurface();
  private readonly lamps = new ClearLamps();
  private readonly icons = new SelectEntryIcons(MIST);
  private readonly entrances = new Entrances();
  private banner: { readonly image: ImageBitmap; readonly texture: Texture } | undefined;
  private effects: PixiSelectFrame['effects'] = 'full';
  private width = 854;
  private height = 480;
  /** The slabs of dark glass the last rebuild stands on. */
  private panels: GlassPanel[] = [];
  private pose: LaunchPose | undefined;
  private lastMs: number | undefined;
  /** The space's place in the spectrum, easing to the focused chart's. */
  private readonly hue: Spring = { value: 0.68, velocity: 0 };
  private hueTarget = 0.68;
  private readonly speed: Spring = { value: 1, velocity: 0 };

  public constructor() {
    this.backLayer.label = 'chromesthesia-select/space';
    this.frontLayer.label = 'chromesthesia-select/light';
    this.backLayer.addChild(this.field.view);
    this.frontLayer.addChild(this.cursor.view, this.touch.view);
  }

  public render(input: PixiSelectFrame): boolean {
    this.effects = input.effects;
    // Without effects everything is where it belongs at once.
    const frame =
      input.effects === 'off'
        ? { ...input, sceneStartedAt: Number.NEGATIVE_INFINITY, cursorChangedAt: Number.NEGATIVE_INFINITY }
        : input;
    const { layer, designWidth: width, designHeight: height, focusedChart: chart } = frame;
    this.width = width;
    this.height = height;
    this.lamps.reset();
    this.icons.reset();
    this.entrances.reset();
    this.touch.reset();
    this.hueTarget = chart ? textHue(`${chart.genre ?? ''}/${chart.title}`) : 0.68;

    const plan = resolveSelectPlan(width, height);
    const copy = screenText(frame.lang);
    const accent = spectrumHex(this.hueTarget, 0.42);
    const piece = (label: string): SelectDraw => {
      const root = new Container();
      root.label = `chromesthesia-select/${label}`;
      const shapes = new Graphics();
      root.addChild(shapes);
      layer.addChild(root);
      return {
        frame,
        shapes,
        root,
        lamps: this.lamps,
        touch: this.touch,
        entrances: this.entrances,
        copy,
        accent,
      };
    };
    const header = piece('header');
    const card = piece('card');
    const list = piece('list');
    const foot = piece('foot');
    drawHeader(header, plan, width);
    const image = chart ? frame.chartImage(chart, 'banner') : undefined;
    const banner = resolveBanner(plan.card, image);
    drawSelectCard(card, plan.card);
    this.drawBanner(card.root, image, banner.box);
    this.drawList(list, plan);
    drawSearch(list, plan, copy);
    drawSelectOptions(foot, plan);
    if (plan.portrait) drawFooter(foot, width, height);

    this.panels = [
      { ...plan.card.card, h: banner.cardH, frost: 1, rim: 0.6 },
      { ...plan.search, frost: 1, rim: 0.6 },
      ...optionSlabs(plan, resolveQuickPlayOptions(frame).length).map((slab) => ({ ...slab, frost: 1, rim: 0.3 })),
    ];
    this.pose =
      frame.launchAt === undefined ? undefined : resolveLaunchPose(frame.nowMs - frame.launchAt, frame.effects);
    if (this.pose) {
      this.leave({ header: header.root, card: card.root, list: list.root, foot: foot.root }, this.pose);
      drawLaunchTitle(layer, chart, resolveDecideLayout(width, height), this.pose);
    }
    // Everything else moves in `tick`; only a launch is rebuilt every frame.
    this.entrances.step(frame.nowMs);
    this.lamps.tick(frame.nowMs, frame.effects === 'off');
    return this.pose !== undefined;
  }

  public tick(
    nowMs: number,
    focusedChart: LibraryChart | undefined,
    launchAt?: number,
    audio?: BeMusicAudioFrame,
    pointer?: { x: number; y: number },
  ): void {
    const { enabled, amount } = effectProfile(this.effects);
    const elapsed = this.lastMs === undefined ? 0 : (nowMs - this.lastMs) / 1000;
    const dt = elapsed > 0 ? Math.min(0.1, elapsed) : 0;
    this.lastMs = nowMs;
    this.entrances.step(nowMs);
    this.lamps.tick(nowMs, !enabled);
    this.icons.tick(nowMs, this.effects);

    const drive = audioDrive(audio, this.effects);
    const bpm = focusedChart?.bpm;
    const tempo = bpm !== undefined && Number.isFinite(bpm) && bpm > 0 ? Math.min(bpm, 300) : 120;
    const pose = this.pose;
    stepSpring(this.hue, this.hueTarget, dt, DRIFT_FEEL);
    // A faster chart flows faster, and the music carries it.
    stepSpring(this.speed, 0.45 + tempo / 260 + 0.8 * drive.level, dt, DRIFT_FEEL);
    const hue = this.hue.value;
    const pulse = enabled ? (1 - (((nowMs / 60000) * tempo) % 1)) ** 2 : 0;
    const { fluid } = this.field;
    const gone = pose?.away ?? 0;
    this.touch.step(pose ? undefined : pointer, dt, fluid, hue, amount);
    this.cursor.step(dt, fluid, amount, spectrumHex(hue, 0.25), hue, pulse);
    this.frontLayer.alpha = 1 - gone;

    const { width, height } = this;
    const dive = pose?.dive ?? 0;
    const seconds = nowMs / 1000;
    const settle = pose ? gone : 0;
    const vanish = { x: width * (0.64 - 0.14 * settle), y: height * (0.46 + 0.04 * settle) };
    const layout = resolveDecideLayout(width, height);
    const band = pose ? launchBand(layout, width, pose) : undefined;
    const cruise = this.speed.value;
    this.field.update({
      width,
      height,
      seconds,
      dt,
      drive,
      amount: enabled ? 0.45 + 0.55 * amount : 0.45,
      still: !enabled,
      speed: diveSpeed(cruise, dive, this.effects),
      vanish,
      lean: 0.05 * Math.sin(seconds / 6) * amount * (1 - settle),
      hue,
      hueSpread: 0.3,
      dust: 0.85,
      streams: 0.8 + 0.6 * dive,
      ahead: 0.7 + 0.6 * dive,
      body: passBody(restingBody(width, height, seconds, amount), vanish, dive),
      panels: [
        ...this.panels.map((panel) => ({ ...panel, frost: panel.frost * (1 - gone), rim: panel.rim * (1 - gone) })),
        ...(band ? [band] : []),
      ],
      linger: 0.24 - 0.1 * dive,
    });
    if (launchAt !== undefined && focusedChart !== undefined) {
      leaveHandoff({
        chartId: focusedChart.id,
        launchedAtMs: launchAt,
        leftAtMs: nowMs,
        travel: this.field.travel,
        hue,
        cruise,
      });
    }
  }

  public dispose(): void {
    this.banner?.texture.destroy(true);
    this.banner = undefined;
    this.backLayer.destroy({ children: true });
    this.frontLayer.destroy({ children: true });
  }

  /** The bars, and the cursor on its way to the one it is on. */
  private drawList(draw: SelectDraw, plan: SelectPlan): void {
    const { frame, root } = draw;
    const { list, listW, barH } = plan;
    let active: FieldRect | undefined;
    for (const { entryIndex, slot, alpha } of selectListRows(frame, list.rowHeight)) {
      const entry = frame.entries[entryIndex]!;
      const y = list.listTop + slot * list.rowHeight;
      const row = drawSelectRow({ frame, plan, icons: this.icons, lamps: this.lamps }, entry, entryIndex, alpha);
      row.position.set(list.listX, y);
      root.addChild(row);
      const startedAt = frame.sceneStartedAt + Math.max(0, slot) * BAR_STAGGER_MS;
      if (frame.nowMs - startedAt < BAR_ENTRANCE_MS) {
        this.entrances.add(row, startedAt, BAR_ENTRANCE_MS, 60 + 20 * hash01(entryIndex));
      }
      if (entryIndex === frame.selectedIndex) active = { x: list.listX, y, w: listW, h: barH };
    }
    this.cursor.moveTo(active, frame.selectedIndex, frame.entries);
  }

  private drawBanner(root: Container, image: ImageBitmap | undefined, box: FieldRect | undefined): void {
    if (this.banner?.image !== image) {
      this.banner?.texture.destroy(true);
      this.banner = image ? { image, texture: Texture.from(image) } : undefined;
    }
    if (!this.banner || !image || !box) return;
    const sprite = new Sprite(this.banner.texture);
    const h = (box.w * image.height) / image.width;
    // Tall artwork still fills the width; the box cuts as much off its top as off its foot.
    sprite.position.set(box.x, box.y - (h - box.h) / 2);
    sprite.width = box.w;
    sprite.height = h;
    root.addChild(sprite);
    if (h > box.h + 0.5) {
      const mask = new Graphics().rect(box.x, box.y, box.w, box.h).fill(0xffffff);
      root.addChild(mask);
      sprite.mask = mask;
    }
  }

  /** The screen parting as the dive begins: each piece leaves by the edge it stands at. */
  private leave({ header, card, list, foot }: Pieces, { away }: LaunchPose): void {
    const far = this.effects === 'full' ? away : 0;
    header.y = -30 * far;
    foot.y = 30 * far;
    card.x = -46 * far;
    list.x = 46 * far;
    for (const piece of [header, card, list, foot]) piece.alpha = 1 - away;
  }
}

/** The body of light behind the list, drifting. */
function restingBody(width: number, height: number, seconds: number, amount: number): FieldBody {
  const upright = height > width;
  const scale = upright ? 82 : 88;
  const x = upright ? width * 0.5 : width * 0.7;
  const y = upright ? height * 0.68 : height * 0.56;
  return {
    x: x + 34 * Math.sin(seconds * 0.17) * amount,
    y: y + 18 * Math.sin(seconds * 0.26) * amount,
    scale,
    light: 1,
    yaw: seconds * 0.16 * amount,
    pitch: 0.4 + 0.16 * Math.sin(seconds * 0.21) * amount,
    roll: 0.3 * Math.sin(seconds * 0.13) * amount,
  };
}

/** The title of the screen on the left, and on the right where the list is and how much of it shows. */
function drawHeader({ frame, shapes, root, accent, copy }: SelectDraw, plan: SelectPlan, width: number): void {
  const { headerH: h, portrait } = plan;
  shapes.rect(0, 0, width, h).fill({ color: VOID, alpha: 0.66 });
  shapes.rect(0, h, width, 1).fill({ color: accent, alpha: 0.45 });
  const margin = portrait ? 12 : 16;
  addText(root, 'MUSIC SELECT', margin, h / 2, { ...display(12), letterSpacing: 6 });
  const place = formatBreadcrumb(frame.folderPath, frame.folderLabel, frame.searchQuery, copy);
  if (portrait) {
    addText(root, place, width - margin, h / 2, {
      size: 11,
      weight: '500',
      fill: MIST,
      anchorX: 1,
      maxWidth: 220,
    });
    return;
  }
  const maxWidth = width - 300;
  addText(root, place, width - margin, 13, { size: 10, weight: '500', fill: MIST, anchorX: 1, maxWidth });
  const scope = copy.scope[listScope(frame.searchQuery, frame.folderLabel, frame.entries)];
  // Unspaced: the count is a sentence, in Japanese too, not a label.
  const count = { ...caption(), letterSpacing: 0, anchorX: 1, maxWidth };
  addText(root, `${scope} · ${describeShown(frame, copy)}`, width - margin, 27, count);
}

/** The portrait stage's library line, which has no room in the header. */
function drawFooter({ frame, root, copy }: SelectDraw, width: number, height: number): void {
  const y = height - PORTRAIT_FOOTER_H / 2;
  addText(root, describeShown(frame, copy), 12, y, display(11, MIST));
  const scope = copy.scope[listScope(frame.searchQuery, frame.folderLabel, frame.entries)];
  addText(root, scope, width - 12, y, { ...caption(DIM, 10), anchorX: 1 });
}

/** How many bars the list shows, and its order when it is not the library's. */
function describeShown(frame: PixiSelectFrame, copy: ScreenText): string {
  const { sort } = frame.playOptions;
  const count = copy.shown(frame.entries.length, frame.totalCharts);
  return sort === 'OFF' ? count : `${count} · ${copy.sorted[sort]}`;
}

/** The search box; the host lays its text field over the text while the player types. */
function drawSearch({ frame, root, touch, accent }: SelectDraw, plan: SelectPlan, copy: ScreenText): void {
  const { search: box, searchTextX, portrait } = plan;
  const middle = box.y + box.h / 2;
  addText(root, 'SEARCH', box.x + 12, middle, caption(accent, portrait ? 10 : 9));
  if (!frame.searchEditing) {
    addText(root, frame.searchQuery || copy.searchPlaceholder, box.x + searchTextX + 4, middle, {
      size: portrait ? 11 : 10,
      weight: '300',
      fill: frame.searchQuery ? STAR : DIM,
      maxWidth: box.w - searchTextX - 20,
    });
  }
  touch.watch('search', box, AZURE);
  // Both start the search. The host finds the box by this action and lays its field over the last one: the text's.
  const { activateSearch } = frame.actions;
  addHitArea(box.x, box.y, searchTextX, box.h, 'text', activateSearch);
  addHitArea(box.x + searchTextX, box.y, box.w - searchTextX, box.h, 'text', activateSearch);
}
