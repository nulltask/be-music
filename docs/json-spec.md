[Japanese version](./json-spec.ja.md)

# BMS/bmson intermediate representation (`@be-music/chart-source`) implementation specification

This document is the canonical specification for the BMS/bmson intermediate representation provided by `@be-music/chart-source`.
`@be-music/chart-source` is a format for Be-Music's internal processing only, and is not an external exchange format for distribution or reuse.
Its version, the `0.0.0` in `format`, says that the shape may still change without the number moving. The parser refuses a file of any other version ([Versioning and migration](./versioning.md#3-plays-and-charts)).

## Purpose

- Absorb BMS / bmson differences and handle internal processing in a single format
- Preserve event timing stably during round trips

## Package boundaries

- `@be-music/chart-source` is a pure IR package
- `@be-music/chart-source` only provides types, normalized data structures, and clone/initialization/basic formatting helpers
- `@be-music/chart-model` is in charge of score semantics such as beat conversion, event order, long note resolution, sample trigger judgment, etc., and computes the [Be-Music Fingerprint](./fingerprint-spec.md) of a chart (`computeChartFingerprint` / `computePlayFingerprint`).
- Source-level information for round-trips is kept as part of the IR, but separated from the normalized score semantics in the `preservation` layer.

## Design principles

- When stringifying parsed input, the IR aims to preserve the original chart structure as faithfully as possible.
- The structure here includes elements that affect the re-stringing result, such as the order of overlapping definitions, control syntax, object line division units, and bmson bar line information.
- Surface information that is not explicitly maintained by the IR, such as blank lines, comments, white space, line breaks, character codes, etc., is not subject to this principle.
- As a result of editing the IR, if the retained structural information and the normalized `events` / `measures` / extension information no longer match, the chart-writer will prioritize consistency and regenerate it.

## Versioning

The version in `format` is a [semantic version](https://semver.org/). Semantic versioning promises no compatibility below `1.0.0`, so the version stays `0.0.0` until the format is declared stable, and the parser refuses every other one.

From `1.0.0` on, a change raises the version by what it means to a parser that does not know the change:

| Part  | Raise it when                                                                                                                                                         | What an older parser does with the document |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| MAJOR | An older parser would fail or play another chart: a key is renamed or removed, a value changes its meaning, or there is a new control-flow directive or kind of event | Refuses it, naming both versions            |
| MINOR | An older parser can leave the addition out and still play the same chart: there is a new optional field                                                               | Reads it without the addition, and warns    |
| PATCH | Documents stay as they are: this specification is corrected                                                                                                           | Reads it                                    |

An addition is not always a MINOR change. The parser drops a control-flow directive it does not know, so a chart that uses a new one would play other notes.

A tool must not save over a document of a newer MINOR version, because it would remove the fields that version added.

Today the parser compares the whole `format` string. The pull request that declares `1.0.0` has to add the comparison by part, the warning and the refusal to save over a newer document, since a released parser cannot learn them later. A new parser converts documents of an older MAJOR version while parsing ([Versioning and migration](./versioning.md#3-plays-and-charts)).

## Source format

`sourceFormat` names the format whose rules the chart plays by: `bms`, `bmson` or `lrx`. A chart read from a file keeps the format of that file.

A chart written directly as Be-Music JSON has its events on BMS channels, so it is a `bms` chart. Its long notes come from the `5x` / `6x` channels and `#LNOBJ`, and it has the same fingerprint and exports as the same content read from a BMS file. A document can say so with `bms` or `json`, or leave `sourceFormat` out; `parseChart(…, 'json')` reads all three as `bms`, and the IR never holds `json`. Any other value is an error, because the rules to play the chart by would be unknown.

## Identifier and key naming

Abbreviations in code identifiers and Be-Music JSON keys use uppercase, while the first segment of lowerCamelCase stays lowercase: `BeMusicJSON`, `backBMP`, `baseBPM`, `poorBGA`, and `bpm`. In consecutive abbreviations, only the last is uppercase (`BmsJSON`, `inferBmsLNTypeWhenMissing`). `Id` / `Ids` and `bmson` / `Bmson` keep their conventional spelling. External BMS and bmson keys, database schemas, and external tool and API contract keys retain their required spelling.

Protected proper names are indivisible and retain their official capitalization ahead of the consecutive-abbreviation rule: `LR2BGAElement`, `LR2JSON`, `FFmpegAPI`, and `WebGLAPI`. The protected names are listed in [Naming Rules](../AGENTS.md#naming-rules). LowerCamelCase starts with the conventional leading form (`ffmpegQueue`, `lr2Skin`, `webGLContext`, `libavFactory`), while `sRGB` keeps its distinctive lowercase prefix (`sRGBChannelToLinear`). Official short names such as `Pixi` may stay abbreviated. Ordinary format abbreviations such as `BMS` and `JSON` remain subject to the consecutive-abbreviation rule (`BmsJSON`).

## Root structure

The root object and its parts (field types are in `packages/chart-source/src/index.ts`):

```mermaid
classDiagram
  direction LR
  class BeMusicJSON {
    format
    sourceFormat
    idBase?
    editor?
    prepared?
  }
  class BeMusicMetadata {
    title
    bpm
    rank
    total
    lnMode?
    extras
  }
  class BMSResources {
    wav
    bmp
    bpm
    stop
    text
    scroll
    speed
    exRank
  }
  class BeMusicMeasure {
    index
    length
  }
  class BeMusicEvent {
    measure
    channel
    position
    value
    bmson?
    prepared?
  }
  class BMSExtensions {
    controlFlow
    …
  }
  class BmsonExtensions {
    version?
    info
    barLines?
    bga
  }
  class BMSPreservation {
    sourceLines
  }
  class BmsonPreservation {
    bpmEvents
    stopEvents
    soundChannels
  }
  BeMusicJSON *-- BeMusicMetadata : metadata
  BeMusicJSON *-- BMSResources : resources
  BeMusicJSON *-- "*" BeMusicMeasure : measures
  BeMusicJSON *-- "*" BeMusicEvent : events
  BeMusicJSON *-- BMSExtensions : bms
  BeMusicJSON *-- BmsonExtensions : bmson
  BeMusicJSON *-- BeMusicPreservation : preservation
  BeMusicPreservation *-- BMSPreservation : bms
  BeMusicPreservation *-- BmsonPreservation : bmson
```

A full example:

```json
{
  "format": "be-music-json/0.0.0",
  "sourceFormat": "bms | bmson | lrx",
  "idBase": 62,
  "metadata": {
    "title": "Example",
    "bpm": 130,
    "backBMP": "back.png",
    "banner": "banner.png",
    "lnMode": 1,
    "extras": {}
  },
  "resources": {
    "wav": {
      "01": "kick.wav"
    },
    "scroll": {
      "01": 0.5
    },
    "exRank": {
      "01": "120,90,60,30"
    }
  },
  "measures": [],
  "events": [],
  "bms": {
    "lnType": 1,
    "lnObjs": ["AA", "ZZ"],
    "defExRank": 120,
    "argb": {
      "0A": "FF000000"
    },
    "player": 1,
    "pathWAV": "sounds/",
    "baseBPM": 155,
    "stp": ["001.240"],
    "options": ["HIGH-SPEED"],
    "changeOption": {
      "01": "MIRROR"
    },
    "songText": {
      "01": "\"Old title\""
    },
    "wavCmds": ["01 01 64"],
    "exWAV": {
      "01": "sample_ex.wav"
    },
    "exBMP": {
      "01": "image_ex.bmp"
    },
    "bga": {
      "01": "01"
    },
    "poorBGA": "01",
    "swBGA": {
      "01": "02"
    },
    "videoFile": "movie.mp4",
    "videoFPS": 30,
    "videoDelay": 10,
    "videoColors": 16,
    "movie": "opening.avi",
    "charFile": "dancer.chp",
    "midiFile": "song.mid",
    "materials": "materials.def",
    "divideProp": "lane=2",
    "charset": "Shift_JIS",
    "controlFlow": [
      {
        "kind": "directive",
        "command": "RANDOM",
        "value": "2"
      },
      {
        "kind": "object",
        "measure": 0,
        "channel": "11",
        "events": [
          {
            "measure": 0,
            "channel": "11",
            "position": [0, 1],
            "value": "01",
            "bmson": {
              "l": 120,
              "c": true,
              "damage": 50
            }
          }
        ]
      }
    ]
  },
  "bmson": {
    "version": "string?",
    "info": {
      "resolution": 240,
      "chartName": "HYPER",
      "modeHint": "beat-7k",
      "subartists": ["obj:Someone"]
    },
    "barLines": 3,
    "bga": {
      "header": [
        {
          "id": 1,
          "name": "base.png"
        }
      ],
      "events": [
        {
          "y": 0,
          "id": 1
        }
      ],
      "layerEvents": [],
      "poorEvents": []
    }
  },
  "preservation": {
    "bms": {
      "sourceLines": [
        {
          "kind": "header",
          "command": "TITLE",
          "value": "Example"
        },
        {
          "kind": "object",
          "measure": 1,
          "channel": "13",
          "events": [
            {
              "measure": 1,
              "channel": "13",
              "position": [1, 4],
              "value": "22"
            }
          ]
        }
      ]
    },
    "bmson": {
      "bpmEvents": [{ "y": 0, "bpm": 120 }],
      "stopEvents": [{ "y": 480, "duration": 96 }],
      "soundChannels": [
        {
          "name": "lead.wav",
          "notes": [{ "x": 1, "y": 0, "l": 120, "c": true }]
        }
      ]
    }
  },
  "editor": {
    "some-tool": {
      "markers": [{ "measure": 16, "label": "Chorus" }]
    }
  }
}
```

`metadata` holds what every format can say of a chart, whichever it was read from ([ADR 0074](./adr/0074-be-music-json-layout.md)). A value is here only, not in `bms` or `bmson` as well, and a chart that leaves one out has no field for it.

- `titleImage`: bmson `info.title_image`, the pre-play title artwork, independent of the loading image
- `stageFile`: BMS `#STAGEFILE` or bmson `info.eyecatch_image`
- `backBMP`: BMS `#BACKBMP` or bmson `info.back_image`
- `banner`: BMS `#BANNER` or bmson `info.banner_image`
- `preview`: BMS `#PREVIEW` or bmson `info.preview_music`
- `playLevel`: BMS `#PLAYLEVEL` or bmson `info.level`; can be a number or a string
- `rank`: `{ "value": number, "unit": "index" | "percent" }`. BMS `#RANK` is an `index` (`0`–`4`) and bmson `info.judge_rank` a `percent` (`100` = NORMAL); the chart-writer converts an index when writing bmson
- `total`: `{ "value": number, "unit": "absolute" | "percent" }`. BMS `#TOTAL` is `absolute` and bmson `info.total` a `percent` of the ruleset's default TOTAL. The TOTAL of a v0.21 bmson chart is `absolute`, and a stitched NONSTOP chart has the value and unit of the last stage that declares one. Use `resolveChartTotal` (`@be-music/chart-model`) for the TOTAL with the default of the format: 100% for bmson, and no value for BMS, as each ruleset has its own
- `lnMode`: BMS `#LNMODE` or beatoraja's bmson `info.ln_type`, the kind of the long notes that say none of their own (`1` = LN, `2` = CN, `3` = HCN, `4` = KaleidBeat's HLN); only positive values are kept
- `difficulty`: BMS `#DIFFICULTY`
- `bpm`: BMS `#BPM` or bmson `info.init_bpm`; BMS defaults to `130`, while bmson requires a positive `init_bpm`
- `extras`: format-specific metadata that does not have a normalized field

The reader rejects a `rank` or `total` that is a bare number, as its unit is not known.

`idBase` is `62` when the chart declares `#BASE 62`, is a `.bmd` chart, or is a bmson or LRX chart that needs more than 1,295 keys in one table; omitted otherwise, which means `36`. See [Object ID base](#object-id-base).

`resources` has the tables that object values name:

- `wav`, `bmp`, `bpm`, `stop`, `text`: `#WAVxx`, `#BMPxx`, `#BPMxx`, `#STOPxx` and `#TEXTxx`, and what the bmson fields for the same objects say
- `scroll`: the rates of channel `SC`: `#SCROLLxx` or beatoraja's bmson `scroll_events`. Finite numbers, `0` and negative ones included
- `speed`: the rates of channel `SP`: `#SPEEDxx` or KaleidBeat's bmson `speed_events`
- `exRank`: the judge windows of channel `A0`: `#EXRANKxx` or KaleidBeat's bmson `judge_rank_events`

`bms` is an extension area that holds additional BMS-specific information.

- `lnType`: value of `#LNTYPE`
- `lnObjs`: Array of `#LNOBJ` declarations in declaration order. Playback uses only the final ID after resolving the selected branches.
- `bmd`, `cnObjs`, `hcnObjs`, `hlnObjs` and the fields below: the commands only KaleidBeat defines, each omitted when the chart does not use it. `bmd` is `true` for a chart read from the `.bmd` dialect. `cnObjs`, `hcnObjs` and `hlnObjs` are the IDs of `#CNOBJ`, `#HCNOBJ` and `#HLNOBJ` in declaration order; the last of each is the one in effect. `loadingFile`, `readyFile`, `decideFile`, `playStopFile`, `resultFile`, `resultClearFile`, `resultFailFile`, `resultFirstFile`, `songSoundMode`, `bgaOverflow`, `displayBPM`, `targetHash` and `soundFont` hold the value of the header of the same name. `keyMode` is `4`, `6` or `8` for `#4K`, `#6K` or `#8K`. See [KaleidBeat extensions](./research/kaleidbeat-extensions.md).
- `volWAV`: value of `#VOLWAV`
- `defExRank`: value of `#DEFEXRANK`
- `argb`: map of `#ARGBxx`
- `player`: value of `#PLAYER`
- `pathWAV`: value of `#PATH_WAV`
- `baseBPM`: value of `#BASEBPM`
- `stp`: `#STP` value array
- `options`: optional ordered array of whole `#OPTION` payloads, including vendor arguments with spaces
- `optionHeadersInControlFlow`: optional `true` when `controlFlow` includes every `#OPTION` in whole-file order, including unconditional lines; branch resolution rebuilds `options` from the active program once and removes this marker
- `changeOption`: Map of `#CHANGEOPTIONxx`
- `songText`: Map of pomu `#SONGxx`, the obsolete name of `#TEXTxx`. Chart text reads an entry only where `resources.text` leaves the index undefined, and the BMS writer emits it back as `#SONGxx`.
- `wavCmds`: all `#WAVCMD` lines as raw post-directive text in declaration order
- `wavLines`: optional. The `#WAVxx` lines outside control flow in file order, each `{ "id": "02" }`, with `path` where a later line gives the ID another name. The last line of an ID always has the name in `resources.wav`. LR2 groups the sounds of a chart by this order (EXTRA MODE and SP TO DP). Omitted when the lines are in ascending order of their IDs, each once, which `resources.wav` tells, and in a base-62 chart, which LR2 does not read. IDs that are not in the list come after it, and one that `resources.wav` no longer has is skipped. A `#WAVxx` header in `controlFlow` has `wavLinesAbove`, the number of these lines above it, unless all of them are
- `exWAV`: Map of `#EXWAVxx`
- `exBMP`: Map of `#EXBMPxx`
- `bga`: Map of `#BGAxx`
- `poorBGA`: value of `#POORBGA`
- `swBGA`: Map of `#SWBGAxx`
- `videoFile`: value of `#VIDEOFILE`, a video that repeats under the BGA images ([ADR 0073](./adr/0073-chart-video-headers.md))
- `videoFPS`: value of `#VIDEOf/s`, the frames of `videoFile` that play in a second
- `videoDelay`: value of `#VIDEODLY`, the frame `videoFile` starts from
- `videoColors`: value of `#VIDEOCOLORS`, the colour depth of `videoFile` in bits
- `movie`: value of `#MOVIE`, a video that plays once in the place of the still base images
- `charFile`: value of `#CHARFILE`, the chart's POMYU character (`.chp`)
- `midiFile`: value of `#MIDIFILE`, a MIDI file the players synthesize as background music ([ADR 0069](./adr/0069-midi-file-background-sound.md))
- `materials`: value of `#MATERIALS`
- `divideProp`: value of `#DIVIDEPROP`
- `charset`: value of `#CHARSET`
- `controlFlow`: Control syntax (`#RANDOM`/`#IF`/`#SWITCH` series) and the header/object lines inside it (plus unconditional OPTION declarations when marked above)
- `controlFlow.kind = "object"` is kept in the same `events` format as normal events (with `measureLength` if necessary)
- `bmsLineOrder` of an event, here and in `events`: optional. The order of its line in the BMS file, set on the note (`1x` / `2x`), mine (`Dx` / `Ex`), BPM, STOP, SCROLL and SPEED objects of a measure and channel with several lines, inside control flow or not. The one with the greatest order wins a position (of mines the one with the least), so a later line outside the control flow replaces the object of a branch. An object without it does not count where another at its position has one
- `lr2LineOrder` of an event: optional. The order of its line in the BMS file, on the two objects outside control flow that tell LR2's first note, which the LR2 placement of a NONSTOP course uses: a visible note, and an object before the first visible note whose line comes below that note's. It does not decide which object wins a position
- `bmsLineOrder` of a measure length: optional, on an entry of `measures`, a `controlFlow` object entry with `measureLength`, and an entry of a block's `measureLengths`. Set when several lines (`02`) set the length of the measure, one of them inside control flow. The one with the greatest order wins, and of those without it the one applied last
- `controlFlow.kind = "header"` has `overriddenByLaterHeader: true` when a top-level line later in the file defines the same nonrepeatable header; replacing headers apply in file order, so resolving the control flow skips it
- Parser keeps control syntax in this array and branches are executed at playback/render time

### Object ID base

BMS defaults to base-36 object IDs (`0-9A-Z`), and lowercase ASCII letters are normalized to uppercase.
When `idBase` is `62`, object IDs use the beatoraja-style base-62 set (`0-9A-Za-z`) and preserve case.

This affects all two-character indexed IDs stored in the IR:

- The tables of `resources`
- BMS extension maps such as `bms.argb`, `bms.exWAV`, `bms.exBMP`, `bms.bga`, and `bms.swBGA`
- BMS object event `value` fields, including events retained in `preservation.bms.sourceLines` and `bms.controlFlow`
- `bms.lnObjs`

Code that consumes IDs should call `resolveIdBase(json)` and pass the result to ID normalization helpers instead of uppercasing manually.
This keeps `0a` and `0A` distinct for base-62 charts while preserving base-36 behavior for ordinary charts.

`bmson` is an extension area that holds additional bmson-specific information.

- `version`: bmson version string
- `info`: the fields of `info` that no other format has: `resolution`, `subartists`, `chartName` and `modeHint`. The others are in `metadata`.
- `barLines`: the number of `lines` the bmson source has. They stand at the starts of the first measures, whose lengths the parser takes from them, so their `y` values follow from `measures` (`createBmsonLinePulses` in `@be-music/chart-model`). A chart may have at most 100,000. `0` is an explicit `lines: []`, a chart without bar lines; omitted when the source has no `lines`, which means a line at every 4/4 measure
- `bga`: Keep `header`, `sequences`, `events`, `layerEvents`, `poorEvents`
- `conditional`: KaleidBeat's `conditional_blocks`: the blocks, the objects of the branches other than `default`, and the WAV keys only branches use

`preservation` keeps the text of the source for writing the chart back to its format. Nothing else reads it: without it, a chart plays, judges and hashes the same.

- `preservation.bms.sourceLines`: Snapshot that preserves all lines of BMS in declaration order, excluding blank lines/comments.
- `preservation.bms.sourceLines` is the first choice to reproduce `stringifyBMS(parseChart(...))` while preserving the relative position of BMS header / object / control syntax
- `listObjectLinesOutsideControlFlow` (`@be-music/chart-parser/core`) picks the object lines outside control constructs from `preservation.bms.sourceLines`. If they do not match `events` / `measures`, the chart-writer ignores them and writes the lines anew
- Where the headers or objects of an edited chart are written anew, a line outside control constructs goes above every branch. It goes below a branch that has an earlier line of its measure and channel, or, for a `#WAVxx` line, an earlier `#WAVxx` line, so that the order of the lines (`bmsLineOrder`, `wavLinesAbove`) stays what it was
- `preservation.bmson.bpmEvents`: ordered snapshot of `bpm_events`
- `preservation.bmson.stopEvents`: ordered snapshot of `stop_events`
- `preservation.bmson.scrollEvents`: ordered snapshot of the beatoraja extension `scroll_events` (optional; left out when the chart has none)
- `preservation.bmson.soundChannels`: Ordered snapshot of `sound_channels`. Also retains unused channels

`editor` is optional and has what editing tools keep with the chart, such as markers, comments and view settings:

- Its keys are the names of the tools, and each value is a JSON object whose content the tool decides. The reader rejects a document where `editor` or one of its values is not an object.
- Be-Music JSON reads and writes it as it is, and an edit in `@be-music/chart-editor` keeps it. A tool leaves the entries of the others as they are.
- It says nothing of the chart. Play, judgment and fingerprints never read it, and an export to BMS or bmson leaves it out without a report. The browser's song list drops it, so it is not sent to the Scoreboard either.
- Events have no ID. A tool that points at one gives its measure, channel, position and value.

## Event structure (regular)

```ts
type BeMusicPosition = readonly [numerator: number, denominator: number];

interface BeMusicEvent {
  measure: number;
  channel: string;
  position: BeMusicPosition;
  value: string;
  bmson?: {
    l?: number;
    c?: boolean;
    t?: number;
    up?: boolean;
    damage?: number;
    recovery?: number;
    conditional?: { block: number; branch: number };
  };
  prepared?: {
    conditional?: { block: number; branch: number };
    sampleOffsetSeconds?: number;
    sampleDurationSeconds?: number;
    lnMode?: 1 | 2 | 3 | 4;
  };
}
```

`bmson.damage` is used for mines from the beatoraja bmson extension `mine_channels`.
It stores the authored gauge damage as a non-negative number and is absent on every other event, including the invisible objects read from `key_channels` (beatoraja's hidden notes).
`bmson.t` is the beatoraja per-note long-note type (`notes[].t`: `1` = LN, `2` = CN, `3` = HCN; KaleidBeat's `4` = HLN). It is kept only on long notes (`l > 0`) and overrides `metadata.lnMode`.
`bmson.freeZoneSound: true` marks the BGM object a KaleidBeat `free_zone_channels` entry's `name` plays at the start of each of its zones. The bmson writer leaves it out while the document keeps its `free_zone_channels`.
`bmson.conditional` is on each object of a branch in `conditional_blocks` and gives its block and branch. The objects of the `default` branch are in `events`, and those of the others in `bmson.conditional.events`. The reader leaves out one of the latter that has no such mark, as nothing says when it plays.
`prepared` is in memory only. See [Prepared values](#prepared-values).

Stitched bmson NONSTOP charts can use resource keys longer than two characters. `normalizeObjectKey(value, base, true)` preserves them; BMS token normalization is unchanged.

## Prepared values

`prepared` has what preparing a chart for play works out: resolving its branches, settling its lanes, or stitching the stages of a NONSTOP course into one chart. The chart has the part that belongs to all of it, and an event the part that belongs to that object. BMS and bmson have no such fields. `cloneJSON` and `cloneEvents` copy both parts.

A file never has it ([ADR 0074](./adr/0074-be-music-json-layout.md)). The reader rejects a document with `prepared` on the chart or on an event, and `saveJSONFile` (`@be-music/chart-editor`) rejects such a chart (`isPreparedChart`). Without the values it would be another chart: the objects of every `#CONDITIONAL` branch would play at once, for example. Save the chart it was made from, and prepare that one again.

### Intrinsic sample gain

`wavGain` is an optional map from WAV slot ids to finite, nonnegative linear gain. Missing slots use 1. It preserves composition gain without rounding authored WAVCMD parameters. NONSTOP stores each stage's effective VOLWAV multiplied by any existing intrinsic slot gain; its target chart has no global VOLWAV.

`collectBmsWAVVolumeMultipliers` multiplies WAVCMD percentage volume, EXWAV attenuation and intrinsic gain. The backend applies the target chart's VOLWAV and dynamic bus gain separately. Browser, Node and offline playback share this calculation. Gain affects audio only; timing, scoring and fingerprints are unchanged.

BMS export converts intrinsic gain into a final integer WAVCMD volume only when that volume reproduces the combined gain exactly. It never rounds, and unresolved BMS control flow must be resolved first. bmson has no supported per-channel gain field, so non-unity intrinsic gain cannot be exported to bmson. These checks also apply when preservation validation is skipped. Unity-only maps do not change native output.

### Per-slot source format

`wavSourceFormat` and `bmpSourceFormat` are optional maps from WAV / BMP slot ids to the format (`bms` or `bmson`) whose rules that slot follows where it differs from `sourceFormat`; missing slots follow `sourceFormat`. A NONSTOP chart stitched as bmson lists its BMS stages' slots as `bms`, so those keysounds stay monophonic (`usesMonophonicWAVPlayback(json, key)`) and those layer images keep their black keyed out (`keysOutBGALayerBlack(json, key)`).

### Synthesizer sounds

`wavSynthesis` is an optional map from WAV slot ids to the synthesizer sound the slot plays (`WAVSlotSynthesis`): the KaleidBeat `definition`, the `bpm` it is rendered at, `gateMs` (how long its gate lasts; absent for a sound without one), the `voice` it plays in, its `soundFont` (absent for the default font) and the `rate` its stage plays at (absent for 1). A NONSTOP chart gives its BMD stages' slots one, because the stitched chart runs at one tempo and the stages can have different fonts. A `.bmd` chart does not need it: its sounds come from its `#WAVxx` definitions and its own timeline. Native export does not write the map.

### Sample slices

A stitched bmson chart keeps where each object starts in the sound file and how long it plays in `prepared.sampleOffsetSeconds` and `prepared.sampleDurationSeconds` of the event, whatever its place in the stitched chart. An offset without a duration plays to the end of the sample.

### Long-note modes

In a NONSTOP chart stitched as BMS, `prepared.lnMode` on the first object of a long note is the mode that the stage's chart or the course gives the note. It wins over `metadata.lnMode`. The stitched chart has it only when its long notes differ in this, as those of a stage that names LN and of one that names no mode do. The notes of the latter have no `prepared.lnMode` and take the player's LN MODE. When all of them have the same mode, `metadata.lnMode` holds it, and a chart stitched as bmson has it in `bmson.t`. Dummy long notes follow the same rules.

### `#CONDITIONAL` branches

A chart resolved with every KaleidBeat `#CONDITIONAL` branch kept (`resolveBMSControlFlowWithDraws(json, draws, { conditionalBranches: true })`) lists its blocks in `conditionalBlocks`, in order of position, those at one position in file order: `measure` (where the block is evaluated; the fraction is the position in the measure) and `branches` (`{ "when": "MISS>=100" }` or `{ "default": true }`). A nested block has `parent` (`{ block, branch }`), the branch it is in, and comes after that block. `measureLengths` (`{ branch, index, length }`) lists the measure lengths its branches set. Each object of a branch has `prepared.conditional: { block, branch }`, which indexes this list.

`conditionalReversals` has the LR2 reversals that the branches of a resolved chart can lead to: each path has `blocks` (`{ branch, defaultBranch, timeUs }`) and `reversalTimeUs` (`null` for none). See [Fingerprint specification](./fingerprint-spec.md#1-two-fingerprints).

### Channel 26

`channel26Role` is `"scratch"` when the KaleidBeat 1.0.4 profile assigns channel 26 to the second scratch, and `"pedal"` when 26 is the foot pedal of a chart that is not in BMS format (a NONSTOP course stitched as bmson); absent, the lanes of a BMS chart decide whether 26 is a foot pedal.

## Meaning of `position`

- `position[0]`: numerator (`numerator`)
- `position[1]`: denominator (`denominator`)

Constraints:

- `denominator >= 1`
- `0 <= numerator < denominator`
- Both are integers

## Comparison/sorting rules

Event comparison order:

1. `measure`
2. `position` (exact comparison of fractions)
3. `channel`
4. for `03`, `08`, `09`, `SC` and `SP`, `bmsLineOrder` (the later line comes last); for other channels, `value`

Fraction comparisons do not use floating point numbers and are determined by cross products.

## Conversion rules

Every format is read into the IR and written from it; nothing converts between BMS and bmson directly ([BMS / bmson compatibility notes §4](./format-compat.md#4-converting-between-bms-and-bmson) lists what changes on the way). `parseChart` picks the reader from the format hint or the content (a `{` document that is not `be-music-json` is read as bmson).

```mermaid
flowchart LR
  subgraph in["Read"]
    bmsIn[".bms / .bme / .bml / .pms / .mbm / .bmc / .bmd"]
    bmsonIn[".bmson"]
    lrxIn[".lrs"]
    n2sIn[".n2s"]
    jsonIn[".json"]
  end
  ir["BeMusicJSON<br/>(@be-music/chart-source)"]
  subgraph out["Written"]
    bmsOut[".bms"]
    bmsonOut[".bmson"]
    jsonOut[".json"]
  end
  bmsIn -->|parseBMS| ir
  bmsonIn -->|parseBmson| ir
  lrxIn -->|parseLRXBytes| ir
  n2sIn -->|parseN2SBytes| ir
  jsonIn -->|"parseChart(…, 'json')"| ir
  ir -->|stringifyBMS| bmsOut
  ir -->|stringifyBmson| bmsonOut
  ir -->|"chart-parser CLI: JSON.stringify"| jsonOut
```

- `chart-writer` uses `position` denominator information to determine intra-bar resolution
- `parseChart(…, 'json')` requires a `position` tuple on every event and throws without one; a document without `events` is an empty chart
- Score semantics helpers such as beat conversion and event order are provided by `@be-music/chart-model`

## LRX values

A chart read from LRX ([format-compat §7](./format-compat.md#7-lrx)) has `sourceFormat: "lrx"` and keeps what the BMS-shaped fields cannot hold:

- `BeMusicEvent.lrx` holds a note's values that differ from plugout's defaults: `length` (a lane note's long-note length in ticks, 480 per beat), `chain` (`cn`), `lane` (the lane of a chain or hidden note, as a BMS channel), `keyVolume` (a background sound plugout plays at the keysound volume), `volume`, `pan`, `frequency`, `attackMs`, `releaseMs`, `offsetMs`, `lengthMs`, `reverse`, `damage` (`dmg`) and `recover` (`rcv`).
- `BeMusicJSON.lrx` holds the header values without a BMS counterpart (`laneType`, `category`, `level`, `bmsLevel`, the sequence title and artist, the display BPMs, `phase`, `unlock`, `songId`), the BGA file read (`moviePath`), the end-of-song tick (`endTick`), the ticks the measures start at (`barTicks`) and, for a BGA the BMS channels cannot carry, every BGA cue with its transform (`bga`).

Both survive a JSON round trip and `cloneJSON`; neither exists on other charts.

## Opaque bmson data

Optional `extraFields: JSONFields` stores source keys without supported semantics on bmson nodes, including `BeMusicEvent.bmson` for note/timing annotations. `bmson.channelExtraFields` keys channel data by WAV slot, `channelKinds` records sound/key/mine ownership, and `lineExtraFields` keys barline data by normalized pulse. `JSONValue` accepts finite JSON data; `cloneJSONFields` makes independent copies and `collectBmsonExtraFields` removes reserved supported keys by scope. The parser preserves these envelopes on JSON reparse; they do not participate in execution or fingerprints. An external bmson key named `extraFields` lives inside the envelope, not at the IR boundary. See [ADR 0029](./adr/0029-opaque-bmson-fields.md).

Pulse-valued bmson extensions, including note `l` and BGA cue `y`, use `bmson.info.resolution` or the bmson default 240. Changing the writer output resolution changes native pulse values while preserving representable beat positions; it does not modify the IR.
