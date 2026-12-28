import readline from 'node:readline';
import type { LogEntry } from '@be-music/shared-utils/log';
import { beginStatefulKeyboardProtocolOptIn, resolveInputTokenEvent } from '../manual-input.ts';
import {
  resolveHighSpeedControlActionFromLaneChannels,
  type HighSpeedControlAction,
  type PlayerInputSignalBus,
} from '@be-music/player-engine/signals';
import { beginSharedRawInputCapture, type RawInputCapture } from '../raw-input-capture.ts';
import { createShiftLetterKeys } from './shift-letter-keys.ts';

export interface NodeInputRuntimeOptions {
  mode: 'auto' | 'manual';
  inputSignals: PlayerInputSignalBus;
  inputTokenToChannels: ReadonlyMap<string, readonly string[]>;
  onLog?: (entry: LogEntry) => void;
}

export interface NodeInputRuntime {
  start: () => void;
  stop: () => void;
  /**
   * `true` when the terminal had already negotiated a stateful keyboard protocol when the runtime was created
   * ({@link hasNegotiatedStatefulKeyboardProtocol}), so the play's keys report their releases from the first one
   * (`PlayerInputRuntime.reportsKeyReleases`). Absent otherwise: the engine detects it from the first `kitty-state`.
   */
  reportsKeyReleases?: true;
}

/**
 * Whether the terminal has answered the stateful keyboard protocol opt-in (the kitty keyboard protocol, or Windows'
 * win32-input-mode) with a key event in that protocol since the process started. The runtime opts in again at every
 * play's start, so from then on each play's keys report their releases.
 */
let statefulKeyboardProtocolNegotiated = false;

/**
 * True once the terminal has sent a key event in a stateful keyboard protocol (kitty, or win32-input-mode) during an
 * earlier play of this process: a play started now can declare that its input reports key releases.
 */
export function hasNegotiatedStatefulKeyboardProtocol(): boolean {
  return statefulKeyboardProtocolNegotiated;
}

type InputTokenEvent = ReturnType<typeof resolveInputTokenEvent>;

/** Joins stateful keyboard protocol sequences that readline splits across key presses back together. */
interface ProtocolKeypressAssembler {
  resolve: (chunk: string | undefined, key: readline.Key) => InputTokenEvent[];
  reset: () => void;
}

/** Tells the press of a win32-input-mode key from the key-downs that repeat while it stays down. */
interface Win32KeyRepeatResolver {
  resolve: (inputEvent: InputTokenEvent) => InputTokenEvent;
  reset: () => void;
}

/** Recognizes the same input reported by both the keypress and the raw data listeners. */
interface AcceptedInputDeduplicator {
  isDuplicate: (inputEvent: InputTokenEvent, source: 'keypress' | 'data') => boolean;
  reset: () => void;
}

