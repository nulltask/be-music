[Japanese version](./README.ja.md)

# @be-music/player-engine

The terminal player, browser player, and Leaderboard share this engine. It uses one play loop for manual, auto, and replay modes. The package defines judgment, scoring, gauges, clear lamps, best records, course runs, NONSTOP, the replay format, and the runtime interfaces for hosts.

See the [Player implementation specification](../../docs/player-spec.md), the [Architecture](../../docs/architecture.md#the-engine-judge-core-and-one-play-loop), the [Replay specification](../../docs/replay.md) and [Courses and dan certification](../../docs/course.md).

## What it provides

- Shared `autoPlay()` / `manualPlay()` engine for terminal and browser runtimes: one play loop with manual, auto and replay judge strategies over a deterministic judge core (see [Architecture](../../docs/architecture.md#the-engine-judge-core-and-one-play-loop))
- UI and input signal buses for lane flashes, POOR BGA commands, frame snapshots, pause, restart, and high-speed changes
- Shared note extraction for playable notes, legacy long notes, `#LNOBJ`, FREE ZONE, mines, and invisible notes
- Shared judgment windows, dynamic `#EXRANKxx` changes, score, groove gauge, scroll-distance, BGA timelines, and result summaries
- Browser-safe entries next to the engine root: `signals`, `lanes`, `display`, `ruleset`, `replay`, `records` and `course` (see [Player spec — Entry points](../../docs/player-spec.md#entry-points))
- `ruleset`: the vocabulary hosts, skins and the Leaderboard share: gauges, clear lamps, BP and the score (`ScoreSummary`, `computeScoreRate`, the DJ Ranks, LR2's money score)
- `course`, `records` and `replay`: course runs, the NONSTOP pipeline and the course stage rules; best records per judge ruleset; the replay format, its recorder and its simulator

The engine imports neither audio rendering nor Node output. A Node host sets `createAudioSession` from [`@be-music/player-node-audio`](../player-node-audio/README.md).

See [FREE ZONE](../../docs/player-spec.md#free-zone) for how charts are read and [Player judgment, scoring, and gauges](../../docs/player-judgment.md) for judgment details.
