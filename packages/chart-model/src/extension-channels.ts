import { normalizeChannel } from '@be-music/chart-source';

/**
 * What a channel only KaleidBeat defines places. `lane` is the playable channel (`11`..`19`, `21`..`29`) the object
 * sits on, mapped as a mine's `Dx` / `Ex` is.
 *
 * - `potion` (`F1`-`F9` / `G1`-`G9`): the opposite of a mine; the object value is the gauge recovery.
 * - `dummy-tap` (`H` / `I`), `dummy-long` (`J` / `K`, start and end pairs), `dummy-mine` (`L` / `M`), `dummy-potion`
 *   (`N` / `O`): drawn like the note they copy and never judged.
 * - `barline` (`ST`): one more barline at the object's position.
 * - `free-zone` (`SF` / `SH`): a FREE ZONE of one beat on the 1P / 2P scratch lane; `free-zone-long` (`SG` / `SI`):
 *   start and end pairs that give the zone its length.
 */
export type ExtensionChannel =
  | {
      readonly kind: 'potion' | 'dummy-tap' | 'dummy-long' | 'dummy-mine' | 'dummy-potion';
      readonly lane: string;
    }
  | { readonly kind: 'barline' }
  | { readonly kind: 'free-zone' | 'free-zone-long'; readonly lane: '17' | '27' };

const LANE_FAMILIES: ReadonlyArray<Exclude<ExtensionChannel, { kind: 'barline' }>['kind']> = [
  'potion',
  'dummy-tap',
  'dummy-long',
  'dummy-mine',
  'dummy-potion',
];

const SYSTEM_CHANNELS: Readonly<Record<string, ExtensionChannel>> = {
  ST: { kind: 'barline' },
  SF: { kind: 'free-zone', lane: '17' },
  SG: { kind: 'free-zone-long', lane: '17' },
  SH: { kind: 'free-zone', lane: '27' },
  SI: { kind: 'free-zone-long', lane: '27' },
};

const CHANNEL_CACHE = new Map<string, ExtensionChannel | null>();
const CHANNEL_CACHE_LIMIT = 4096;

/**
 * Classifies a channel that only KaleidBeat defines, or returns `undefined` for every other channel. The lane
 * families take the classic `1`-`9` lane digits only, as KaleidBeat documents them.
 */
export function classifyExtensionChannel(channel: string): ExtensionChannel | undefined {
  let cached = CHANNEL_CACHE.get(channel);
  if (cached === undefined) {
    if (CHANNEL_CACHE.size >= CHANNEL_CACHE_LIMIT) CHANNEL_CACHE.clear();
    cached = classifyNormalizedChannel(normalizeChannel(channel)) ?? null;
    CHANNEL_CACHE.set(channel, cached);
  }
  return cached ?? undefined;
}

/** Whether a channel is one only KaleidBeat defines. None of them triggers a keysound of its own. */
export function isExtensionChannel(channel: string): boolean {
  return classifyExtensionChannel(channel) !== undefined;
}

function classifyNormalizedChannel(channel: string): ExtensionChannel | undefined {
  if (channel.length !== 2) return undefined;
  const high = channel.charCodeAt(0);
  const low = channel.charCodeAt(1);
  if (high === 0x53) return SYSTEM_CHANNELS[channel];
  // `F`..`O`: five families, each a 1P letter followed by its 2P letter.
  if (high < 0x46 || high > 0x4f || low < 0x31 || low > 0x39) return undefined;
  const family = LANE_FAMILIES[(high - 0x46) >> 1]!;
  const side = (high - 0x46) % 2 === 0 ? '1' : '2';
  return { kind: family, lane: `${side}${channel[1]!}` } as ExtensionChannel;
}