export function createNodeInputRuntime(options: NodeInputRuntimeOptions): NodeInputRuntime {
  const reportsKeyReleases = statefulKeyboardProtocolNegotiated;
  const stdin = process.stdin as NodeJS.ReadStream & { isRaw?: boolean };
  const canCaptureInput = process.stdin.isTTY;
  let started = false;
  let stopped = false;
  let wasRawMode = false;
  const shouldResetRawModeOnStart = process.platform === 'win32';
  let rawInputCapture: RawInputCapture | undefined;
  let suppressKeypressUntilMs = 0;
  let stopStatefulKeyboardProtocol: () => void = () => undefined;
  const protocolKeypressAssembler = createProtocolKeypressAssembler();
  const acceptedInputDeduplicator = createAcceptedInputDeduplicator();
  const win32KeyRepeatResolver = createWin32KeyRepeatResolver();
  let loggedFirstKeyPress = false;
  let loggedFirstRawData = false;
  let loggedFirstAcceptedInput = false;
  let loggedFirstIgnoredInput = false;

  const emitRuntimeLog = (event: string, fields?: Record<string, unknown>): void => {
    options.onLog?.({
      source: 'input-runtime',
      level: 'info',
      event,
      fields: {
        emittedAtUnixMs: Date.now(),
        emittedAtMonotonicMs: performance.now(),
        mode: options.mode,
        ...fields,
      },
    });
  };

  emitRuntimeLog('input-runtime.created', {
    canCaptureInput,
    platform: process.platform,
    stdinIsRaw: Boolean(stdin.isRaw),
    mappedTokenCount: options.inputTokenToChannels.size,
  });

  const withShiftLetterKeys = createShiftLetterKeys(options.inputTokenToChannels);

  const emitManualInput = (inputEvent: InputTokenEvent, source: 'keypress' | 'data', pressedAt: number): void => {
    const isStatefulProtocol = inputEvent.protocol !== 'legacy';
    const acceptedRawLegacyFallback =
      source === 'data' &&
      inputEvent.protocol === 'legacy' &&
      process.platform === 'win32' &&
      inputEvent.tokens.length > 0;

    if (source === 'data' && !isStatefulProtocol && !acceptedRawLegacyFallback) {
      if (!loggedFirstIgnoredInput) {
        loggedFirstIgnoredInput = true;
        emitRuntimeLog('input-runtime.input.ignored', {
          source,
          protocol: inputEvent.protocol,
          tokens: inputEvent.tokens.join(','),
          repeatTokens: inputEvent.repeatTokens.join(','),
          releaseTokens: inputEvent.releaseTokens.join(','),
          reason: 'raw-data-not-stateful',
        });
      }
      return;
    }

    if (acceptedInputDeduplicator.isDuplicate(inputEvent, source)) {
      return;
    }

    // Only now is the event known to be one of its own: the copy of a press from the other listener is not a repeat.
    const resolvedEvent = win32KeyRepeatResolver.resolve(inputEvent);
    const pressTokens = withShiftLetterKeys(resolvedEvent.tokens);
    const repeatTokens = withShiftLetterKeys(resolvedEvent.repeatTokens);
    const releaseTokens = withShiftLetterKeys(resolvedEvent.releaseTokens);

    if (source === 'data' && (isStatefulProtocol || acceptedRawLegacyFallback)) {
      suppressKeypressUntilMs = Date.now() + 36;
    }

    if (isStatefulProtocol && (pressTokens.length > 0 || repeatTokens.length > 0 || releaseTokens.length > 0)) {
      statefulKeyboardProtocolNegotiated = true;
      options.inputSignals.pushCommand({
        kind: 'kitty-state',
        pressTokens: [...pressTokens],
        repeatTokens: [...repeatTokens],
        releaseTokens: [...releaseTokens],
        pressedAt,
      });
    }

    if (!loggedFirstAcceptedInput) {
      loggedFirstAcceptedInput = true;
      emitRuntimeLog('input-runtime.input.accepted', {
        source,
        protocol: inputEvent.protocol,
        tokens: pressTokens.join(','),
        repeatTokens: repeatTokens.join(','),
        releaseTokens: releaseTokens.join(','),
      });
    }

    dispatchPressedTokens(options, pressTokens, pressedAt);
  };

  const onKeyPress = (chunk: string | undefined, key: readline.Key): void => {
    if (options.mode === 'manual' && Date.now() < suppressKeypressUntilMs) {
      return;
    }
    // Wall-clock-ms snapshot at handler entry — `performance.timeOrigin + performance.now()` is
    // `Date.now()`-equivalent but with sub-ms precision. We use the wall-clock domain (not raw
    // `performance.now()`) because the engine runs in a `worker_threads` Worker on the TUI side and each
    // thread has its own `performance.timeOrigin`, so a raw `performance.now()` from this main thread
    // would always read as "in the future" from the worker's clock and the engine's defensive fallback
    // would silently swallow the press. The engine subtracts the wall-clock delta against this when
    // resolving the judge timestamp so a press that lands a few ms before the next 60 Hz tick still
    // resolves at its true timing.
    const pressedAt = performance.timeOrigin + performance.now();
    if (!loggedFirstKeyPress) {
      loggedFirstKeyPress = true;
      emitRuntimeLog('input-runtime.keypress.first', {
        chunk: chunk ?? '',
        sequence: key.sequence ?? '',
        keyName: key.name,
      });
    }
    const inputEvents = protocolKeypressAssembler.resolve(chunk, key);
    if (inputEvents.length === 0) {
      return;
    }

    if (options.mode === 'manual') {
      for (const inputEvent of inputEvents) {
        emitManualInput(inputEvent, 'keypress', pressedAt);
      }
      return;
    }

    dispatchAutoModeKeyPress(options, inputEvents[0]!, chunk, key);
  };

  const onRawInputData = (data: Buffer): void => {
    if (options.mode !== 'manual') {
      return;
    }
    // Same wall-clock-ms snapshot rationale as `onKeyPress` — see that handler's comment.
    const pressedAt = performance.timeOrigin + performance.now();
    const chunk = data.toString('utf8');
    const inputEvent = resolveInputTokenEvent(chunk, {
      name: undefined,
      sequence: chunk,
      ctrl: false,
      meta: false,
      shift: false,
    } satisfies readline.Key);
    if (!loggedFirstRawData) {
      loggedFirstRawData = true;
      emitRuntimeLog('input-runtime.raw-data.first', {
        chunk,
        protocol: inputEvent.protocol,
        tokens: inputEvent.tokens.join(','),
        repeatTokens: inputEvent.repeatTokens.join(','),
        releaseTokens: inputEvent.releaseTokens.join(','),
      });
    }
    emitManualInput(inputEvent, 'data', pressedAt);
  };

  const start = (): void => {
    if (!canCaptureInput || started) {
      return;
    }
    started = true;
    stopped = false;
    protocolKeypressAssembler.reset();
    acceptedInputDeduplicator.reset();
    win32KeyRepeatResolver.reset();
    wasRawMode = Boolean(stdin.isRaw);
    rawInputCapture = beginSharedRawInputCapture({
      forceResetRawMode: shouldResetRawModeOnStart,
    });
    readline.emitKeypressEvents(process.stdin);
    process.stdin.on('keypress', onKeyPress);
    if (options.mode === 'manual') {
      stopStatefulKeyboardProtocol = beginStatefulKeyboardProtocolOptIn(process.stdout, process.platform, process.env);
      process.stdin.prependListener('data', onRawInputData);
    }
    emitRuntimeLog('input-runtime.started', {
      stdinIsRaw: Boolean(stdin.isRaw),
    });
  };

  const stop = (): void => {
    if (!canCaptureInput || stopped) {
      return;
    }
    stopped = true;
    protocolKeypressAssembler.reset();
    process.stdin.removeListener('keypress', onKeyPress);
    process.stdin.removeListener('data', onRawInputData);
    rawInputCapture?.restore();
    rawInputCapture = undefined;
    stopStatefulKeyboardProtocol();
    emitRuntimeLog('input-runtime.stopped', {
      restoreRawMode: wasRawMode,
    });
  };

  return {
    start,
    stop,
    ...(reportsKeyReleases ? { reportsKeyReleases: true as const } : {}),
  };
}

