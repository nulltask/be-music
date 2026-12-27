import readline from 'node:readline';
import {
  appendFreeZoneInputChannels,
  createInputTokenToChannelsMap,
  createLaneBindings,
  resolveLaneDisplayMode,
} from '@be-music/player-engine/lanes';
export { appendFreeZoneInputChannels, createInputTokenToChannelsMap, createLaneBindings, resolveLaneDisplayMode };
export type { LaneBinding, LaneModeOptions } from '@be-music/player-engine/lanes';

interface KittyKeyboardEvent {
  keyCode: number;
  shiftedKeyCode?: number;
  baseKeyCode?: number;
  modifiers: number;
  eventType: number;
}

export interface ResolvedInputTokenEvent {
  tokens: string[];
  repeatTokens: string[];
  releaseTokens: string[];
  protocol: 'legacy' | 'kitty' | 'win32';
  kittyProtocolEvent: boolean;
  /**
   * The key records of a win32-input-mode event, in order. They say that a key is down, not whether it was down before:
   * a held key comes as further key-down records whose repeat count is 1, so the token lists alone take its repeats for
   * presses. Whoever plays the keys has to follow which of them are down.
   */
  win32Keys?: readonly Win32KeyRecord[];
}

/** One key-down or key-up record of win32-input-mode. */
interface Win32KeyRecord {
  /** The physical key. A virtual-key code is not enough: left and right Shift share one, as do both Ctrl and both Alt. */
  keyId: string;
  keyDown: boolean;
  tokens: readonly string[];
}

export interface InputProtocolInspection {
  protocol: 'legacy' | 'kitty' | 'win32';
  detected: boolean;
  tokens: string[];
  repeatTokens: string[];
  releaseTokens: string[];
}

export interface InspectedInputTokenEvent {
  selected: ResolvedInputTokenEvent;
  protocols: {
    legacy: InputProtocolInspection;
    kitty: InputProtocolInspection;
    win32: InputProtocolInspection;
  };
}

const KITTY_KEYBOARD_PROTOCOL_ENABLE_FLAGS = 11;
const KITTY_KEYBOARD_PROTOCOL_ENABLE_SEQUENCE = `\u001b[>${KITTY_KEYBOARD_PROTOCOL_ENABLE_FLAGS}u`;
const KITTY_KEYBOARD_PROTOCOL_DISABLE_SEQUENCE = '\u001b[<u';
const KITTY_MODIFIER_SHIFT_MASK = 1;
const KITTY_MODIFIER_ALT_MASK = 2;
const KITTY_MODIFIER_CTRL_MASK = 4;
/** Caps Lock (64) and Num Lock (128). The protocol reports them with every key while they are on; they chord nothing. */
const KITTY_MODIFIER_LOCK_MASK = 64 | 128;
const KITTY_EVENT_TYPE_REPEAT = 2;
const KITTY_EVENT_TYPE_RELEASE = 3;
const KITTY_LEFT_SHIFT_KEY_CODES = new Set([57_441, 441]);
const KITTY_RIGHT_SHIFT_KEY_CODES = new Set([57_447, 447]);
const KITTY_LEFT_CTRL_KEY_CODES = new Set([57_442, 442]);
const KITTY_RIGHT_CTRL_KEY_CODES = new Set([57_448, 448]);
const KITTY_LEFT_ALT_KEY_CODES = new Set([57_443, 443]);
const KITTY_RIGHT_ALT_KEY_CODES = new Set([57_449, 449]);
const WIN32_INPUT_MODE_ENABLE_SEQUENCE = '\u001b[?9001h';
const WIN32_INPUT_MODE_DISABLE_SEQUENCE = '\u001b[?9001l';
const WIN32_CONTROL_STATE_RIGHT_ALT = 0x0001;
const WIN32_CONTROL_STATE_LEFT_ALT = 0x0002;
const WIN32_CONTROL_STATE_RIGHT_CTRL = 0x0004;
const WIN32_CONTROL_STATE_LEFT_CTRL = 0x0008;
const WIN32_CONTROL_STATE_SHIFT = 0x0010;
const WIN32_CONTROL_STATE_ENHANCED_KEY = 0x0100;
const WIN32_VK_SHIFT = 0x10;
const WIN32_VK_CONTROL = 0x11;
const WIN32_VK_MENU = 0x12;
const WIN32_VK_RETURN = 0x0d;
const WIN32_VK_ESCAPE = 0x1b;
const WIN32_VK_SPACE = 0x20;
const WIN32_VK_TAB = 0x09;

