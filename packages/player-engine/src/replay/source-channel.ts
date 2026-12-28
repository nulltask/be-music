import { classifyExtensionChannel } from '@be-music/chart-model';
import { normalizeChannel } from '@be-music/chart-source';

/** Original playable lane, retained by the source event while lane transforms mutate the timed note's channel. */
export function resolveReplaySourceChannel(note: { channel: string; event?: { channel: string } }): string {
  const raw = normalizeChannel(note.event?.channel ?? note.channel);
  if (!/^[123456DE][0-9A-Z]$/.test(raw)) {
    // A potion's or a judged FREE ZONE's own channel names its lane too.
    const extension = classifyExtensionChannel(raw);
    return extension !== undefined && 'lane' in extension ? extension.lane : note.channel;
  }
  return `${'135D'.includes(raw[0]!) ? '1' : '2'}${raw[1]}`;
}