function emitInterrupt(options: NodeInputRuntimeOptions, reason: 'escape' | 'ctrl-c' | 'restart'): void {
  options.inputSignals.pushCommand({
    kind: 'interrupt',
    reason,
  });
}

/** Turns the pressed tokens of a manual-mode input into an interrupt, high-speed, pause or lane-input command. */
function dispatchPressedTokens(options: NodeInputRuntimeOptions, tokens: readonly string[], pressedAt: number): void {
  if (tokens.length === 0) {
    return;
  }
  if (tokens.includes('ctrl+c')) {
    emitInterrupt(options, 'ctrl-c');
    return;
  }
  if (tokens.includes('escape')) {
    emitInterrupt(options, 'escape');
    return;
  }
  if (isRestartInputTokens(tokens)) {
    emitInterrupt(options, 'restart');
    return;
  }

  const highSpeedAction = resolveHighSpeedControlActionFromAltLaneTokens(tokens, options.inputTokenToChannels);
  if (highSpeedAction) {
    options.inputSignals.pushCommand({
      kind: 'high-speed',
      action: highSpeedAction,
    });
    return;
  }

  if (tokens.includes('space')) {
    options.inputSignals.pushCommand({
      kind: 'toggle-pause',
    });
    return;
  }

  options.inputSignals.pushCommand({
    kind: 'lane-input',
    tokens: [...tokens],
    pressedAt,
  });
}

/** Handles a key press during an auto play: only the interrupt, high-speed and pause keys act. */
function dispatchAutoModeKeyPress(
  options: NodeInputRuntimeOptions,
  inputEvent: InputTokenEvent,
  chunk: string | undefined,
  key: readline.Key,
): void {
  const tokens = inputEvent.tokens;

  if (key.sequence === '\u0003' || tokens.includes('ctrl+c')) {
    emitInterrupt(options, 'ctrl-c');
    return;
  }
  if (key.name?.toLowerCase() === 'escape' || key.sequence === '\u001b' || tokens.includes('escape')) {
    emitInterrupt(options, 'escape');
    return;
  }
  if (isRestartInputTokens(tokens) || isRestartKeyPress(chunk, key)) {
    emitInterrupt(options, 'restart');
    return;
  }

  const highSpeedAction = resolveHighSpeedControlActionFromAltLaneTokens(tokens, options.inputTokenToChannels, key);
  if (highSpeedAction) {
    options.inputSignals.pushCommand({
      kind: 'high-speed',
      action: highSpeedAction,
    });
    return;
  }

  if (tokens.includes('space') || isSpaceKey(key)) {
    options.inputSignals.pushCommand({
      kind: 'toggle-pause',
    });
  }
}

