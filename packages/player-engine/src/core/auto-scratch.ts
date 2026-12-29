/** AUTO SCRATCH as a play's options name it: a side's own switch, or one for both sides. */
export interface AutoScratchOptions {
  autoScratch?: boolean;
  autoScratch1P?: boolean;
  autoScratch2P?: boolean;
}

/** The play sides AUTO SCRATCH plays the scratches of. */
export interface AutoScratchSides {
  p1: boolean;
  p2: boolean;
}

/** An explicit side switch takes precedence over the combined setting for that side. */
export function resolveAutoScratchSides(options: Readonly<AutoScratchOptions>): AutoScratchSides {
  return {
    p1: options.autoScratch1P ?? options.autoScratch ?? false,
    p2: options.autoScratch2P ?? options.autoScratch ?? false,
  };
}

/** Filters the chart's already-identified scratch channels to the sides actually assisted. */
export function resolveAutoScratchChannels(
  sides: Readonly<AutoScratchSides>,
  scratchChannels: Iterable<string>,
): ReadonlySet<string> {
  const channels = new Set<string>();
  if (!sides.p1 && !sides.p2) return channels;
  for (const channel of scratchChannels) {
    if (channel.startsWith('1') ? sides.p1 : channel.startsWith('2') && sides.p2) channels.add(channel);
  }
  return channels;
}
