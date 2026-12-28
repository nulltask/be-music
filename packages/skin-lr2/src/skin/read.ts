import { dirname } from '@be-music/shared-utils/core';
import { readLR2FileBytes } from '../file-lookup.ts';
import type { LR2SkinFileEntry } from '../file-lookup.ts';
import {
  listLR2PatternFiles,
  listLR2PatternFolder,
  searchOnce,
  normalizeLR2Path,
  resolveLR2IncludePath,
} from '../assets.ts';
import { decodeText, parseRows } from '../csv.ts';
import {
  appendDestinationKeyframe,
  clampColorByte,
  parseBarBodyKind,
  parseBarGraphMuki,
  parseNowComboAlignment,
  parseNumberAlignment,
  parseSliderMuki,
  parseSource,
  parseTextAlignment,
  toNumber,
} from './fields.ts';
import { readBeatorajaChartCommand } from './beatoraja-charts.ts';
import { readBeatorajaCommand } from './beatoraja-commands.ts';
import { parseBeatorajaDigitColumns, parseBeatorajaGauge } from './beatoraja-dialect.ts';
import { indexedSlot } from './parse-context.ts';
import type {
  BarBodySourceEntry,
  DigitsSourceEntry,
  IndexedSlot,
  ParseContext,
  PerJudgeRegion,
  SourceRect,
} from './parse-context.ts';
import { LR2_OP } from '../ids/ops.ts';
import type { LR2DestinationRect, LR2Skin } from './types.ts';

interface ConditionalFrame {
  active: boolean;
  anyMatched: boolean;
}

const NOTE_COMMANDS: Record<string, keyof LR2Skin['notes']> = {
  '#SRC_NOTE': 'note',
  '#SRC_LN_START': 'lnstart',
  '#SRC_LN_END': 'lnend',
  '#SRC_LN_BODY': 'lnbody',
  '#SRC_MINE': 'mine',
  // The notes of a lane the auto scratch plays by itself.
  '#SRC_AUTO_NOTE': 'autonote',
  '#SRC_AUTO_LN_START': 'autolnstart',
  '#SRC_AUTO_LN_END': 'autolnend',
  '#SRC_AUTO_LN_BODY': 'autolnbody',
  '#SRC_AUTO_MINE': 'automine',
  // KaleidBeat's extension. Their DST is the lane's, from `#DST_NOTE`.
  '#SRC_CN_START': 'cnstart',
  '#SRC_CN_BODY': 'cnbody',
  '#SRC_CN_END': 'cnend',
  '#SRC_HCN_START': 'hcnstart',
  '#SRC_HCN_BODY': 'hcnbody',
  '#SRC_HCN_END': 'hcnend',
  '#SRC_HLN_START': 'hlnstart',
  '#SRC_HLN_BODY': 'hlnbody',
  '#SRC_HLN_END': 'hlnend',
  '#SRC_LN_BODY_ACTIVE': 'lnbodyactive',
  '#SRC_LN_BODY_INACTIVE': 'lnbodyinactive',
  '#SRC_CN_BODY_ACTIVE': 'cnbodyactive',
  '#SRC_CN_BODY_INACTIVE': 'cnbodyinactive',
  '#SRC_HCN_BODY_ACTIVE': 'hcnbodyactive',
  '#SRC_HCN_BODY_INACTIVE': 'hcnbodyinactive',
  '#SRC_HCN_REACTIVE': 'hcnreactive',
  '#SRC_HCN_DAMAGE': 'hcndamage',
  '#SRC_HLN_BODY_ACTIVE': 'hlnbodyactive',
  '#SRC_HLN_BODY_INACTIVE': 'hlnbodyinactive',
  '#SRC_HLN_REACTIVE': 'hlnreactive',
  '#SRC_HLN_DAMAGE': 'hlndamage',
  '#SRC_POTION': 'potion',
};

/**
 * Commands only beatoraja's reader of LR2 skins knows. A skin that uses one was written for beatoraja, which reads some
 * shared columns in its own way (see `applyBeatorajaDialect`).
 */
const BEATORAJA_COMMANDS: ReadonlySet<string> = new Set([
  '#STRETCH',
  '#IMAGESET',
  '#SRC_IMAGESET',
  '#CUSTOMOFFSET',
  '#CUSTOMOPTION_ADDITION_SETTING',
  '#SRC_SLIDER_REFNUMBER',
  '#SRC_BARGRAPH_REFNUMBER',
  '#SRC_NOTECHART_1P',
  '#SRC_NOTECHART',
  '#SRC_BPMCHART',
  '#SRC_TIMING_1P',
  '#SRC_TIMINGCHART_1P',
  '#SRC_HIDDEN',
  '#SRC_LIFT',
  '#SRC_GROOVEGAUGE_EX',
  '#SRC_NOWJUDGE_3P',
  '#SRC_NOWCOMBO_3P',
  '#SRC_BAR_LABEL',
  '#SRC_BAR_TROPHY',
  '#SRC_BAR_GRAPH',
  '#DST_NOTE2',
  '#DST_NOTE_EXPANSION_RATE',
  '#DST_PM_CHARA_1P',
  '#DST_PM_CHARA_2P',
  '#DST_PM_CHARA_ANIMATION',
  '#SRC_PM_CHARA_IMAGE',
  '#JUDGETIMER',
  '#FINISHMARGIN',
]);