export function beginKittyKeyboardProtocolOptIn(stdout: NodeJS.WriteStream = process.stdout): () => void {
  if (!stdout.isTTY || !process.stdin.isTTY) {
    return () => undefined;
  }
  stdout.write(KITTY_KEYBOARD_PROTOCOL_ENABLE_SEQUENCE);
  let ended = false;
  return () => {
    if (ended) {
      return;
    }
    ended = true;
    stdout.write(KITTY_KEYBOARD_PROTOCOL_DISABLE_SEQUENCE);
  };
}

export function beginWin32InputModeOptIn(stdout: NodeJS.WriteStream = process.stdout): () => void {
  if (!stdout.isTTY || !process.stdin.isTTY) {
    return () => undefined;
  }
  stdout.write(WIN32_INPUT_MODE_ENABLE_SEQUENCE);
  let ended = false;
  return () => {
    if (ended) {
      return;
    }
    ended = true;
    stdout.write(WIN32_INPUT_MODE_DISABLE_SEQUENCE);
  };
}

export function beginStatefulKeyboardProtocolOptIn(
  stdout: NodeJS.WriteStream = process.stdout,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): () => void {
  const protocols = resolveEnabledStatefulKeyboardProtocols(platform, env);
  const stopKitty = protocols.kitty ? beginKittyKeyboardProtocolOptIn(stdout) : () => undefined;
  const stopWin32 = protocols.win32 ? beginWin32InputModeOptIn(stdout) : () => undefined;
  let ended = false;
  return () => {
    if (ended) {
      return;
    }
    ended = true;
    stopWin32();
    stopKitty();
  };
}

function resolveEnabledStatefulKeyboardProtocols(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
): { kitty: boolean; win32: boolean } {
  const override = env.BE_MUSIC_KEYBOARD_PROTOCOLS?.trim().toLowerCase();
  if (override) {
    const values = new Set(
      override
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value.length > 0),
    );
    return {
      kitty: values.has('kitty'),
      win32: values.has('win32'),
    };
  }

  if (platform === 'win32') {
    return {
      kitty: false,
      win32: true,
    };
  }

  return {
    kitty: true,
    win32: false,
  };
}

export function resolveInputTokenEvent(chunk: string, key: readline.Key): ResolvedInputTokenEvent {
  return inspectInputTokenEvent(chunk, key).selected;
}

export function inspectInputTokenEvent(chunk: string, key: readline.Key): InspectedInputTokenEvent {
  const kittyResolved = resolveKittyInputTokenEvent(chunk, key);
  const win32Resolved = resolveWin32InputTokenEvent(chunk, key);
  const legacyResolved = resolveLegacyInputTokenEvent(chunk, key);

  const selected = kittyResolved.detected ? kittyResolved : win32Resolved.detected ? win32Resolved : legacyResolved;

  return {
    selected: {
      tokens: [...selected.tokens],
      repeatTokens: [...selected.repeatTokens],
      releaseTokens: [...selected.releaseTokens],
      protocol: selected.protocol,
      kittyProtocolEvent: selected.protocol === 'kitty',
      ...(selected.protocol === 'win32' ? { win32Keys: resolveWin32KeyRecords(chunk, key) } : {}),
    },
    protocols: {
      legacy: legacyResolved,
      kitty: kittyResolved,
      win32: win32Resolved,
    },
  };
}

function resolveKittyInputTokenEvent(chunk: string, key: readline.Key): InputProtocolInspection {
  const kittyEvents = parseKittyKeyboardEvents(chunk, key);
  if (kittyEvents.length === 0) {
    return {
      protocol: 'kitty',
      detected: false,
      tokens: [],
      repeatTokens: [],
      releaseTokens: [],
    };
  }

  const tokens = new Set<string>();
  const repeatTokens = new Set<string>();
  const releaseTokens = new Set<string>();
  for (const kittyEvent of kittyEvents) {
    const kittyTokens = resolveKittyInputTokens(kittyEvent);
    if (kittyEvent.eventType === KITTY_EVENT_TYPE_RELEASE) {
      kittyTokens.forEach((token) => releaseTokens.add(token));
      continue;
    }
    if (kittyEvent.eventType === KITTY_EVENT_TYPE_REPEAT) {
      kittyTokens.forEach((token) => repeatTokens.add(token));
      continue;
    }
    kittyTokens.forEach((token) => tokens.add(token));
  }
  return {
    protocol: 'kitty',
    detected: true,
    tokens: [...tokens],
    repeatTokens: [...repeatTokens],
    releaseTokens: [...releaseTokens],
  };
}