function createProtocolKeypressAssembler(): ProtocolKeypressAssembler {
  let pendingProtocolKeypress = '';
  let pendingProtocolKeypressUpdatedAtMs = 0;

  const reset = (): void => {
    pendingProtocolKeypress = '';
    pendingProtocolKeypressUpdatedAtMs = 0;
  };

  const resolve = (chunk: string | undefined, key: readline.Key): InputTokenEvent[] => {
    const nowMs = Date.now();
    if (
      pendingProtocolKeypress.length > 0 &&
      nowMs - pendingProtocolKeypressUpdatedAtMs > PROTOCOL_KEYPRESS_FRAGMENT_TIMEOUT_MS
    ) {
      pendingProtocolKeypress = '';
      pendingProtocolKeypressUpdatedAtMs = 0;
    }

    const keyChunk = chunk ?? '';
    const keySequence = key.sequence ?? '';
    const piece = keyChunk.length > 0 ? keyChunk : keySequence;
    if (piece.length === 0) {
      return [];
    }

    if (pendingProtocolKeypress.length > 0) {
      if (!isProtocolKeypressContinuationPiece(piece)) {
        pendingProtocolKeypress = '';
        pendingProtocolKeypressUpdatedAtMs = 0;
      } else {
        pendingProtocolKeypress += piece;
        pendingProtocolKeypressUpdatedAtMs = nowMs;
        const consumed = consumeProtocolKeypressSequences(pendingProtocolKeypress);
        pendingProtocolKeypress = consumed.pending;
        if (consumed.sequences.length > 0) {
          return consumed.sequences.map((sequence) =>
            resolveInputTokenEvent(sequence, {
              ...key,
              sequence,
            }),
          );
        }
        return [];
      }
    }

    if (isProtocolKeypressStart(piece)) {
      pendingProtocolKeypress = piece;
      pendingProtocolKeypressUpdatedAtMs = nowMs;
      const consumed = consumeProtocolKeypressSequences(pendingProtocolKeypress);
      pendingProtocolKeypress = consumed.pending;
      if (consumed.sequences.length > 0) {
        return consumed.sequences.map((sequence) =>
          resolveInputTokenEvent(sequence, {
            ...key,
            sequence,
          }),
        );
      }
      return [];
    }

    return [resolveInputTokenEvent(keyChunk, key)];
  };

  return { resolve, reset };
}

function createAcceptedInputDeduplicator(): AcceptedInputDeduplicator {
  let lastAcceptedInputSignature = '';
  let lastAcceptedInputSource: 'keypress' | 'data' | undefined;
  let lastAcceptedInputAtMs = 0;

  const reset = (): void => {
    lastAcceptedInputSignature = '';
    lastAcceptedInputSource = undefined;
    lastAcceptedInputAtMs = 0;
  };

  const isDuplicate = (inputEvent: InputTokenEvent, source: 'keypress' | 'data'): boolean => {
    const signature = [
      inputEvent.protocol,
      inputEvent.tokens.join(','),
      inputEvent.repeatTokens.join(','),
      inputEvent.releaseTokens.join(','),
    ].join('|');
    if (signature === 'legacy|||') {
      return false;
    }
    const nowMs = Date.now();
    const duplicate =
      source !== lastAcceptedInputSource &&
      signature === lastAcceptedInputSignature &&
      nowMs - lastAcceptedInputAtMs <= CROSS_SOURCE_DUPLICATE_WINDOW_MS;
    lastAcceptedInputSignature = signature;
    lastAcceptedInputSource = source;
    lastAcceptedInputAtMs = nowMs;
    return duplicate;
  };

  return { isDuplicate, reset };
}