/**
 * Reads one file of a skin into `context`, following its `#INCLUDE`s. `including` holds the files being read right now,
 * so that a file which includes itself ends; LR2 reads a file again each time a skin includes it.
 */
export function readLR2Path(
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  path: string,
  context: ParseContext,
  including: ReadonlySet<string> = new Set(),
): void {
  if (including.has(path)) {
    return;
  }
  // `.lr2skin` / `.csv` files are CSV text, never audio, so their bytes are always at hand here.
  const bytes = readLR2FileBytes(sourceFiles.get(path));
  if (!bytes) {
    return;
  }
  const files: ReadonlySet<string> = new Set([...including, path]);

  const ifStack: ConditionalFrame[] = [];
  // Only the innermost block counts in LR2 (OpenLR2 `ReadSkin`), and beatoraja knows no other. Skins lean on it: they set
  // one `#IF` after another without an `#ENDIF`, so a later one holds where an earlier one did not.
  const isActive = (): boolean => ifStack.at(-1)?.active ?? true;

  for (const row of parseRows(decodeText(bytes))) {
    const command = row[0]?.toUpperCase();
    if (!command) {
      continue;
    }
    if (BEATORAJA_COMMANDS.has(command)) {
      context.dialect = 'beatoraja';
    }

    if (command === '#IF') {
      const matched = evaluateOps(row.slice(1), context);
      ifStack.push({ active: matched, anyMatched: matched });
      continue;
    }
    if (command === '#ELSEIF') {
      const top = ifStack.at(-1);
      if (!top) {
        continue;
      }
      if (top.anyMatched) {
        top.active = false;
      } else {
        const matched = evaluateOps(row.slice(1), context);
        top.active = matched;
        top.anyMatched = matched;
      }
      continue;
    }
    if (command === '#ELSE') {
      const top = ifStack.at(-1);
      if (!top) {
        continue;
      }
      top.active = !top.anyMatched;
      top.anyMatched = true;
      continue;
    }
    if (command === '#ENDIF') {
      ifStack.pop();
      continue;
    }

    if (!isActive()) {
      continue;
    }

    if (command === '#ENDOFHEADER') {
      continue;
    }
    if (command === '#CUSTOMOPTION') {
      registerCustomOption(context, row);
      continue;
    }
    if (command === '#CUSTOMFILE' || command === '#CUSTOMFOLDER') {
      registerCustomFile(context, sourceFiles, dirname(path), row);
      continue;
    }
    // Each reader handles its own commands and reports whether it did; any other command is ignored.
    if (context.dialect === 'beatoraja') {
      const expandPath = (rawPath: string): string => expandCustomFile(context, sourceFiles, dirname(path), rawPath);
      if (readBeatorajaCommand(context, command, row, expandPath)) continue;
      if (readBeatorajaChartCommand(context, command, row)) continue;
    }
    if (readHeaderCommand(sourceFiles, path, context, files, command, row)) continue;
    if (readImageCommand(context, command, row)) continue;
    if (readWidgetCommand(context, command, row)) continue;
    if (readBeatorajaChartCommand(context, command, row)) continue;
    readSelectBarCommand(context, command, row);
  }
}