function resolveWin32InputTokenEvent(chunk: string, key: readline.Key): InputProtocolInspection {
  const win32Events = parseWin32InputEvents(chunk, key);
  if (win32Events.length === 0) {
    return {
      protocol: 'win32',
      detected: false,
      tokens: [],
      repeatTokens: [],
      releaseTokens: [],
    };
  }

  const tokens = new Set<string>();
  const repeatTokens = new Set<string>();
  const releaseTokens = new Set<string>();
  for (const event of win32Events) {
    const eventTokens = resolveWin32InputTokens(event);
    if (event.keyDown) {
      const target = event.repeatCount > 1 ? repeatTokens : tokens;
      eventTokens.forEach((token) => target.add(token));
      continue;
    }
    eventTokens.forEach((token) => releaseTokens.add(token));
  }
  return {
    protocol: 'win32',
    detected: true,
    tokens: [...tokens],
    repeatTokens: [...repeatTokens],
    releaseTokens: [...releaseTokens],
  };
}

function resolveWin32KeyRecords(chunk: string, key: readline.Key): Win32KeyRecord[] {
  return parseWin32InputEvents(chunk, key).map((event) => ({
    keyId: `${event.virtualKeyCode}:${event.scanCode}:${event.controlState & WIN32_CONTROL_STATE_ENHANCED_KEY}`,
    keyDown: event.keyDown,
    tokens: [...resolveWin32InputTokens(event)],
  }));
}

function resolveLegacyInputTokenEvent(chunk: string, key: readline.Key): InputProtocolInspection {
  return {
    protocol: 'legacy',
    detected: true,
    tokens: resolveLegacyInputTokens(chunk, key),
    repeatTokens: [],
    releaseTokens: [],
  };
}

function resolveLegacyInputTokens(chunk: string, key: readline.Key): string[] {
  const tokens = new Set<string>();
  const normalizedChunk = normalizeKey(chunk);
  if (normalizedChunk) {
    tokens.add(normalizedChunk);
  }

  if (isStandaloneShiftKeypress(chunk, key)) {
    tokens.add('shift');
    return [...tokens];
  }

  if (isStandaloneControlKeypress(chunk, key)) {
    tokens.add('ctrl');
    tokens.add('control');
    return [...tokens];
  }

  if (key.name) {
    const normalizedName = key.name.toLowerCase();
    tokens.add(normalizedName);
    if (normalizedName === 'return') {
      tokens.add('enter');
    } else if (normalizedName === 'enter') {
      tokens.add('return');
    } else if (normalizedName === 'ctrl') {
      tokens.add('control');
    } else if (normalizedName === 'control') {
      tokens.add('ctrl');
    }
  }

  if (key.meta) {
    tokens.add('alt');
    tokens.add('option');
    const altKeyToken = resolveLegacyModifierKeyToken(normalizedChunk, key.name);
    if (altKeyToken) {
      tokens.add(`alt+${altKeyToken}`);
      tokens.add(`option+${altKeyToken}`);
    }
  }

  return [...tokens];
}

interface Win32InputEvent {
  virtualKeyCode: number;
  scanCode: number;
  unicodeChar: number;
  keyDown: boolean;
  controlState: number;
  repeatCount: number;
}

