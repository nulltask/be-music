// The settings this browser keeps outside the Options document. The document of the page's owner
// (`option-settings.ts`) is the only stored copy of a player's settings: a second copy under a key every owner shares
// brings one account's values to the next. The exceptions are the device settings below, for a page that cannot tell
// whose settings to open. Nothing here copies them into another owner's document.
import type { OptionSettings, RawOptionSettings } from './option-settings.ts';
import type { OptionStorageKey, PlayerStorage } from './player-storage.ts';
import { storageKey } from './services/library-owner.ts';

/** One `localStorage` key that every owner on this browser shares. */
interface SharedKey {
  readonly key: OptionStorageKey;
  /** The options in `text`, which `checkOptionSettings` checks; none when it is unreadable. */
  readonly read: (text: string) => RawOptionSettings;
}

export interface DeviceSetting extends SharedKey {
  /** What goes wrong on this device when a page without a verified owner starts at the default. */
  readonly reason: string;
  /** The text to store, or `undefined` when `settings` holds none of the key's options. */
  readonly write: (settings: Partial<OptionSettings>) => string | undefined;
}

type StorageLike = Pick<PlayerStorage, 'getItem' | 'setItem'>;

function parseObject(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** A stored number above zero; nothing for blank or other text. */
function positiveNumber(text: string): number | undefined {
  const value = text.trim() === '' ? Number.NaN : Number(text);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * Every setting kept outside the document. Each save writes them, and only a page whose owner cannot be verified (the
 * account service is out of reach) reads them. A new option belongs in the document alone: add a key here only for a
 * setting of the device, not of the player, with the reason such a page needs it.
 */
export const DEVICE_SETTINGS: readonly DeviceSetting[] = [
  {
    key: 'be-music.volumes',
    reason: 'A device turned down or muted would play at full volume.',
    write: ({ masterVolume, muted, keyVolume, bgmVolume }) =>
      masterVolume === undefined && muted === undefined && keyVolume === undefined && bgmVolume === undefined
        ? undefined
        : JSON.stringify({ masterVolume, muted, keyVolume, bgmVolume }),
    read: (text) => {
      const { masterVolume, muted, keyVolume, bgmVolume } = parseObject(text);
      return { masterVolume, muted, keyVolume, bgmVolume };
    },
  },
  {
    key: 'be-music.play-in-silent-mode',
    reason: 'A device with its silent switch on would play aloud and stop the music of other apps.',
    write: ({ playInSilentMode }) => (playInSilentMode === undefined ? undefined : playInSilentMode ? 'on' : 'off'),
    read: (text) => ({ playInSilentMode: text === 'on' ? true : text === 'off' ? false : undefined }),
  },
  {
    key: 'be-music.renderer',
    reason: 'A GPU or driver that fails with the default renderer would show no picture.',
    write: ({ renderer }) => renderer,
    read: (text) => ({ renderer: text }),
  },
  {
    key: 'be-music.render-resolution',
    reason: 'A GPU that cannot fill the default resolution in time would drop frames, or be measured again.',
    write: ({ renderResolution }) => renderResolution?.toString(),
    read: (text) => ({ renderResolution: positiveNumber(text) }),
  },
  {
    key: 'be-music.skin-effects',
    reason: 'A slow device would drop frames, and effects turned off for comfort would come back.',
    write: ({ skinEffects }) => skinEffects,
    read: (text) => ({ skinEffects: text }),
  },
  {
    key: 'be-music.play-layout',
    reason: 'The layout fits the screen and input of the device, and the wrong one hides the touch keys.',
    write: ({ playLayout }) => playLayout,
    read: (text) => ({ playLayout: text }),
  },
  {
    key: 'be-music.worker-count',
    reason: 'A device short of memory or CPU cores would start more workers than it can run.',
    write: ({ workerCount }) => workerCount?.toString(),
    read: (text) => ({ workerCount: positiveNumber(text) }),
  },
];

/**
 * Keys earlier versions kept beside the document. Nothing writes them now. They are read once, for the first owner this
 * browser gets a document for, and stay in place for a rollback.
 */
export const FORMER_SHARED_KEYS: readonly SharedKey[] = [
  {
    key: 'be-music.play-tempo',
    read: (text) => {
      const { tempoEnabled, tempoPercent, tempoPitchMode, tempoStretchAlgorithm } = parseObject(text);
      return { tempoEnabled, tempoPercent, tempoPitchMode, tempoStretchAlgorithm };
    },
  },
  { key: 'be-music.replay-view', read: (text) => ({ replayView: parseObject(text) }) },
  // A stored zero is a hi-speed below the range, which the check raises to its lowest value.
  { key: 'be-music.hi-speed', read: (text) => ({ hiSpeed: text.trim() === '' ? undefined : Number(text) }) },
  { key: 'be-music.built-in-skin', read: (text) => ({ builtInSkin: text }) },
  { key: 'be-music.recording-format', read: (text) => ({ recordingFormat: text }) },
  { key: 'be-music.compressor-tuning', read: (text) => ({ compressorTuning: parseObject(text) }) },
  {
    key: 'be-music.skin-settings',
    read: (text) => {
      const { version, skins } = parseObject(text);
      return { skinSettings: version === 0 ? skins : undefined };
    },
  },
];

function readKeys(keys: readonly SharedKey[], storage: Pick<PlayerStorage, 'getItem'> | undefined): RawOptionSettings {
  const settings: RawOptionSettings = {};
  for (const { key, read } of keys) {
    const text = storage?.getItem(storageKey(key));
    if (text !== null && text !== undefined) Object.assign(settings, read(text));
  }
  return settings;
}

/** What {@link writeDeviceSettings} last wrote, whoever the owner was. */
export function readDeviceSettings(storage: Pick<PlayerStorage, 'getItem'> | undefined): RawOptionSettings {
  return readKeys(DEVICE_SETTINGS, storage);
}

/** Every option the shared keys of earlier versions hold. */
export function readFormerSharedSettings(storage: Pick<PlayerStorage, 'getItem'> | undefined): RawOptionSettings {
  return readKeys([...FORMER_SHARED_KEYS, ...DEVICE_SETTINGS], storage);
}

export function writeDeviceSettings(settings: Partial<OptionSettings>, storage: StorageLike): void {
  for (const { key, write } of DEVICE_SETTINGS) {
    const text = write(settings);
    if (text !== undefined) storage.setItem(storageKey(key), text);
  }
}