/** Header and setting commands: the skin's name and size, its images and fonts, timings, flip flags and `#INCLUDE`. */
function readHeaderCommand(
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  path: string,
  context: ParseContext,
  files: ReadonlySet<string>,
  command: string,
  row: string[],
): boolean {
  // OpenLR2 and beatoraja read the screen's size from the skin file alone, never from a file it includes: Colorbleed's
  // included `select.csv` names UHD for a skin laid out in HD.
  const isSkinFile = files.size === 1;
  if (command === '#INFORMATION') {
    context.name = row[2] || context.name;
    // OpenLR2 takes the screen's size from the 6th and 7th columns when both are given, at least 640 × 480.
    const width = Math.trunc(toNumber(row[6], 0));
    const height = Math.trunc(toNumber(row[7], 0));
    if (isSkinFile && width !== 0 && height !== 0) {
      context.width = Math.max(width, 640);
      context.height = Math.max(height, 480);
      context.explicitResolution = true;
    }
  } else if (command === '#RESOLUTION') {
    // beatoraja's LR2 dialect uses 0=SD, 1=HD, 2=FHD, 3=UHD. Also retain the explicit width,height form.
    const indexedSizes = [
      [640, 480],
      [1280, 720],
      [1920, 1080],
      [3840, 2160],
    ] as const;
    const index = Number(row[1]);
    const indexed = row[1]?.trim() && !row[2]?.trim() && Number.isInteger(index) ? indexedSizes[index] : undefined;
    const width = indexed?.[0] ?? toNumber(row[1], 0);
    const height = indexed?.[1] ?? toNumber(row[2], 0);
    if (isSkinFile && width > 0 && height > 0) {
      context.width = width;
      context.height = height;
      context.explicitResolution = true;
    }
  } else if (command.startsWith('#IMAGE') && command !== '#IMAGESET') {
    // LR2 compares only the command's first letters, and skins rely on it: `#IMAGEdummy,...` takes an image slot without
    // naming a picture.
    context.imagePaths.push(
      command === '#IMAGE' ? expandCustomFile(context, sourceFiles, dirname(path), row[1] ?? '') : 'CONTINUE',
    );
  } else if (command === '#HELPFILE') {
    if (context.helpFiles.length < 10) context.helpFiles.push(row[1] ?? '');
  } else if (command === '#LR2FONT') {
    // `#LR2FONT,relativePath[,1=force-bitmap]` is the **bitmap
    // font** registry. It's indexed independently from the
    // `#FONT` system-font registry — both share the `font` field
    // in `#SRC_TEXT` but each array is keyed by its own per-kind
    // position. So a CSV like:
    // ```
    // #FONT,18,...        ← system slot 0
    // #FONT,42,...        ← system slot 1
    // #LR2FONT,barfnt     ← bitmap slot 0
    // #LR2FONT,titlefont  ← bitmap slot 1
    // ```
    // pairs the system fallback at index N with the bitmap at
    // index N. `#SRC_TEXT,..., font=N, ...` first looks up
    // bitmap[N]; on miss it falls back to system[N] for the
    // size + face hint. This per-kind indexing is what LR2 the
    // application does and is required by the LR2 default
    // theme — its `select.csv` uses `font=4` for the PLAY
    // OPTION text expecting `#LR2FONT[4]` (= optionfont) to
    // render the value, not the 5th global declaration.
    const expanded = expandCustomFile(context, sourceFiles, dirname(path), row[1] ?? '');
    // Resolve against the actual dropped tree, including DXA entries flattened by the theme loader.
    // Standalone distributions can omit the LR2files/Theme prefix used by their CSV declarations.
    context.lr2FontPaths.push(
      expanded && expanded.toUpperCase() !== 'CONTINUE'
        ? (resolveLR2IncludePath(sourceFiles, dirname(path), expanded) ?? expanded)
        : expanded,
    );
  } else if (command === '#FONT') {
    // `#FONT,size,thickness,type,name` — system-font fallback registry. See the `#LR2FONT` block above for the per-kind
    // indexing rationale. LR2 ignores the name and uses the user's SET UP option. The thickness is 0-9; types 1 and 3
    // draw an edge.
    const thickness = Math.trunc(toNumber(row[2], 0));
    const type = Math.trunc(toNumber(row[3], 0));
    context.systemFonts.push({
      size: Math.max(1, Math.trunc(toNumber(row[1], 12))),
      weight: thickness >= 1 && thickness <= 9 ? thickness * 100 : undefined,
      edged: type === 1 || type === 3,
    });
  } else if (command === '#TRANSCOLOR' || command === '#TRANSCLOLR' || command === '#TRANSCLOLOR') {
    const r = clampColorByte(toNumber(row[1], 0));
    const g = clampColorByte(toNumber(row[2], 0));
    const b = clampColorByte(toNumber(row[3], 0));
    context.transparentColor = { r, g, b };
  } else if (
    command === '#SCENETIME' ||
    command === '#STARTINPUT' ||
    command === '#FADEOUT' ||
    command === '#CLOSE' ||
    command === '#LOADSTART' ||
    command === '#LOADEND' ||
    command === '#PLAYSTART' ||
    command === '#SKIP'
  ) {
    // Scene-timing directives — single ms argument. The renderer anchors timer 1/2/3/40/41 off these offsets.
    const ms = Math.max(0, Math.trunc(toNumber(row[1], 0)));
    switch (command) {
      case '#SCENETIME':
        context.timing.sceneTime = ms;
        break;
      case '#STARTINPUT':
        context.timing.startInput = ms;
        if (row[2]) context.timing.startInputRank = Math.max(0, Math.trunc(toNumber(row[2], 0)));
        if (row[3]) context.timing.startInputUpdate = Math.max(0, Math.trunc(toNumber(row[3], 0)));
        break;
      case '#FADEOUT':
        context.timing.fadeOut = ms;
        break;
      case '#CLOSE':
      case '#SKIP':
        // LR2 reads `#SKIP` into the same value.
        context.timing.close = ms;
        break;
      case '#LOADSTART':
        context.timing.loadStart = ms;
        break;
      case '#LOADEND':
        context.timing.loadEnd = ms;
        break;
      case '#PLAYSTART':
        context.timing.playStart = ms;
        break;
    }
  } else if (command === '#SETOPTION') {
    // `#SETOPTION,op,value` turns an op on or off for the rest of the skin and for its scene.
    const op = Math.trunc(toNumber(row[1], 0));
    if (op > 0 && op < 1000) {
      context.ownOps.add(op);
      if (toNumber(row[2], 0) !== 0) {
        context.trueOps.add(op);
      } else {
        context.trueOps.delete(op);
      }
    }
  } else if (command === '#SCRATCHSIDE') {
    // `#SCRATCHSIDE,1P,2P` — 1 when that side's scratch lane stands on the right.
    context.scratchFlip.scratchSide1P = toNumber(row[1], 0) === 1 ? 1 : 0;
    context.scratchFlip.scratchSide2P = toNumber(row[2], 0) === 1 ? 1 : 0;
  } else if (command === '#FLIPSIDE') {
    // Applied once the whole skin is read (`applyFlipSide`). LR2 heeds the skin file's own alone, not an included one's.
    if (files.size === 1) context.scratchFlip.flipSide = true;
  } else if (command === '#FLIPRESULT' || command === '#DISABLEFLIP') {
    // The last of the two decides, and they set the ops a skin's own `#IF` can read.
    const flip = command === '#FLIPRESULT';
    context.scratchFlip.flipResult = flip;
    context.ownOps.add(LR2_OP.RESULT_FLIP_OFF).add(LR2_OP.RESULT_FLIP_ON);
    context.trueOps.delete(flip ? LR2_OP.RESULT_FLIP_OFF : LR2_OP.RESULT_FLIP_ON);
    context.trueOps.add(flip ? LR2_OP.RESULT_FLIP_ON : LR2_OP.RESULT_FLIP_OFF);
  } else if (command === '#NOBGA') {
    context.noBGA = true;
  } else if (command === '#RELOADBANNER') {
    // Banner reloads on cursor move (BACKBMP / BANNER refresh). We always reload anyway, so this just records the
    // intent.
    context.scratchFlip.reloadBanner = true;
  } else if (command === '#INCLUDE') {
    // `#INCLUDE` honors `#CUSTOMFILE` substitutions the same way `#IMAGE` / `#LR2FONT` do: LITONE4's select skin picks
    // its whole layout through `#INCLUDE,...¥Select¥csv¥*.csv`.
    const includePath = resolveLR2IncludePath(
      sourceFiles,
      dirname(path),
      expandCustomFile(context, sourceFiles, dirname(path), row[1] ?? ''),
    );
    if (includePath) {
      readLR2Path(sourceFiles, includePath, context, files);
    }
  } else {
    return false;
  }
  return true;
}