function parseKittyKeyboardEvents(chunk: string, key: readline.Key): KittyKeyboardEvent[] {
  const sequence = chunk.length > 0 ? chunk : (key.sequence ?? '');
  if (sequence.length === 0) {
    return [];
  }

  const events: KittyKeyboardEvent[] = [];
  // Preserve prefixless Ghostty modifier chunks, including concatenated press/release events.
  const normalizedSequence = sequence.replace(
    /(^|u)(44[123789](?::[0-9]+){0,2}(?:;[0-9]+(?::[0-9]+)?)?)(?=u)/g,
    '$1\u001b[$2',
  );
  // eslint-disable-next-line no-control-regex
  const regex = /\u001b\[([0-9]*(?::[0-9]+){0,2})(?:;([0-9]+(?::[0-9]+)?))?([u~PQS])/g;

  for (const match of normalizedSequence.matchAll(regex)) {
    const keyPart = match[1];
    if (typeof keyPart !== 'string') {
      continue;
    }
    const keyCodeParts = (keyPart || '1').split(':');
    let keyCode = parseNumericPart(keyCodeParts[0]);
    if (keyCode === undefined) {
      continue;
    }
    // kitty keeps the legacy encodings for F1–F12, including event-type suffixes on releases/repeats.
    // https://sw.kovidgoyal.net/kitty/keyboard-protocol/#functional-key-definitions
    if (match[3] === '~') {
      const index = [11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 23, 24].indexOf(keyCode);
      if (index < 0) continue;
      keyCode = 57364 + index;
    } else if (match[3] !== 'u') {
      const index = { P: 0, Q: 1, S: 3 }[match[3] as 'P' | 'Q' | 'S'];
      if (keyCode !== 1) continue;
      keyCode = 57364 + index;
    }
    const shiftedKeyCode = parseNumericPart(keyCodeParts[1]);
    const baseKeyCode = parseNumericPart(keyCodeParts[2]);
    let modifiers = 1;
    let eventType = 1;
    const modifierPart = match[2];
    if (typeof modifierPart === 'string') {
      const [rawModifiers, rawEventType] = modifierPart.split(':');
      const parsedModifiers = parseNumericPart(rawModifiers);
      if (parsedModifiers !== undefined) {
        modifiers = parsedModifiers;
      }
      const parsedEventType = parseNumericPart(rawEventType);
      if (parsedEventType !== undefined) {
        eventType = parsedEventType;
      }
    }
    events.push({
      keyCode,
      shiftedKeyCode,
      baseKeyCode,
      modifiers,
      eventType,
    });
  }
  return events;
}

function parseWin32InputEvents(chunk: string, key: readline.Key): Win32InputEvent[] {
  const sequence = chunk.length > 0 ? chunk : (key.sequence ?? '');
  if (sequence.length === 0) {
    return [];
  }

  const events: Win32InputEvent[] = [];
  // eslint-disable-next-line no-control-regex
  const regex = /\u001b\[([0-9]+);([0-9]+);([0-9]+);([01]);([0-9]+);([0-9]+)_/g;
  for (const match of sequence.matchAll(regex)) {
    const virtualKeyCode = parseNumericPart(match[1]);
    const scanCode = parseNumericPart(match[2]);
    const unicodeChar = parseNumericPart(match[3]);
    const keyDown = match[4] === '1';
    const controlState = parseNumericPart(match[5]);
    const repeatCount = parseNumericPart(match[6]);
    if (
      virtualKeyCode === undefined ||
      scanCode === undefined ||
      unicodeChar === undefined ||
      controlState === undefined ||
      repeatCount === undefined
    ) {
      continue;
    }
    events.push({
      virtualKeyCode,
      scanCode,
      unicodeChar,
      keyDown,
      controlState,
      repeatCount,
    });
  }
  return events;
}

function parseNumericPart(value: string | undefined): number | undefined {
  if (typeof value !== 'string' || value.length === 0 || !/^\d+$/.test(value)) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function resolveKittyInputTokens(event: KittyKeyboardEvent): Set<string> {
  const tokens = new Set<string>();
  if (event.keyCode >= 57364 && event.keyCode <= 57387) {
    tokens.add(`f${event.keyCode - 57364 + 1}`);
    return tokens;
  }
  const modifierBits = Math.max(0, event.modifiers - 1) & ~KITTY_MODIFIER_LOCK_MASK;
  const hasShift = (modifierBits & KITTY_MODIFIER_SHIFT_MASK) !== 0;
  const hasAlt = (modifierBits & KITTY_MODIFIER_ALT_MASK) !== 0;
  const hasCtrl = (modifierBits & KITTY_MODIFIER_CTRL_MASK) !== 0;
  const hasNonShiftModifier = (modifierBits & ~KITTY_MODIFIER_SHIFT_MASK) !== 0;
  const implicitShiftByKeyCode = event.keyCode >= 65 && event.keyCode <= 90;

  if (KITTY_LEFT_SHIFT_KEY_CODES.has(event.keyCode)) {
    tokens.add('shift-left');
    tokens.add('shift');
    return tokens;
  }
  if (KITTY_RIGHT_SHIFT_KEY_CODES.has(event.keyCode)) {
    tokens.add('shift-right');
    tokens.add('shift');
    return tokens;
  }
  if (KITTY_LEFT_CTRL_KEY_CODES.has(event.keyCode)) {
    tokens.add('ctrl-left');
    tokens.add('control-left');
    tokens.add('ctrl');
    tokens.add('control');
    return tokens;
  }
  if (KITTY_RIGHT_CTRL_KEY_CODES.has(event.keyCode)) {
    tokens.add('ctrl-right');
    tokens.add('control-right');
    tokens.add('ctrl');
    tokens.add('control');
    return tokens;
  }
  if (KITTY_LEFT_ALT_KEY_CODES.has(event.keyCode)) {
    tokens.add('alt-left');
    tokens.add('option-left');
    tokens.add('alt');
    tokens.add('option');
    return tokens;
  }
  if (KITTY_RIGHT_ALT_KEY_CODES.has(event.keyCode)) {
    tokens.add('alt-right');
    tokens.add('option-right');
    tokens.add('alt');
    tokens.add('option');
    return tokens;
  }

  if (event.keyCode === 27) {
    tokens.add('escape');
  } else if (event.keyCode === 13) {
    tokens.add('enter');
    tokens.add('return');
  } else if (event.keyCode === 32) {
    tokens.add('space');
  } else if (event.keyCode === 9) {
    tokens.add('tab');
  }

  const printableToken = resolveKittyPrintableToken(event);
  if (printableToken && !hasNonShiftModifier) {
    tokens.add(printableToken);
    if ((hasShift || implicitShiftByKeyCode) && /^[a-z]$/.test(printableToken)) {
      tokens.add(`shift+${printableToken}`);
    }
  }
  if (hasCtrl && printableToken) {
    tokens.add('ctrl');
    tokens.add('control');
    tokens.add(`ctrl+${printableToken}`);
  }
  if (hasAlt && printableToken) {
    tokens.add('alt');
    tokens.add('option');
    tokens.add(`alt+${printableToken}`);
    tokens.add(`option+${printableToken}`);
  }

  return tokens;
}

function resolveWin32InputTokens(event: Win32InputEvent): Set<string> {
  const tokens = new Set<string>();
  // Winuser.h VK_F1 through VK_F24: https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes
  if (event.virtualKeyCode >= 0x70 && event.virtualKeyCode <= 0x87) {
    tokens.add(`f${event.virtualKeyCode - 0x70 + 1}`);
    return tokens;
  }
  const hasLeftAlt = (event.controlState & WIN32_CONTROL_STATE_LEFT_ALT) !== 0;
  const hasRightAlt = (event.controlState & WIN32_CONTROL_STATE_RIGHT_ALT) !== 0;
  const hasLeftCtrl = (event.controlState & WIN32_CONTROL_STATE_LEFT_CTRL) !== 0;
  const hasRightCtrl = (event.controlState & WIN32_CONTROL_STATE_RIGHT_CTRL) !== 0;
  const hasShift = (event.controlState & WIN32_CONTROL_STATE_SHIFT) !== 0;
  const hasAlt = hasLeftAlt || hasRightAlt;
  const hasCtrl = hasLeftCtrl || hasRightCtrl;

  if (event.virtualKeyCode === WIN32_VK_SHIFT) {
    if (hasRightAlt || hasRightCtrl) {
      tokens.add('shift-right');
    } else {
      tokens.add('shift-left');
    }
    tokens.add('shift');
    return tokens;
  }
  if (event.virtualKeyCode === WIN32_VK_CONTROL) {
    if (hasRightCtrl && !hasLeftCtrl) {
      tokens.add('ctrl-right');
      tokens.add('control-right');
    } else {
      tokens.add('ctrl-left');
      tokens.add('control-left');
    }
    tokens.add('ctrl');
    tokens.add('control');
    return tokens;
  }
  if (event.virtualKeyCode === WIN32_VK_MENU) {
    if (hasRightAlt && !hasLeftAlt) {
      tokens.add('alt-right');
      tokens.add('option-right');
    } else {
      tokens.add('alt-left');
      tokens.add('option-left');
    }
    tokens.add('alt');
    tokens.add('option');
    return tokens;
  }

  if (event.virtualKeyCode === WIN32_VK_ESCAPE) {
    tokens.add('escape');
  } else if (event.virtualKeyCode === WIN32_VK_RETURN) {
    tokens.add('enter');
    tokens.add('return');
  } else if (event.virtualKeyCode === WIN32_VK_SPACE) {
    tokens.add('space');
  } else if (event.virtualKeyCode === WIN32_VK_TAB) {
    tokens.add('tab');
  }

  const printableToken = resolveWin32PrintableToken(event);
  if (printableToken) {
    tokens.add(printableToken);
    if (hasShift && /^[a-z]$/.test(printableToken)) {
      tokens.add(`shift+${printableToken}`);
    }
  }
  if (hasLeftCtrl) {
    tokens.add('ctrl-left');
    tokens.add('control-left');
  }
  if (hasRightCtrl) {
    tokens.add('ctrl-right');
    tokens.add('control-right');
  }
  if (hasCtrl) {
    tokens.add('ctrl');
    tokens.add('control');
    if (printableToken) {
      tokens.add(`ctrl+${printableToken}`);
    }
  }
  if (hasLeftAlt) {
    tokens.add('alt-left');
    tokens.add('option-left');
  }
  if (hasRightAlt) {
    tokens.add('alt-right');
    tokens.add('option-right');
  }
  if (hasAlt) {
    tokens.add('alt');
    tokens.add('option');
    if (printableToken) {
      tokens.add(`alt+${printableToken}`);
      tokens.add(`option+${printableToken}`);
    }
  }

  return tokens;
}

function resolveWin32PrintableToken(event: Win32InputEvent): string | undefined {
  if (event.unicodeChar >= 32 && event.unicodeChar <= 126) {
    return normalizeKey(String.fromCodePoint(event.unicodeChar));
  }
  if (event.virtualKeyCode >= 65 && event.virtualKeyCode <= 90) {
    return String.fromCodePoint(event.virtualKeyCode).toLowerCase();
  }
  if (event.virtualKeyCode >= 48 && event.virtualKeyCode <= 57) {
    return String.fromCodePoint(event.virtualKeyCode);
  }
  return undefined;
}

function resolveKittyPrintableToken(event: KittyKeyboardEvent): string | undefined {
  const codePoint = event.baseKeyCode ?? event.keyCode;
  if (!Number.isFinite(codePoint) || codePoint < 32 || codePoint > 126) {
    return undefined;
  }
  const value = String.fromCodePoint(codePoint);
  if (!value) {
    return undefined;
  }
  return normalizeKey(value);
}

function isStandaloneShiftKeypress(chunk: string, key: readline.Key): boolean {
  if (key.name === 'shift') {
    return true;
  }

  const sequence = key.sequence ?? '';
  return chunk.length === 0 && sequence.length === 0 && Boolean(key.shift) && !key.ctrl && !key.meta && !key.name;
}

function isStandaloneControlKeypress(chunk: string, key: readline.Key): boolean {
  if (key.name === 'ctrl' || key.name === 'control') {
    return true;
  }

  const sequence = key.sequence ?? '';
  return chunk.length === 0 && sequence.length === 0 && Boolean(key.ctrl) && !key.shift && !key.meta && !key.name;
}

function normalizeKey(value: string): string {
  return value.length === 1 ? value.toLowerCase() : value;
}

function resolveLegacyModifierKeyToken(chunk: string | undefined, keyName: string | undefined): string | undefined {
  if (typeof chunk === 'string' && chunk.length === 1) {
    return chunk;
  }
  if (typeof keyName !== 'string' || keyName.length === 0) {
    return undefined;
  }
  const lowered = keyName.toLowerCase();
  if (lowered.length === 1) {
    return lowered;
  }
  if (lowered === 'comma') {
    return ',';
  }
  if (lowered === 'period') {
    return '.';
  }
  if (lowered === 'slash') {
    return '/';
  }
  if (lowered === 'semicolon') {
    return ';';
  }
  if (lowered === 'quote') {
    return "'";
  }
  if (lowered === 'leftbracket') {
    return '[';
  }
  if (lowered === 'rightbracket') {
    return ']';
  }
  return undefined;
}