function createWin32KeyRepeatResolver(): Win32KeyRepeatResolver {
  const keysDown = new Set<string>();

  const resolve = (inputEvent: InputTokenEvent): InputTokenEvent => {
    if (!inputEvent.win32Keys) {
      return inputEvent;
    }
    const pressed = new Set<string>();
    const repeated = new Set<string>();
    const released = new Set<string>();
    for (const { keyId, keyDown, tokens } of inputEvent.win32Keys) {
      // A held key may come as one record with a count or as several with a count of 1
      // (https://learn.microsoft.com/en-us/windows/console/key-event-record-str), so only the key's own state tells.
      const target = !keyDown ? released : keysDown.has(keyId) ? repeated : pressed;
      if (keyDown) {
        keysDown.add(keyId);
      } else {
        keysDown.delete(keyId);
      }
      tokens.forEach((token) => target.add(token));
    }
    return { ...inputEvent, tokens: [...pressed], repeatTokens: [...repeated], releaseTokens: [...released] };
  };

  return { resolve, reset: () => keysDown.clear() };
}

const PROTOCOL_KEYPRESS_FRAGMENT_TIMEOUT_MS = 24;
const CROSS_SOURCE_DUPLICATE_WINDOW_MS = 8;

function isProtocolKeypressStart(piece: string): boolean {
  return piece.startsWith('\u001b[');
}

function isProtocolKeypressContinuationPiece(piece: string): boolean {
  return piece.includes('\u001b[') || /^[0-9;:_u]+$/.test(piece);
}

function consumeProtocolKeypressSequences(buffer: string): {
  sequences: string[];
  pending: string;
} {
  const sequences: string[] = [];
  let consumedLength = 0;
  const matcher = new RegExp(PROTOCOL_KEYPRESS_SEQUENCE.source, 'g');
  for (const match of buffer.matchAll(matcher)) {
    const start = match.index ?? -1;
    if (start !== consumedLength) {
      break;
    }
    const sequence = match[0];
    sequences.push(sequence);
    consumedLength += sequence.length;
  }
  let pending = buffer.slice(consumedLength);
  if (pending.length > 0 && !pending.startsWith('\u001b[')) {
    const nextProtocolStart = pending.indexOf('\u001b[');
    pending = nextProtocolStart >= 0 ? pending.slice(nextProtocolStart) : '';
  }
  return {
    sequences,
    pending,
  };
}

// eslint-disable-next-line no-control-regex
const PROTOCOL_KEYPRESS_SEQUENCE = /\u001b\[[0-9]+(?:;[0-9]+){5}_|\u001b\[[0-9:]+(?:;[0-9:]+)*u/;

function isSpaceKey(key: readline.Key): boolean {
  return key.name?.toLowerCase() === 'space' || key.sequence === ' ';
}

function isRestartInputTokens(tokens: readonly string[]): boolean {
  return tokens.includes('shift+r');
}

function isRestartKeyPress(chunk: string | undefined, key: readline.Key): boolean {
  if (typeof chunk === 'string' && chunk === 'R') {
    return true;
  }
  return key.name?.toLowerCase() === 'r' && Boolean(key.shift);
}

function resolveHighSpeedControlActionFromAltLaneTokens(
  tokens: readonly string[],
  inputTokenToChannels: ReadonlyMap<string, readonly string[]>,
  key?: readline.Key,
): HighSpeedControlAction | undefined {
  const channels = new Set<string>();
  const addChannelsForAltToken = (token: string): void => {
    if (!token.startsWith('alt+')) {
      return;
    }
    const baseToken = token.slice('alt+'.length).toLowerCase();
    const mapped = inputTokenToChannels.get(baseToken);
    if (!mapped) {
      return;
    }
    for (const channel of mapped) {
      channels.add(channel);
    }
  };

  for (const token of tokens) {
    const normalizedToken = token.toLowerCase();
    addChannelsForAltToken(normalizedToken);
    if (normalizedToken.startsWith('option+')) {
      addChannelsForAltToken(`alt+${normalizedToken.slice('option+'.length)}`);
    }
  }

  if (key?.meta) {
    const keyName = normalizeLegacyKeyNameToken(key.name);
    if (keyName) {
      addChannelsForAltToken(`alt+${keyName}`);
    }
  }

  if (channels.size === 0) {
    return undefined;
  }
  return resolveHighSpeedControlActionFromLaneChannels([...channels]);
}

function normalizeLegacyKeyNameToken(name: string | undefined): string | undefined {
  if (typeof name !== 'string' || name.length === 0) {
    return undefined;
  }
  const lowered = name.toLowerCase();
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