/** Images, judgments, numbers, the gauge, combo, judge lines, lines and the BGA. */
function readImageCommand(context: ParseContext, command: string, row: string[]): boolean {
  if (command === '#SRC_IMAGE') {
    context.imageSources.push(parseSource(row));
    context.imageDstGroups.push([]);
  } else if (command === '#DST_IMAGE') {
    const group = context.imageDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (/^#SRC_NOWJUDGE_[123]P$/.test(command)) {
    // #SRC_NOWJUDGE_*,index,gr,x,y,w,h,divx,divy,cycle,timer,noshift
    setSlotSource(context.nowJudges[judgeRegionOf(command)], row, JUDGE_SLOT_COUNT, {
      source: parseSource(row),
      noShift: toNumber(row[11], 0) !== 0,
    });
  } else if (/^#DST_NOWJUDGE_[123]P$/.test(command)) {
    addSlotDestination(context, context.nowJudges[judgeRegionOf(command)], row, JUDGE_SLOT_COUNT);
  } else if (command === '#SRC_NUMBER') {
    context.numberSources.push({
      ...parseDigitsSource(row, parseNumberAlignment),
      num: toNumber(row[11], 0),
    });
    context.numberDstGroups.push([]);
  } else if (command === '#DST_NUMBER') {
    const group = context.numberDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_GROOVEGAUGE' || command === '#SRC_GROOVEGAUGE_EX') {
    const source = parseSource(row);
    const ex = command === '#SRC_GROOVEGAUGE_EX';
    context.beatorajaGauges.push(parseBeatorajaGauge(row, source, ex));
    // LR2 keeps one gauge per player, and does not know the `_EX` form.
    if (!ex) {
      setSlotSource(context.grooveGauges, row, 2, {
        source,
        addX: toNumber(row[11], 0),
        addY: toNumber(row[12], 0),
      });
    }
  } else if (command === '#DST_GROOVEGAUGE') {
    const gauge = context.beatorajaGauges.at(-1);
    if (gauge) appendDestinationKeyframe(gauge.destinations, row, context);
    addSlotDestination(context, context.grooveGauges, row, 2);
  } else if (/^#SRC_NOWCOMBO_[123]P$/.test(command)) {
    // #SRC_NOWCOMBO_*,index,gr,x,y,w,h,divx,divy,cycle,timer,(null),align,keta
    setSlotSource(
      context.nowCombos[judgeRegionOf(command)],
      row,
      JUDGE_SLOT_COUNT,
      parseDigitsSource(row, parseNowComboAlignment),
    );
  } else if (/^#DST_NOWCOMBO_[123]P$/.test(command)) {
    addSlotDestination(context, context.nowCombos[judgeRegionOf(command)], row, JUDGE_SLOT_COUNT);
  } else if (command === '#SRC_JUDGELINE') {
    // #SRC_JUDGELINE,index,gr,x,y,w,h,divx,divy,cycle,timer,op1,op2,op3
    setSlotSource(context.judgeLines, row, 2, parseSource(row));
  } else if (command === '#DST_JUDGELINE') {
    addSlotDestination(context, context.judgeLines, row, 2);
  } else if (command === '#SRC_LINE') {
    // #SRC_LINE,index,gr,x,y,w,h,divx,divy,cycle,timer,op1,op2,op3
    setSlotSource(context.measureLines, row, 2, parseSource(row));
  } else if (command === '#DST_LINE') {
    addSlotDestination(context, context.measureLines, row, 2);
  } else if (command === '#SRC_BGA') {
    // #SRC_BGA,(NULL),(NULL),…(unused),nobase,nolayer,nopoor Columns 11/12/13 are the per-DST suppression flags;
    // everything before them is a placeholder kept for SRC-row format symmetry.
    context.bgaSources.push({
      noBase: toNumber(row[11], 0) === 1,
      noLayer: toNumber(row[12], 0) === 1,
      noPoor: toNumber(row[13], 0) === 1,
    });
    context.bgaDstGroups.push([]);
  } else if (command === '#DST_BGA') {
    const group = context.bgaDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else {
    return false;
  }
  return true;
}

/** Text, bar graphs, sliders, charts, buttons, the readme, and the note sprites and lanes. */
function readWidgetCommand(context: ParseContext, command: string, row: string[]): boolean {
  if (command === '#SRC_TEXT') {
    // #SRC_TEXT,(NULL),font,st,align,edit,panel
    context.textSources.push({
      font: Math.max(0, Math.trunc(toNumber(row[2], 0))),
      st: Math.max(0, Math.trunc(toNumber(row[3], 0))),
      alignment: parseTextAlignment(row[4]),
      edit: Math.max(0, Math.trunc(toNumber(row[5], 0))),
      // `panel` may legitimately be negative (-1 = "only when no panel open") so we keep the sign.
      panel: Math.trunc(toNumber(row[6], 0)),
    });
    context.textDstGroups.push([]);
  } else if (command === '#DST_TEXT') {
    const group = context.textDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_BARGRAPH') {
    // #SRC_BARGRAPH,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,type,muki
    context.bargraphSources.push({
      source: parseSource(row),
      type: Math.max(0, Math.trunc(toNumber(row[11], 0))),
      muki: parseBarGraphMuki(row[12]),
    });
    context.bargraphDstGroups.push([]);
  } else if (command === '#DST_BARGRAPH') {
    const group = context.bargraphDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_SLIDER') {
    // #SRC_SLIDER,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,muki,range,type,disable
    context.sliderSources.push({
      source: parseSource(row),
      muki: parseSliderMuki(row[11]),
      range: Math.max(0, Math.trunc(toNumber(row[12], 0))),
      type: Math.max(0, Math.trunc(toNumber(row[13], 0))),
      disabled: Math.trunc(toNumber(row[14], 0)) !== 0,
    });
    context.sliderDstGroups.push([]);
  } else if (command === '#DST_SLIDER') {
    const group = context.sliderDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_GAUGECHART_1P' || command === '#SRC_GAUGECHART_2P') {
    // #SRC_GAUGECHART_*,index,gr,x,y,w,h,divx,divy,cycle,timer,field_w,field_h,start,end
    setSlotSource(context.gaugeCharts[playerOf(command)], row, 2, parseChartSource(row));
  } else if (command === '#DST_GAUGECHART_1P' || command === '#DST_GAUGECHART_2P') {
    addSlotDestination(context, context.gaugeCharts[playerOf(command)], row, 2);
  } else if (command === '#SRC_SCORECHART') {
    // Same layout as `#SRC_GAUGECHART_*` minus the side dimension (the spec uses `index` for current/best/target
    // instead).
    setSlotSource(context.scoreCharts, row, 3, parseChartSource(row));
  } else if (command === '#DST_SCORECHART') {
    addSlotDestination(context, context.scoreCharts, row, 3);
  } else if (command === '#SRC_BUTTON') {
    // #SRC_BUTTON,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,type,click,panel,plusonly(,length) `plusonly` is optional in
    // the LR2 spec: a missing column is 0, both directions. `length` is beatoraja's.
    context.buttonSources.push({
      source: parseSource(row),
      type: Math.max(0, Math.trunc(toNumber(row[11], 0))),
      click: Math.max(0, Math.trunc(toNumber(row[12], 0))),
      panel: Math.trunc(toNumber(row[13], 0)),
      plusOnly: Math.trunc(toNumber(row[14], 0)),
      length: Math.max(0, Math.trunc(toNumber(row[15], 0))),
    });
    context.buttonDstGroups.push([]);
  } else if (command === '#DST_BUTTON') {
    const group = context.buttonDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_ONMOUSE') {
    // #SRC_ONMOUSE,(NULL),gr,x,y,w,h,divx,divy,cycle,timer,panel,x2,y2,w2,h2
    context.onMouseSources.push({
      source: parseSource(row),
      panel: Math.trunc(toNumber(row[11], 0)),
      hitOffsetX: Math.trunc(toNumber(row[12], 0)),
      hitOffsetY: Math.trunc(toNumber(row[13], 0)),
      hitWidth: Math.trunc(toNumber(row[14], 0)),
      hitHeight: Math.trunc(toNumber(row[15], 0)),
    });
    context.onMouseDstGroups.push([]);
  } else if (command === '#DST_ONMOUSE') {
    const group = context.onMouseDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_README') {
    // #SRC_README,index,font,(NULL),(NULL),kankaku
    setSlotSource(context.readmes, row, 2, {
      font: Math.max(0, Math.trunc(toNumber(row[2], 0))),
      lineSpacing: Math.max(0, Math.trunc(toNumber(row[5], 0))),
    });
  } else if (command === '#DST_README') {
    addSlotDestination(context, context.readmes, row, 2);
  } else if (command in NOTE_COMMANDS) {
    const kind = NOTE_COMMANDS[command]!;
    const lane = toNumber(row[1], 0);
    const sources = context.noteSources.get(kind) ?? [];
    sources[lane] = parseSource(row);
    context.noteSources.set(kind, sources);
  } else if (command === '#DST_NOTE') {
    // LR2 places a lane's notes by the first row.
    const lane = Math.trunc(toNumber(row[1], 0));
    if (lane >= 0 && context.laneRects[lane] === undefined) {
      const group: LR2DestinationRect[] = [];
      appendDestinationKeyframe(group, row, context);
      const rect = group[0]!;
      // beatoraja reads the offsets of the notes from the first lane it places.
      const placed = context.laneRects.find((other) => other !== undefined);
      if (placed?.offsets !== undefined) rect.offsets = placed.offsets;
      context.laneRects[lane] = rect;
      context.noteDeclarationOrder ??= context.destinationOrders.get(group);
    }
  } else if (command === '#DST_POTION') {
    // KaleidBeat's potion: drawn in the lane `#DST_NOTE` places, as every note part is.
  } else {
    return false;
  }
  return true;
}

/** The select screen's mouse cursor and its song bar: flash, rival, lamps, body, title, level and rank. */
function readSelectBarCommand(context: ParseContext, command: string, row: string[]): boolean {
  if (command === '#SRC_MOUSECURSOR') {
    // #SRC_MOUSECURSOR,(NULL),gr,x,y,w,h,divx,divy,cycle,timer
    context.mouseCursorSources.push(parseSource(row));
    context.mouseCursorDstGroups.push([]);
  } else if (command === '#DST_MOUSECURSOR') {
    const group = context.mouseCursorDstGroups.at(-1);
    if (group) {
      appendDestinationKeyframe(group, row, context);
    }
  } else if (command === '#SRC_BAR_FLASH') {
    // The focused-bar pulse / glow overlay; DST coordinates are relative to the focused bar's `BAR_BODY_ON` rect.
    context.barFlash.source = parseSource(row);
  } else if (command === '#DST_BAR_FLASH') {
    appendDestinationKeyframe(context.barFlash.destinations, row, context);
  } else if (command === '#SRC_BAR_RIVAL') {
    // #SRC_BAR_RIVAL,index,gr,x,y,w,h,divx,divy,cycle,timer index 0=WIN / 1=LOSE / 2=DRAW / 3=NOT PLAYED
    setSlotSource(context.barRivals, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_RIVAL') {
    addSlotDestination(context, context.barRivals, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_MY_LAMP') {
    setSlotSource(context.barMyLamps, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_MY_LAMP') {
    addSlotDestination(context, context.barMyLamps, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_RIVAL_LAMP') {
    setSlotSource(context.barRivalLamps, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_RIVAL_LAMP') {
    addSlotDestination(context, context.barRivalLamps, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_LABEL') {
    // #SRC_BAR_LABEL,index,gr,x,y,w,h,divx,divy,cycle,timer index 0=LN / 1=#RANDOM / 2=mines / 3=CN / 4=HCN
    setSlotSource(context.barLabels, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_LABEL') {
    addSlotDestination(context, context.barLabels, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_TROPHY') {
    // #SRC_BAR_TROPHY,index,gr,x,y,w,h,divx,divy,cycle,timer index 0=bronze / 1=silver / 2=gold
    setSlotSource(context.barTrophies, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_TROPHY') {
    addSlotDestination(context, context.barTrophies, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_GRAPH') {
    // #SRC_BAR_GRAPH,type,gr,x,y,w,h,divx,divy,cycle,timer type 0=clear lamps, anything else=ranks
    const distribution = Math.trunc(toNumber(row[1], 0)) === 0 ? 'lamp' : 'rank';
    context.barGraph.source = { source: parseSource(row), distribution };
  } else if (command === '#DST_BAR_GRAPH') {
    appendDestinationKeyframe(context.barGraph.destinations, row, context);
  } else if (command === '#SRC_BAR_BODY') {
    // #SRC_BAR_BODY,kind,gr,x,y,w,h,divx,divy,cycle,timer
    const kind = parseBarBodyKind(row[1]);
    if (kind) {
      // Last definition for a given kind wins, mirroring LR2's "later #IF branch overrides earlier" convention.
      const existingIndex = context.barBodySources.findIndex((entry) => entry.kind === kind);
      const entry: BarBodySourceEntry = { kind, source: parseSource(row) };
      if (existingIndex >= 0) {
        context.barBodySources[existingIndex] = entry;
      } else {
        context.barBodySources.push(entry);
      }
    }
  } else if (command === '#DST_BAR_BODY_OFF') {
    const slot = Math.max(0, Math.trunc(toNumber(row[1], 0)));
    const group = context.barBodyOffDstGroups[slot] ?? [];
    appendDestinationKeyframe(group, row, context);
    context.barBodyOffDstGroups[slot] = group;
  } else if (command === '#DST_BAR_BODY_ON') {
    const slot = Math.max(0, Math.trunc(toNumber(row[1], 0)));
    const group = context.barBodyOnDstGroups[slot] ?? [];
    appendDestinationKeyframe(group, row, context);
    context.barBodyOnDstGroups[slot] = group;
  } else if (command === '#BAR_CENTER') {
    context.barCenter = Math.max(0, Math.trunc(toNumber(row[1], 0)));
  } else if (command === '#BAR_AVAILABLE') {
    // #BAR_AVAILABLE,from,to
    context.barAvailable = {
      from: Math.max(0, Math.trunc(toNumber(row[1], 0))),
      to: Math.max(0, Math.trunc(toNumber(row[2], 0))),
    };
  } else if (command === '#SRC_BAR_TITLE') {
    // #SRC_BAR_TITLE,index,font,(NULL),align index 0 = a title / 1 = the title of a newly added chart /
    // 2-10 = beatoraja's kinds of bar
    setSlotSource(context.barTitles, row, BAR_PART_COUNT, {
      font: Math.max(0, Math.trunc(toNumber(row[2], 0))),
      alignment: parseTextAlignment(row[4]),
    });
  } else if (command === '#DST_BAR_TITLE') {
    addSlotDestination(context, context.barTitles, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_LEVEL') {
    // #SRC_BAR_LEVEL,index,gr,x,y,w,h,divx,divy,cycle,timer,(null),align,keta
    setSlotSource(context.barLevels, row, BAR_PART_COUNT, parseDigitsSource(row, parseNumberAlignment));
  } else if (command === '#DST_BAR_LEVEL') {
    addSlotDestination(context, context.barLevels, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_LAMP') {
    // #SRC_BAR_LAMP,index,gr,x,y,w,h,divx,divy,cycle,timer
    setSlotSource(context.barLamps, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_LAMP') {
    addSlotDestination(context, context.barLamps, row, BAR_PART_COUNT);
  } else if (command === '#SRC_BAR_RANK') {
    // #SRC_BAR_RANK,index,gr,x,y,w,h,divx,divy,cycle,timer
    setSlotSource(context.barRanks, row, BAR_PART_COUNT, parseSource(row));
  } else if (command === '#DST_BAR_RANK') {
    addSlotDestination(context, context.barRanks, row, BAR_PART_COUNT);
  } else {
    return false;
  }
  return true;
}

/**
 * `#CUSTOMOPTION,name,op,label,...`: choice `n` holds op `op + n`. The player's pick holds, or the first choice when
 * nothing is picked or the pick is not among them (LR2 checks the saved op the same way).
 */
function registerCustomOption(context: ParseContext, row: string[]): void {
  const name = (row[1] ?? '').trim();
  const defaultOp = toNumber(row[2], 0);
  const labels = row.slice(3).filter((value) => value.length > 0);
  if (!name || defaultOp <= 0 || labels.length === 0) {
    return;
  }
  const picked = context.config.options?.[name];
  const op = picked !== undefined && picked >= defaultOp && picked < defaultOp + labels.length ? picked : defaultOp;
  context.customOptions.push({ name, defaultOp, numChoices: labels.length, labels, op });
  context.trueOps.add(op);
}

/** What a `#CUSTOMFILE` holds, as the player's pick or as the skin's default, for another file at each screen start. */
export const LR2_RANDOM_FILE = 'RANDOM';

/** `#CUSTOMFILE,name,pattern,default` and `#CUSTOMFOLDER`, which stands for a folder inside a longer path. */
function registerCustomFile(
  context: ParseContext,
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  baseDirectory: string,
  row: string[],
): void {
  const name = (row[1] ?? '').trim();
  const declared = normalizeLR2Path((row[2] ?? '').trim());
  const pattern = dropPatternTag(declared);
  const value = (row[3] ?? '').trim();
  if (!name || !pattern || !value) {
    return;
  }
  const files = pattern.endsWith('*')
    ? listLR2PatternFolder(sourceFiles, pattern)
    : listLR2PatternFiles(sourceFiles, pattern);
  const named = (wanted: string | undefined) => (wanted === undefined ? undefined : findCustomFile(files, wanted));
  // LR2 lists no choice of a `#CUSTOMFOLDER` for the player.
  const choices = row[0]?.trim().toUpperCase() === '#CUSTOMFOLDER' ? [] : files.map((file) => file.value);
  const picked = choices.length > 0 ? context.config.files?.[name] : undefined;
  // A pick that is gone falls back to the skin's default, as in LR2.
  const wanted = picked === LR2_RANDOM_FILE || named(picked) !== undefined ? picked! : value;
  const random = choices.length > 0 && wanted.toUpperCase() === LR2_RANDOM_FILE && named(wanted) === undefined;
  // A default that is not among the choices (a renamed file) shows nothing in LR2 until the player picks one. Be-Music
  // takes the first.
  const choice = random ? files[context.pickRandomFile(name, choices)] : (named(wanted) ?? files[0]);
  if (choice !== undefined) {
    context.customFiles.push({ name, path: choice.path, choices, value: choice.value, random });
    context.customFileEntries.push({ pattern: declared.toLowerCase(), ...choice });
    return;
  }
  const expanded = pattern.replaceAll('*', value);
  const path = resolveLR2IncludePath(sourceFiles, baseDirectory, expanded) ?? resolveFolder(sourceFiles, expanded);
  if (path !== undefined) {
    context.customFiles.push({ name, path, choices, value, random: false });
    context.customFileEntries.push({ pattern: declared.toLowerCase(), value, path });
  }
}

/** The file or folder `wanted` names, with or without its extension: LR2 names a file up to its first `.`. */
function findCustomFile<T extends { readonly value: string }>(files: readonly T[], wanted: string): T | undefined {
  const lower = wanted.toLowerCase();
  return (
    files.find((file) => file.value.toLowerCase() === lower) ??
    files.find((file) => file.value.toLowerCase().replace(/\.[^.]*$/u, '') === lower)
  );
}

/** The folder in the dropped tree that a path written from LR2's own folder names, or `undefined` when it has no file. */
function resolveFolder(files: ReadonlyMap<string, LR2SkinFileEntry>, path: string): string | undefined {
  return searchOnce(files, `resolve:${path}`, () => searchFolder(files, path));
}

function searchFolder(files: ReadonlyMap<string, LR2SkinFileEntry>, path: string): string | undefined {
  for (let suffix = path.toLowerCase(); suffix; suffix = suffix.slice(suffix.indexOf('/') + 1)) {
    for (const key of files.keys()) {
      const lowerKey = `/${key.toLowerCase()}`;
      const index = lowerKey.indexOf(`/${suffix}/`);
      if (index >= 0) {
        return key.slice(0, index + suffix.length);
      }
    }
    if (!suffix.includes('/')) {
      break;
    }
  }
  return undefined;
}

/**
 * Puts the choice of a `#CUSTOMFILE` into a path that starts with its pattern. LR2 takes the first one that fits and
 * keeps what follows the pattern, so `Note/*` also places `Note/*` + `/long.png`.
 */
function expandCustomFile(
  context: ParseContext,
  sourceFiles: ReadonlyMap<string, LR2SkinFileEntry>,
  baseDirectory: string,
  rawPath: string,
): string {
  const normalized = normalizeLR2Path(rawPath);
  const lower = normalized.toLowerCase();
  const entry = context.customFileEntries.find(({ pattern }) => lower.startsWith(pattern));
  if (!entry || !normalized.includes('*')) {
    return normalized;
  }
  if (lower === entry.pattern) {
    return entry.path;
  }
  const expanded = dropPatternTag(normalized).replaceAll('*', entry.value);
  return resolveLR2IncludePath(sourceFiles, baseDirectory, expanded) ?? expanded;
}

/**
 * A `#CUSTOMFILE` pattern without the `|...|` after its `*`. The text between the bars only tells two patterns over one
 * folder apart (`chara/*|1P|`, `chara/*|2P|`); no Windows file name has a bar, so LR2 finds nothing by such a pattern.
 */
function dropPatternTag(path: string): string {
  return path.replace(/\|.*\|/u, '');
}

/** How many indices LR2 accepts for the parts of a song-select bar; beatoraja reads one more lamp. */
const BAR_PART_COUNT = 11;

/** The judgments of `#SRC_NOWJUDGE_*`: LR2's six (0-5), and the PERFECT of a full gauge beatoraja adds (6). */
const JUDGE_SLOT_COUNT = 7;

/** The place a `#SRC_NOWJUDGE_*` or `#SRC_NOWCOMBO_*` command names: one of the two players, or beatoraja's third. */
function judgeRegionOf(command: string): keyof PerJudgeRegion<unknown> {
  return command.endsWith('_3P') ? '3P' : playerOf(command);
}

/** `#SRC_*,index,gr,x,y,w,h,divx,divy,cycle,timer,num,align,keta`, then beatoraja's `zeropadding,space`. */
function parseDigitsSource(row: string[], parseAlignment: typeof parseNumberAlignment): DigitsSourceEntry {
  return {
    source: parseSource(row),
    alignment: parseAlignment(row[12]),
    padding: Math.max(0, Math.trunc(toNumber(row[13], 0))),
    beatorajaColumns: parseBeatorajaDigitColumns(row),
  };
}

function playerOf(command: string): '1P' | '2P' {
  return command.endsWith('_2P') ? '2P' : '1P';
}

function setSlotSource<T>(slots: IndexedSlot<T>[], row: string[], count: number, source: T): void {
  const slot = indexedSlot(slots, Math.trunc(toNumber(row[1], 0)), count);
  if (slot) {
    slot.source = source;
  }
}

function addSlotDestination<T>(context: ParseContext, slots: IndexedSlot<T>[], row: string[], count: number): void {
  const slot = indexedSlot(slots, Math.trunc(toNumber(row[1], 0)), count);
  if (slot) {
    appendDestinationKeyframe(slot.destinations, row, context);
  }
}

function parseChartSource(row: string[]): {
  source: SourceRect;
  fieldWidth: number;
  fieldHeight: number;
  start: number;
  end: number;
} {
  return {
    source: parseSource(row),
    fieldWidth: Math.max(0, Math.trunc(toNumber(row[11], 0))),
    fieldHeight: Math.max(0, Math.trunc(toNumber(row[12], 0))),
    start: Math.max(0, Math.trunc(toNumber(row[13], 0))),
    end: Math.max(0, Math.trunc(toNumber(row[14], 0))),
  };
}

/**
 * Whether every op of an `#IF` row holds. A blank column and op 0 always do. A row with a negated op never holds in
 * LR2, while beatoraja negates it.
 */
function evaluateOps(
  values: string[],
  context: Pick<ParseContext, 'trueOps' | 'stateConditions' | 'ownOps' | 'dialect'>,
): boolean {
  for (const value of values.slice(0, 9)) {
    const op = toNumber(value, 0);
    if (op === 0) continue;
    if (op < 0 && context.dialect === 'lr2') return false;
    const id = Math.abs(op);
    const held = context.trueOps.has(id);
    if (id < 900 && !context.ownOps.has(id)) context.stateConditions.set(id, held);
    if (held !== op > 0) return false;
  }
  return true;
}
