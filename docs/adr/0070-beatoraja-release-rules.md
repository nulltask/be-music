[日本語](./0070-beatoraja-release-rules.ja.md)

# 0070: Play by the newest beatoraja's rules, and record which release's they were

Status: superseded in part by [ADR 0076](./0076-replay-one-place.md): the release is `play.rules.versions.beatoraja`, beside the version of every other source's rules. Also superseded in part by [ADR 0072](./0072-versions-start-at-zero.md): a replay without `play.beatorajaRules` is refused instead of being judged by the rules of 0.8.9. No code asks `hasBeatorajaRulesSince` now; it returns when a second release has to be told apart.

## Context

Be-Music's `beatoraja` ruleset and options were built from beatoraja 0.8.9. beatoraja 0.9.0 changed some of what they copy ([#2051](https://github.com/nulltask/be-music/issues/2051)). Three of those changes give one play another result:

- EX-HARD on 5 and 10 keys loses the same amount whatever the chart's TOTAL and note count.
- A long note let go early is judged when its tail passes, not at the release.
- BATTLE AS counts as ASSIST instead of LIGHT ASSIST.

Be-Music re-judges replays: to check a submitted score, to show it under another ruleset, and to rebuild a record. If the ruleset only moved to 0.9.0, a replay recorded earlier would come out with another lamp or another gauge than the player saw. beatoraja does not have this problem to the same degree, since it stores each score as a result and never works it out again.

A setting that lets the player choose the release, as a browser's compatibility mode does, was considered.

## Decision

**A new play always runs on the newest beatoraja's rules that Be-Music implements.** No setting chooses an older release.

**The replay records the release, as `play.beatorajaRules`, and is re-judged by it.** A replay without the field is from before it existed and is judged by the rules of 0.8.9. A release Be-Music does not know is refused, as any unknown value is.

```mermaid
flowchart LR
  live[New play] --> newest[Newest release's rules]
  newest --> record["play.beatorajaRules: 0.9.0"]
  record --> rejudge[Re-judge]
  old[Replay without the field] --> r089[Rules of 0.8.9]
  r089 --> rejudge
```

**The release only covers rules that change a result re-judged from the same notes and inputs**: windows, gauges, long-note judgment and assist classes. These need no release:

- What a replay already holds, such as the note layout a lane option made and the timing an automatic adjustment set.
- What is only drawn, such as skin values and how Visual CONSTANT cuts a long note. A replay is drawn by the newest release's rules.

**A rule is versioned only when its release changed it.** A correction of Be-Music's own mistake in a release's rule follows the ruleset versioning of [ADR 0019](./0019-source-qualified-option-values.md) and [Versioning](../replay.md#versioning) instead.

## Consequences

- Records of one chart stay comparable: players who play today play by the same rules.
- A player cannot practice under 0.8.9's rules. If that is ever wanted, the field already holds the choice, and only a setting is missing.
- Code that reads a beatoraja rule asks `hasBeatorajaRulesSince` for the release that changed it. Each such branch stays as long as replays of the older release do, so releases are added only when a rule needs one.
- Other references have no such field. LR2 has had no release since beta3, and no released pair of versions of the other references was found to need one. A reference that changes its rules later gets a field of its own.
