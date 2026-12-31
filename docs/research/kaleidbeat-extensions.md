[日本語](./kaleidbeat-extensions.ja.md)

# KaleidBeat extensions (`.bmc`, `.bmd`)

Investigated on 2026-12-15. This note records what KaleidBeat adds to BMS, what Be-Music does with each addition, and what is still unknown.

## Sources

- The manual bundled with [KaleidBeat 1.0.4](https://github.com/curecoma/KaleidBeat-releases/releases/tag/v1.0.4): `documents/format-header.html` (headers), `documents/format-channel.html` (channels), `documents/format-bmd.html` (the `.bmd` dialect), `documents/skin-definition.html` (skin definitions) and `documents/launcher.html` (the SoundFont setting).
- What the manual states is **[C]** in terms of the [compatibility evidence labels](../format-compat.md#13-evidence-labels): documented by the author. Details the manual leaves out (the order of precedence, the reach of a window, what a press does) are described as KaleidBeat plays them. A choice that is Be-Music's own is marked **[I]**.
- LR2 and beatoraja define none of these commands. Where a KaleidBeat feature touches a rule they do define (mines, long notes, key-mode detection), Be-Music keeps the LR2 or beatoraja rule and adds the KaleidBeat behaviour next to it.

## File types

| File   | What it is                                                                                                                               | Be-Music                                                                                                                                                                                        |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.bmc` | A BMS file that uses KaleidBeat's own commands. The extension keeps other players from loading it and playing every branch at once.      | Read as BMS. The browser and terminal players accept the extension.                                                                                                                             |
| `.bmd` | A BMS dialect for charts whose sounds are synthesized: object IDs are always base 62, `;` starts a comment, object data may hold spaces. | Read with those rules (`parseBMS(text, { bmd: true })`, kept as `bms.bmd`) and written back in the same dialect. Its sound definitions are synthesized; see [`.bmd` synthesis](#bmd-synthesis). |

The Registry's scanner and manifest accept `.bmc` and `.bmd` too.

## Headers

| Header                                                                                                   | KaleidBeat                                                                         | Be-Music                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#CNOBJ`, `#HCNOBJ`, `#HLNOBJ`                                                                           | `#LNOBJ` for a CN, an HCN and an HLN.                                              | Supported. The long note that ends on such an object has mode 2, 3 or 4, whatever `#LNMODE` says. Each header names one ID and a later line replaces an earlier one; an ID named by several is the `#HLNOBJ` first, then the `#HCNOBJ`, the `#CNOBJ` and the `#LNOBJ`. Every line is kept in `bms.cnObjs` / `hcnObjs` / `hlnObjs`. |
| `#LNMODE 4`                                                                                              | HLN: an HCN whose end is not judged.                                               | Supported; see [HLN](#hln).                                                                                                                                                                                                                                                                                                        |
| `#OPTION <word> ...`                                                                                     | `CONSTANT`, `FORECAST`, `DISPLAYINVISIBLE`, `STRICTMINE`.                          | Supported; see [`#OPTION` words](#option-words).                                                                                                                                                                                                                                                                                   |
| `#CONDITIONAL` … `#ENDCONDITIONAL` (`#WHEN`, `#ELSEWHEN`, `#DEFAULT`)                                    | Branches chosen during play from live values such as the combo or the gauge.       | Kept in `bms.controlFlow` and written back. Be-Music Play and the terminal player take the branches during play ([`#CONDITIONAL`](#conditional)). A resolution without the branches plays the first `#DEFAULT` block and gives the `unsupported-conditional` diagnostic.                                                           |
| `#LOADINGFILE`, `#READYFILE`                                                                             | Images for the loading and READY screens.                                          | Shown in a play skin's stage file place; see [Load-screen images](#load-screen-images).                                                                                                                                                                                                                                            |
| `#DECIDEFILE`, `#PLAYSTOPFILE`, `#RESULTFILE`, `#RESULTCLEARFILE`, `#RESULTFAILFILE`, `#RESULTFIRSTFILE` | System sounds the chart supplies.                                                  | Kept (`decideFile`, `playStopFile`, `resultFile`, `resultClearFile`, `resultFailFile`, `resultFirstFile`); played; see [Chart system sounds](#chart-system-sounds).                                                                                                                                                                |
| `#SONGSOUNDMODE`                                                                                         | `EXCLUSIVE` or `MIX`: whether those sounds replace the player's or play with them. | Supported; see [Chart system sounds](#chart-system-sounds).                                                                                                                                                                                                                                                                        |
| `#BGAOVERFLOW`                                                                                           | Draws the BGA past its frame.                                                      | Supported; see [BGA overflow](#bga-overflow). Kept in `bgaOverflow`.                                                                                                                                                                                                                                                               |
| `#TARGETHASH`                                                                                            | The SHA-256 of the chart a difficulty patch belongs to.                            | The browser looks up missing assets beside a unique target in the same source.                                                                                                                                                                                                                                                     |
| `#4K`, `#6K`, `#8K`                                                                                      | Scratchless keyboards.                                                             | Play the declared number of keys and preserve the header on BMS output.                                                                                                                                                                                                                                                            |
| `#SOUNDFONT`, `#WAVxx` with a synth definition (`.bmd`)                                                  | The SoundFont and the notes to synthesize.                                         | Supported; see [`.bmd` synthesis](#bmd-synthesis). `soundFont` keeps the header, and the `#WAVxx` text is kept as a sample path.                                                                                                                                                                                                   |
| `#MAKER`                                                                                                 | Contributors other than the artist, read like `#SUBARTIST`.                        | Kept in `metadata.extras`, and shown as the sub-artist when the chart has no `#SUBARTIST`. **[I]**                                                                                                                                                                                                                                 |

`#SPEEDxx` and channel `SP` are the Bemuse extension Be-Music already supports.

## Channels

`x` is the lane digit, `1`–`9`. None of these channels triggers a sample.

| Channel     | KaleidBeat                               | Be-Music                                                                        |
| ----------- | ---------------------------------------- | ------------------------------------------------------------------------------- |
| `Fx` / `Gx` | Potion note (1P / 2P).                   | Supported; see [Potion notes](#potion-notes).                                   |
| `Hx` / `Ix` | Dummy note.                              | Supported; see [Dummy notes](#dummy-notes).                                     |
| `Jx` / `Kx` | Dummy long note, as start and end pairs. | Supported. An unpaired start is drawn as a dummy note.                          |
| `Lx` / `Mx` | Dummy mine.                              | Supported.                                                                      |
| `Nx` / `Ox` | Dummy potion.                            | Supported.                                                                      |
| `ST`        | An extra bar line at the object.         | Supported: a bar line is drawn there. It does not change the measure structure. |
| `SF` / `SH` | A FREE ZONE note (1P / 2P).              | Supported when the lane mode has a FREE ZONE; see [FREE ZONE](#free-zone).      |
| `SG` / `SI` | A FREE ZONE long note, as pairs.         | Supported under the same condition.                                             |

## bmson

KaleidBeat writes its BMS features in bmson with fields of its own. A player that does not know them ignores them. Be-Music keeps every one of them in the document, so a bmson chart is written back with them, and reads these as the BMS feature they stand for:

| Field                                                                                                                                           | BMS counterpart                    | Be-Music                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `info.ln_type` and a note's `t`: `4`                                                                                                            | `#LNMODE 4`                        | Supported: an [HLN](#hln). Written to BMS as `#LNMODE 4`, and a BMS `#LNMODE 4` is written to bmson as `ln_type` 4.                                                                                                                                                                                                                                                                                                                                                                      |
| `info.difficulty`                                                                                                                               | `#DIFFICULTY`                      | `1`–`5`, or `BEGINNER`, `NORMAL`, `HYPER`, `ANOTHER` or `INSANE` in any case. Anything else is ignored, and the difficulty is estimated from `chart_name` as before.                                                                                                                                                                                                                                                                                                                     |
| `info.comment`                                                                                                                                  | `#COMMENT`                         | Read as `#COMMENT`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `info.midi_file`, `info.chara_file`                                                                                                             | `#MIDIFILE`, `#CHARFILE`           | Read as the headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `info.loading_image`, `info.ready_image`                                                                                                        | `#LOADINGFILE`, `#READYFILE`       | Shown like the headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `info.decide_music`, `info.playstop_music`, `info.result_music`, `info.result_clear_music`, `info.result_fail_music`, `info.result_first_music` | `#DECIDEFILE` … `#RESULTFIRSTFILE` | Played like the headers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `info.song_sound_mode`                                                                                                                          | `#SONGSOUNDMODE`                   | `exclusive` or `mix`, in any case. Read like the header.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `info.options`, `info.enable_constant`, `info.enable_forecast`, `info.display_invisible`                                                        | `#OPTION`                          | Supported. The strings of `options` that are one [`#OPTION` word](#option-words) each, then the boolean fields that are `true`, make one declaration. A string with anything else in it, such as `774:`, is ignored. **[I]**                                                                                                                                                                                                                                                             |
| `info.target_hash`                                                                                                                              | `#TARGETHASH`                      | The browser looks up missing assets beside a unique target in the same source.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `bga.poor_mode`                                                                                                                                 | `#POORBGA`                         | `0`, `1` or `2`, read as `#POORBGA`.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `info.display_bpm`                                                                                                                              | `#DISPLAYBPM`                      | Override numeric BPM values on LR2 and beatoraja selection screens only.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `bga.overflow`                                                                                                                                  | `#BGAOVERFLOW`                     | Read as `#BGAOVERFLOW`, with the base size and `center`; see [BGA overflow](#bga-overflow).                                                                                                                                                                                                                                                                                                                                                                                              |
| `text_events`                                                                                                                                   | `99`, `#TEXTxx`                    | Supported: the [chart text](../bms-spec.md#chart-text-model) at `y`. An empty `text` clears it.                                                                                                                                                                                                                                                                                                                                                                                          |
| `judge_rank_events`                                                                                                                             | `A0`, `#EXRANKxx`                  | Supported: the judgment rank changes at `y`, on the scale of `info.judge_rank` (NORMAL = 100). A `judge_rank` that is not positive is ignored.                                                                                                                                                                                                                                                                                                                                           |
| `speed_events`                                                                                                                                  | `SP`, `#SPEEDxx`                   | Supported: `#SPEEDxx` keyframes, `0` and negative rates included.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `potion_notes`                                                                                                                                  | `Fx` / `Gx`                        | Supported: [potion notes](#potion-notes) on lane `x`, through the same lane map as the notes. The `recovery` is used as written, fraction included; an entry without a positive `recovery` is ignored.                                                                                                                                                                                                                                                                                   |
| `dummy_notes`, `dummy_mine_notes`, `dummy_potion_notes`                                                                                         | `Hx`–`Ox`                          | Supported: [dummy notes](#dummy-notes). A `dummy_notes` entry with `l` above 0 is a dummy long note of that length, drawn with its own `t` (1–4), else with `info.ln_type`.                                                                                                                                                                                                                                                                                                              |
| `free_zone_channels`                                                                                                                            | `SF`–`SI`                          | Supported: a zone on the scratch lane `x` (8, or 16 for the 2P side) is an `SG` / `SI` zone from `y` to `y + l` (one beat without `l`), and `name` sounds at the zone's start. See [FREE ZONE](#free-zone).                                                                                                                                                                                                                                                                              |
| `conditional_blocks`                                                                                                                            | `#CONDITIONAL`                     | Supported: [`#CONDITIONAL`](#conditional), the block at pulse `y`. A branch's `sound_channels`, `key_channels`, `mine_channels` and the fields above are read as the document's are, and every branch's sounds are loaded. The `default` branch plays like the chart's own objects; the others are kept apart for a play that takes the branches. Other fields of a branch, a block without `y` or `branches`, and a branch with neither `when` nor `default: true` are ignored. **[I]** |

Of several `text_events`, `judge_rank_events` or `speed_events` on one pulse, the last one in the list counts, as for `scroll_events`. The filter names of `sound_channels` are kept in the document and not played yet.

## HLN

An HLN is a long note with one judgment and no tail: letting go before the end costs nothing, and the note keeps the judgment of its head. Like an HCN, it moves the gauge while it passes the judgment line, up while its lane is held and down while it is not, and after it has been let go only a key that is down makes it gain. `#LNMODE 4` makes every long note of the chart one; `#HLNOBJ` makes one of the long note it ends.

An HLN plays this way under every Be-Music ruleset ([ADR 0063](../adr/0063-long-note-kinds.md)). Only the judgment windows and the size of a tick are the ruleset's:

| Ruleset          | Gauge tick                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------- |
| LR2              | Supplied: half a GREAT up and half a BAD down on LR2's gauge, as LR2 has no tick. **[I]** |
| beatoraja        | The HCN tick: half a GREAT up and half a BAD down.                                        |
| DX Mode, plugout | Supplied from the ruleset's HCN: a PGREAT up and an empty POOR down. **[I]**              |

KaleidBeat plays an HLN the same way in each of its judge modes. It is counted as one note, like an LN, and drawn as an HCN. A replay records the mode as `lnMode: 4`.

[bmz-player](https://github.com/hyrorre/bmz-player/blob/568875e6a8bb40a49e61e594b36bce95ea162675/docs/kaleid.md#hlnの状態遷移), which follows the KaleidBeat extensions of ED-rian (a build of LR2oraja Endless Dream), agrees on the single judgment, the ticks to the end point, a press again that scores nothing more, and a scratch HLN that is no back-spin scratch. It differs in one point:

| Let go early                 | KaleidBeat, Be-Music       | bmz-player                                                                         |
| ---------------------------- | -------------------------- | ---------------------------------------------------------------------------------- |
| The note's judgment          | The head's, whatever comes | The head and the release combined by the LN rule, so an early release can be a BAD |
| A press again before the end | Only the gauge gains again | Within the release margin it also takes the release back                           |

Be-Music follows KaleidBeat. ED-rian itself was not read; its behaviour here is as bmz-player describes it.

## Potion notes

A potion is the opposite of a mine: it restores the gauge.

- The object value is the recovery in gauge percent, read as a number in the chart's object-ID base: base 36, or base 62 in a `#BASE 62` chart and in a `.bmd` chart. `00` is no object. KaleidBeat reads a mine's damage the same way. Be-Music does so only in a `.bmd` chart, which no other player reads; in a `#BASE 62` chart it reads mine damage in base 36, as beatoraja does. **[I]**
- It is taken when its lane is held as it crosses the judgment line. It changes no judgment, combo or score, is not counted as a note and gives no POOR. A potion that passes untaken is gone.
- The gauge rises by the raw value, up to its maximum, whatever the gauge type. In Be-Music a gauge that takes no recovery (a bmson chart whose TOTAL is 0 under the specification reading) does not rise. **[I]**
- It stays under the mine modifier REMOVE. LR2's EXTRA mode removes it, as it removes mines.
- AUTO play does not take potions.
- A potion is drawn with the skin's potion image, or with the mine image in inverted colours when the skin has none; see [Skin note images](#skin-note-images).

## Dummy notes

A dummy object is drawn and never judged.

- Dummy notes and dummy long notes use the skin's note images and leave at the judgment line. Be-Music draws every dummy, mines and potions included, at 40% opacity, a choice of its own: KaleidBeat draws it just like the real object. Dummy mines and dummy potions never fire.
- They are not counted, change no judgment and play no sound.
- The lane options move them with the notes of their lane, as they move invisible objects.
- The mine modifier REMOVE removes dummy mines. LR2's EXTRA mode removes every dummy, as it removes mines.
- A dummy or a potion counts as a use of its lane when the lane mode is decided, as a note there does: a 5-key chart with a dummy on `H8` is a 7-key chart. Their `x7` is not a lane of these layouts and decides nothing.

## Skin note images

KaleidBeat's skins can give each long-note mode its own images and draw a potion apart from a mine. Be-Music reads the LR2 CSV commands and the beatoraja JSON and Lua `potion` set, and draws with them in the LR2 and beatoraja families.

| Command                                                     | Image                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------ |
| `#SRC_CN_START` / `#SRC_CN_BODY` / `#SRC_CN_END`            | A CN's parts                                                 |
| `#SRC_HCN_START` / `#SRC_HCN_BODY` / `#SRC_HCN_END`         | An HCN's parts                                               |
| `#SRC_HLN_START` / `#SRC_HLN_BODY` / `#SRC_HLN_END`         | An HLN's parts                                               |
| `#SRC_LN_BODY_ACTIVE` / `#SRC_LN_BODY_INACTIVE`             | An LN's body while held and while not (`#SRC_CN_BODY_*` too) |
| `#SRC_HCN_BODY_ACTIVE` / `#SRC_HCN_BODY_INACTIVE`           | An HCN's body on its first hold and before it is reached     |
| `#SRC_HCN_REACTIVE`                                         | An HCN's body pressed again while it passes, gaining         |
| `#SRC_HCN_DAMAGE`                                           | An HCN's body let go while it passes, draining               |
| `#SRC_HLN_BODY_*` / `#SRC_HLN_REACTIVE` / `#SRC_HLN_DAMAGE` | The same for an HLN                                          |
| `#SRC_POTION` / `#DST_POTION`                               | A potion                                                     |

- These commands have no DST of their own: they are drawn in the lane `#DST_NOTE` places, as the LN images are. Be-Music reads `#DST_POTION` and draws a potion in that lane too. **[I]**
- Each part falls back on its own: CN and HCN to LN, HLN to HCN and then LN. A skin that defines only `#SRC_CN_BODY` draws a CN's start and end with the LN images. A skin with none of them draws every long note with the LN images, as before.
- Under auto scratch the `#SRC_AUTO_LN_*` images come first.
- The family is the kind the note plays in, after the Long Note Override. It is the same under every ruleset.
- Where the state image of a body is missing, Be-Music draws that family's plain body before falling back to the next family: a re-pressed body falls back to the held image and a draining one to the image of a body not held. **[I]**
- A potion takes `#SRC_POTION`, or in a beatoraja skin the note set's `potion` image. Without one it is drawn with the mine image in inverted colours, which keep their alpha.
- The built-in skins have no potion image: they draw a potion as their mine in inverted colours, a cyan bar where the mine is red.

## Chart system sounds

`#DECIDEFILE`, `#PLAYSTOPFILE` and the result sound headers name sound files in the chart's folder for the screens around the play. Be-Music finds each as it finds a keysound: next to the chart, then in its parent folders, trying the other audio extensions.

| Header             | Plays                                                      | In place of the theme's |
| ------------------ | ---------------------------------------------------------- | ----------------------- |
| `#DECIDEFILE`      | On the decide screen                                       | Decide jingle           |
| `#PLAYSTOPFILE`    | When a play fails                                          | Stop sound (`playStop`) |
| `#RESULTFIRSTFILE` | On the result screen of the chart's first play             | Clear or fail jingle    |
| `#RESULTCLEARFILE` | On the result screen of a clear                            | Clear jingle            |
| `#RESULTFAILFILE`  | On the result screen of a fail                             | Fail jingle             |
| `#RESULTFILE`      | On the result screen, when none of the three above applies | Clear or fail jingle    |

- `#SONGSOUNDMODE EXCLUSIVE`, the default, plays the chart's sound in place of the theme's; `MIX` plays both.
- Of the result sounds, the first-play one comes first, then the one for the verdict, then `#RESULTFILE`. The manual does not order them; this order is Be-Music's. **[I]**
- A first play is a recorded play of a chart with no record before it. A practice play is not one. **[I]**
- A course run's result plays the course jingles, not a chart's sounds; a stage still plays its chart's `#PLAYSTOPFILE`. **[I]**
- Under `EXCLUSIVE`, a sound whose file cannot be read leaves the theme's sound in its place. The LR2 and built-in select screens play the decide jingle as the chart is picked, before the chart's file is read, so there a missing `#DECIDEFILE` plays nothing. **[I]**

## Load-screen images

`#LOADINGFILE` and `#READYFILE` name images that replace the play screen's image while the chart loads and while READY shows. Be-Music draws them where a play skin draws the chart's `#STAGEFILE`: LR2's special image `gr=100` and beatoraja's image -100.

- `#LOADINGFILE` shows while the play loads (LR2 op 80, beatoraja's `NOW_LOADING`), and `#READYFILE` from READY on.
- A chart without one of them shows its `#STAGEFILE` in that phase. **[I]**
- The images show on the play screen only; the decide and result screens keep the `#STAGEFILE`. **[I]**
- The skin's ops for the stage file (LR2 ops 190 / 191) still follow `#STAGEFILE`, so a skin that hides the place for a chart without one hides these images too. **[I]**
- A GIF shows its first frame; Be-Music does not animate it.

## FREE ZONE

A FREE ZONE placed by `SF`–`SI` is **one judged note**. It belongs to the FREE ZONE column (`17` for `SF` / `SG`, `27` for `SH` / `SI`) and is drawn, as a band rather than a long note, and played on the scratch lane beside it (`16` / `26`). The object values are not keysounds.

Where the zones are:

- `SF` / `SH`: an object starts a zone one beat long. An object that starts no later than the running zone ends extends it to one beat after itself, so objects a beat apart or closer make one zone. When the chart defines `#LNOBJ` and the object right after a zone's first object is the `#LNOBJ` object, the zone runs from the first object to that one instead.
- `SG` / `SI`: each two objects in a row on a channel are the start and the end of a zone. A start with no end after it is a zone of one beat.
- Zones from `SF` and from `SG` are not merged with each other, nor are the two sides.
- The taps of the scratch lane from the zone's start to its end, both included, are its **inner notes**. A tap inside two zones belongs to the one that starts first. Long notes are not inner notes.

How a zone is judged:

```mermaid
flowchart TD
  A[Zone ends] --> B{AUTO SCRATCH lane?}
  B -- yes --> C[Played by AUTO SCRATCH]
  B -- no --> D{Pressed?}
  D -- no --> E[Missed POOR]
  D -- yes --> F{Every inner note hit?}
  F -- yes --> G[PGREAT]
  F -- no --> H[GREAT]
```

- The zone counts as one note, and its judgment goes through the selected ruleset's score, combo and gauge like any other. The inner notes are not counted, and none of them is a judgment or a miss of its own.
- A scratch press from the zone's start until a note at its end could no longer be pressed (the end plus the ruleset's late BAD reach) marks the zone as pressed. So does a press that hits one of its inner notes from outside that span.
- The ruleset picks the note a press hits among the lane's notes and the inner notes together. An inner note hit GOOD or better counts towards the zone; one hit BAD is used up without counting.
- Inside the zone, a press that reaches no note charges no empty POOR, and a press that would be a BAD on a tap that is not an inner note is not judged and leaves that tap in place. Any other judgment on a note outside the inner notes is applied as usual.
- The zone is judged once its end has passed and every inner note has been hit or can no longer be pressed, and no later than the end plus the late BAD reach. After its end a zone therefore takes a press only while an inner note is still pending; once it has been judged, the lane is judged as if the zone were not there.
- Full AUTO judges the zone a PGREAT at its end. On an AUTO SCRATCH lane the zone is played and counted as that ruleset counts AUTO SCRATCH notes, and the inner notes only sound.
- Lane options, DP FLIP and BATTLE move the column and the scratch lane with their sides; a tap that a lane option moved off the scratch lane is judged on its own again.

Be-Music's choices where KaleidBeat's behaviour was not determined:

- A long note that starts inside a zone is judged as a long note, and a BAD on its head is applied. **[I]**
- An inner note is always credited to the zone it was resolved into, whichever zone a press falls in. **[I]**
- A silent press plays the lane's keysound, as an empty press does elsewhere. **[I]**
- In a lane mode without a FREE ZONE column (9 KEY, 24 / 48 KEY), the objects place nothing. **[I]**
- NONSTOP stitching rule 5 maps resolved zone endpoints to course time as `SG` / `SI` pairs. BM98 merging happens first. The stitched chart loses the original directive. Overlapping intervals on one side of a stage return `overlapping-free-zones` because consecutive endpoints would pair incorrectly. Where two stages meet, the later one gives way: its zone is left out if it starts before the earlier stage's zone ends, and the taps inside it are judged as plain notes. **[I]**
- bmson `free_zone_channels`: zones on one side that overlap or touch are merged into one, since a zone is a start and an end object in a row. An entry whose `x` is not a scratch lane places nothing. The `name` sound is played as a BGM object at each zone's start, whether or not the zone is played. **[I]**

`17` / `27` keep Be-Music's own rule: a one-beat zone that is drawn the same way but not judged ([Player specification, FREE ZONE](../player-spec.md#free-zone)). LR2 and beatoraja drop those channels, so judging them would give existing charts another note count than those players.

## `#CONDITIONAL`

A block is evaluated when the play reaches its measure (`#CONDITIONAL 65.5`: the fraction is the position in the measure), and the objects after it are replaced by the first branch whose condition holds; `#DEFAULT` always holds and is required. **[C]**

- Where the manual leaves a case open, or the reference player's behaviour makes no sense for a BMS chart, the rule is that of BMS: a play sounds and is judged as the same chart written without the blocks, with only the objects of the branches taken. The items below name the exceptions; any other difference is a defect. KaleidBeat 1.0.4, for one, ignores the tempo, STOP, scroll and measure-length objects in a branch; Be-Music plays them. **[I]**
- A block without a `#DEFAULT` whose conditions all fail takes no branch, as an `#IF` that does not hold plays nothing. TOTAL and the note count then have none of its branches, and the tempo goes on as it was. **[I]**
- Blocks are evaluated in the order of their positions, wherever the file has them, as object lines are read. Blocks at one position keep the order of the file. **[I]**
- The branch taken also decides what becomes of the notes outside the blocks, as if its lines stood among theirs. A lane holds one note at a position ([Duplicate notes](../player-spec.md#duplicate-notes)), whether the lines of the chart, of a branch or of several blocks put it there, and a long note ends at the next end object of its lane (`5x` / `6x` or `#LNOBJ`) in play, on the clock of the branch taken. A branch cannot change what is past, so three cases differ from the chart written without the block. A long note begun before a block whose branch has no end for it, or has its end before the block, ends at the block. A note before the block that `#DEFAULT` leaves a tap stays one, even if the branch taken has an end for it. A note judged before the block, or a long note let go before it, keeps its judgment: the note that would take its place does not come into play, and its keysound does not sound twice. Where more than 256 combinations of branches of blocks that share a lane position or a long note are possible, only each two of those blocks are resolved together, and a note that three or more of them make can be missing. **[I]**
- A condition is a variable, an operator (`>`, `>=`, `<`, `<=`, `==`, `!=`) and a number. The variables are `SCORE` (EX score), `RATE` (score rate in %), `COMBO`, `MAXCOMBO`, the judgment counts, `MISS` (the BP), `GAUGE` (%), `LAMP` (the clear lamp of the player's best) and `AUTO` (1 under AUTO). **[C]** Be-Music reads the judgment counts as `PGREAT`, `GREAT`, `GOOD`, `BAD` and `POOR`, and a variable's case does not matter. **[I]**
- TOTAL, the gauge, the maximum score and the note count come from the chart with the `#DEFAULT` branches. Every branch's keysounds are loaded beforehand. A replay records the branch taken. **[C]**
- The note count and length that a song list and a Registry scan show also come from the chart with the `#DEFAULT` branches. A block inside an `#IF` or a `#SWITCH` depends on a draw and is left out there. **[I]**
- A full combo is every note the play judges hit GOOD or better, not a match with the note count. A branch with more notes than `#DEFAULT` needs all of its own notes, and a branch with fewer is a full combo below the note count. A play that ends with notes left, or before it evaluates a block that could bring notes in, is not a full combo. **[I]**
- The notes a play leaves unjudged are notes of the branches it took, not what its judgments leave of the note count. They go into the BP, and one of them keeps an LR2 course from clearing. A block the play never evaluated counts as its `#DEFAULT` branch. **[I]**
- An option is an assist by what it did to the branches the play took. A mine that REMOVE took out of another branch, a note that EXTRA NOTE or a long-note option made or changed there, leaves the play unassisted, as in the chart written without the blocks. A block the play never evaluated counts as its `#DEFAULT` branch. **[I]**
- LR2's money score stops at 200000 when a longer branch gives more hits than the note count. Under plugout, AUTO SCRATCH takes the scratch notes of the `#DEFAULT` branches out of the note count and no others. **[I]**
- `resolveBMSControlFlowWithDraws(json, draws, { conditionalBranches: true })` keeps the objects of every branch, each tagged with its block and branch, and lists the blocks in `prepared.conditionalBlocks`. Header lines in a branch are applied from the `#DEFAULT` branch only. The 1.0.4 loader warns and ignores a nested opening directive. Be-Music evaluates a child only on its parent’s selected branch. If the child is due at or before the parent, it runs immediately after the parent. A child whose parent takes another branch closes at the parent’s choice: from then on none of its notes, sounds and timing changes count, those of its own `#DEFAULT` included. A replay gives a closed child the time of that choice and, as its branch, the branch count, the index of an empty branch. A block whose measure cannot be read is evaluated at measure 0. A condition that cannot be read never holds. **[I]**
- An object's position is a fraction and a block's is a decimal number, so `#CONDITIONAL 2.666667` is just past two thirds of measure 2. A block less than 0.000001 measures past the objects of a branch is evaluated at those objects. A position rounded to fewer than six decimal places is used as written. **[I]**
- `parseConditionalCondition`, `evaluateConditionalCondition` and `selectConditionalBranch` (`@be-music/chart-model`) read and evaluate the conditions.
- `resolvePlayChart(source, { conditionalBranches: true })` returns the chart with its `#DEFAULT` branches and, in `conditionalChart`, the chart with every branch. A host that passes `conditionalChart` to the engine (`PlayerOptions.conditionalChart`) plays the branches; without it only `#DEFAULT` is played. The other branches' notes, mines, invisible objects and BGM are resolved on the chart their branch makes and wait, hidden and unjudged, until their block takes them.
- Be-Music selects the branch at its chart position before processing a press at that instant. BGM and AUTO keysound scheduling wait at the boundary until selection. The ordering follows [bmz-player 568875e](https://github.com/hyrorre/bmz-player/blob/568875e6a8bb40a49e61e594b36bce95ea162675/docs/kaleid.md). **[I]**
- A press shortly before a block can be early for a note the block has yet to bring into play. Its keysound plays at once, but its judgment waits for the choice and then uses the time of the press, so live play and re-judging agree. Later inputs on that lane wait with it, judgments on other lanes come first, and the block's conditions do not count it. A press also waits when the block decides which lane an ANY KEY press goes to, or whether a mine or potion the press would set off is in play. The block decides a note of another block too when it can put an object at the same place on the lane or change how the long-note objects pair up. An ANY KEY press that waits, whatever for, takes its lane once the block has picked its branch. When several inputs waited, a long note that one of them holds ends at its own time, before the next is judged. A press inside a FREE ZONE waits by the same rules, and counts as a press of the zone at once. If the player gives up or the gauge fails the play before the block, the waiting presses are judged against the notes in play. A press does not wait when its note in play would be missed before the block, and it does not reach a note that only the tempo of the branch brings near. **[I]**
- An empty POOR does not wait. It is charged at the press, against the notes on the lane at that moment. Ahead of a block these are the notes of its `#DEFAULT` branch, whatever branch the block then takes and wherever its tempo moves them. **[I]**
- A replay holds the notes of the branches taken, so it also records whether a press near a block waited and which note was ahead of it (`undecided`, [Replay](../replay.md)). Re-judging under the ruleset of the play follows that record and judges in the order the play did: a press that waited comes after the judgments made meanwhile on other lanes. The order can change the maximum combo and the gauge, and the counts too when the gauge ends the play. Neither LR2 nor beatoraja has such blocks, but neither undoes a settled judgment. Two cases can still differ from the play, because the replay holds one place and one block for each note. The tempo of a branch can move a note that a later block moves again or takes away. A block can also take away a note that a later one brings back, or bring in one that a later one takes away. Re-judging under another ruleset works out again which presses wait. Near a block it can differ from a play under that ruleset, for example because a note judged before its block stays in play. **[I]**
- In a two-player play, each player takes the branches by their own values, so the two can play different branches of one block. The background sounds, which the players share, follow the 1P player's branches to the end of the play, even after 1P fails. KaleidBeat's manual says that the 2P side is judged on its own, but not whose values a block reads; Be-Music does as [bmz-player](https://github.com/hyrorre/bmz-player/blob/568875e6a8bb40a49e61e594b36bce95ea162675/crates/bmz-gameplay/src/session/conditional.rs) does. **[I]**
- The players of a two-player play share one clock, so the rest of what a branch holds is the 1P player's too: BPM, STOP and measure lengths, scroll, volume and `#EXRANKxx` changes, text, BGA and the LR2 reversal. The tempo of that branch moves the 2P notes, but a note the 2P player judged before the block stays where they judged it. A tempo change in a branch that only the 2P player took has no effect. **[I]**
- Each block can change the timing of subsequent shared notes, sounds and the displayed beat. When timing differs at the next block, the engine recalculates subsequent decision times, notes and sounds after each choice. Overlapping blocks rebuild the clock from all selected events. In BMS a BPM holds until the next change, so the tempo of a branch goes on behind the next block until a change in play; a change in a branch not taken does not count. LR2's ADD LONGNOTES can end a long note during a STOP, and ADD MINES can place a mine there. On the new clock both stay as far into the STOP as they were, or move to its end when the STOP is shorter. Practice keeps the notes selected on the default chart and moves the start and end of the range and its loop preview with the chosen clock. The blocks before the range take their branches by the values practice starts with. Practice follows the selected tempo through a negative BPM and resets the reversal on each loop. Seeking resumes BGM up to and including the reversal tick. Scroll REMOVE maps the selected times to constant-speed beats. ADD and SOFTLANDING keep their draws at the same measure positions. The chosen path can introduce or remove an LR2 reversal. A replay records the effective reversal and its activation. The play fingerprint can identify reversals unique to an alternative branch through `conditionalReversals`. A negative STOP uses LR2’s unset slot. Channel 02 can resize measures starting at or after the decision. Earlier measures keep their original lengths, and a line for one is ignored in every branch, `#DEFAULT` included, so the song list and the fingerprint read the chart the play does. A BPM, STOP or SCROLL object that a branch places before the block's position cannot depend on the choice either: that of the `#DEFAULT` branch, in play until then, holds whatever branch is taken, and those of the other branches are ignored. The selected timeline drives channel 99 text, browser scroll and speed mapping and BGA cues. The browser loads candidate BGA assets before the choice. **[I]**
- Of several BPM changes, STOPs, SCROLL or SPEED objects at one position, the later line of the file counts, as in a chart without the blocks: a branch replaces what stands above it, and a line below the block replaces what the branch has. The same goes for lines that set the length of one measure, whichever block is played first. A bmson block has no lines to go by, so a BPM change of its branch replaces the chart's on the same pulse, and their stops add up. **[I]**
- The volume changes (`97` / `98`) and `#EXRANKxx` changes (`A0`) in a branch apply when the play takes that branch, and those outside the blocks move with the tempo of the branches taken. In a two-player play both players follow the 1P player's. A volume change at a block applies before the sounds there. Only LR2 judges by `#EXRANKxx`, but a replay records the changes of the branches taken under every ruleset. **[I]**
- A press that judges no note plays the keysound the judge ruleset picks among the notes in play on the lane, invisible objects included. A note of a branch not in play is passed over. **[I]**
- A FREE ZONE is judged by the inner notes of the branches in play. Where several blocks decide how far a zone goes, or have the zone and the tap apart, a tap belongs to the zone the branches taken make, as in the chart written without the blocks. A zone that starts where a press ahead of its block judged a tap stays out. One that was over before the block keeps its end, whatever end the branch has for it, and the taps after that end are ordinary notes; one that still goes on ends at the block at the earliest, and a tap at the block is not in it unless the branch has it there. The columns show the FREE ZONEs of the branches in play, those that nobody judges (`17` / `27`) included. A long note judged before a block, let go or held to its tail, keeps the tail it was judged at, even if the branch taken changes the tempo. One hit before the block whose tail the new tempo would bring to before its head ends right after the head. **[I]**
- The play is as long as the branches in play: it ends as the same chart written without the block would. A block whose other branches hold objects can still bring them in, so the play goes on at least until it is decided. **[I]**
- Evaluation timing stays at Level 3 (playable). `conditional-audio.test.ts` covers early hits, held long notes, scheduled audio and replay simulation. In Chromium, `conditional-clock.spec.ts` checks the recorded AUTO choices and which buffers start. Before the scheduler change, at 240 BPM, the three branch starts lagged the expected times relative to the first scheduled BGM by 0, 24 and 10.7 ms in one run and 0, 13.3 and 16 ms in another. With the full workspace tests running concurrently, a third run measured 0, 34.7 and 0 ms. The probe uses the later of the requested start and the audio context clock at dispatch. The play loop now shortens the wait before a decision without choosing ahead of the audio clock. In three standalone Chromium runs after the change, the offsets were 0, 2.7 and 0 ms in each run. These observations measure scheduling only. They do not bound latency under other loads or measure speaker output. The [native AUTO comparison](./chart-semantics.md#reference-runs) found that 1.0.4 ignores branch-local BMS timing channels 02, 03, 08, 09 and SC. The recalculation above describes Be-Music.
- `RATE` is the EX score over the maximum EX score of the chart with its `#DEFAULT` branches (of the player's own side in a two-player play), as in the result: every judgment counts, so a CN or HCN counts twice. `POOR` counts empty POORs too, `MISS` is the BP as Be-Music counts it (BAD, POOR and empty POOR), and `GAUGE` is the gauge's value. `LAMP` numbers the clear lamps in beatoraja's order, from 0 (NO PLAY) to 10 (MAX), and the host gives it from the player's best when play starts (`PlayerOptions.conditionalLamp`). **[I]**
- The replay records the branch each block took and the `LAMP` the play started with, and re-judging under any ruleset plays those branches ([Replay](../replay.md)). A replay played back takes the recorded branches (`PlayerOptions.conditionalSelections`, and `conditionalSelections2P` for the 2P player).
- Be-Music Play and the terminal player play the branches. The play screen draws the notes of the branches in play only, and a replay's ghost those of the branches the replay took. Be-Music Play gives `LAMP` from the chart's best record under the selected judge ruleset; the terminal player keeps no records, so its `LAMP` is 0. **[I]**

## BGA overflow

`#BGAOVERFLOW` (bmson `bga.overflow`) lets a large BGA image spill out of its frame over the screen.

- **Declaration.** `0` turns it off, `1` turns it on, and `Y` turns it on and lets the image spill above the frame too. Any other value says nothing. bmson's `bga.overflow` is `true`, `false` or `{ enabled, base_width, base_height, center }`: `center` lets the image spill above the frame, and the base size replaces the 256 x 256 canvas. A declaration wins over the guess. **[C]**
- **Guess.** Without a declaration, the BGA overflows when every `#BMP` is a `.bmp` file, the images include a 256 x 256 one and a larger one, and the oldest file directly in the song folder dates from 2010 or earlier. **[C]** Be-Music knows a file's date only when the file came with it (a `File`); bytes already read into memory have none. A folder without a dated file never passes, and a missing date can only make the guess fail. The year boundary is taken in UTC. **[I]**
- **Placement.** An image larger than the base canvas keeps its scale against the canvas the BGA frame stands for. It is centred horizontally against the frame's top edge, or centred on the frame both ways when it may spill above it. Only the screen clips it. An image that fits the canvas, a `#BGAxx` sub-region and a video are placed as before. **[I]**
- **Layering.** The overflowing BGA draws over the skin's decorations and under the notes. With a beatoraja skin it goes in at the skin's note anchor, under the bar lines and notes. Judgments and combos drawn after the anchor stay on top. With an LR2 or built-in skin it goes over the skin layer and under the lanes, notes and overlays, so an LR2 skin's judgement and combo images, which belong to the skin layer, draw under it. **[I]**
- Be-Music places SUD+, HID+ and LIFT covers behind the overflowing BGA and clips notes in those regions. For beatoraja skins it recognizes slider types 4 and 5, lane cover offsets and declared hidden and lift covers. Custom artwork may still obscure the BGA. **[I]**

## Key modes and the foot pedal

- **`#4K` / `#6K` / `#8K`.** Following `GetBMSInput` in [Qwilight 6d3887f](https://github.com/thenist/Qwilight/blob/6d3887f6688a1f97c1fbe2bffd28feaedc9920b6/Qwilight/Compiler/BMSCompiler.cs#L1060-L1156), 4K uses `11 12 14 15` and 6K uses `11 12 13 15 18 19` from left to right. When both occur, 4K wins as in `GetInputMode`. That revision has no 8K header. For 8K we follow the UE-style fixture in [bmz-player 568875e](https://github.com/hyrorre/bmz-player/blob/568875e6a8bb40a49e61e594b36bce95ea162675/crates/bmz-chart/src/import/bms_rs_adapter/tests.rs#L310-L415), using `16 11 12 13 14 15 18 19`. When 8K conflicts with another declaration the later one wins. **[I]**
- **Play and conversion.** The layout uses `generic-Nkeys`, including empty columns. Play ignores unmapped lane objects. The bmson writer rejects charts containing them. 4K and 6K move from Level 2 to 3 and 8K from Level 0 to 3. `generic-bmson-play.test.ts` compares manual and AUTO play. Reference players, touch, controllers and dedicated skins remain unverified.
- Dedicated skin types 22 and 23 remain unsupported.
- **DSC and FPP.** PMS takes precedence. BMS charts with a 1P key and a 2P scratch but no 2P keys or FREE ZONE use 26 as the pedal. The binding order is keys 1–7, pedal, scratch. **[I]**
- **nanasi.** With an empty second side and `FP` or `pedal` in the path, 17 and 57 play as pedal notes. Without a path, 17 keeps its FREE ZONE meaning. The default pedal key is B. Options → Keys → FOOTPEDAL configures all nine inputs independently. Hosts can use `laneKeys.footPedal.fp`. **[I]**

## `#OPTION` words

The words are read in any case, separated by whitespace or commas, several to a line; `-` and `_` inside a word are ignored (`display_invisible`). A value with a source prefix (`774:`, `charatbeatHDX:`) is never read as KaleidBeat words, so those declarations keep their meaning. A word KaleidBeat does not define gets the `unsupported-option` diagnostic and the rest of the line still applies. A word used through `#CHANGEOPTIONxx` is `initial-only-option`.

| Word               | Be-Music                                                                                                                                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CONSTANT`         | Draws the chart with the player's CONSTANT option on. The visible time is the white number at the start of the chart, held to 1–10000 ms: a hi-speed or cover change during play does not move it. When the player's own CONSTANT is on, its duration applies. **[I]** |
| `FORECAST`         | Shows the BPM-change warning.                                                                                                                                                                                                                                          |
| `DISPLAYINVISIBLE` | Draws invisible objects.                                                                                                                                                                                                                                               |
| `STRICTMINE`       | The first mine or potion in reach on a lane takes a key press, under every ruleset; see below.                                                                                                                                                                         |

A display word turns the aid on when the chart or the player asks for it. It does not change the player's stored option, and none of the three is an assist option in Be-Music.

### `STRICTMINE`

KaleidBeat sets a mine off the beatoraja way by default: only when the key is held as the mine crosses. Be-Music already follows the selected ruleset there. Under LR2's rule the first mine of a lane also takes a press, and goes off inside the early GREAT window.

`STRICTMINE` gives mines the press under every ruleset, and potions too: the first mine or potion in reach on a lane takes it.

```mermaid
flowchart TD
  press[Key press] --> front{Mine or potion up to 1 s ahead or still in late GREAT?}
  front -- no --> notes[The press judges notes as usual]
  front -- yes --> waiting{Unjudged note at or before it?}
  waiting -- yes --> notes
  waiting -- no --> taken["It takes the press. No note is judged, no empty POOR"]
  taken --> window{Inside the GREAT window?}
  window -- yes --> fire[It goes off]
  window -- no --> none[Nothing else happens]
  held[Key held as the object crosses] --> fire
```

- A note behind a mine cannot be hit until the mine has passed. A note at the same time as the mine, or before it, is judged as usual and the press does not set the mine off.
- KaleidBeat 1.0.4 includes presses just after the crossing (`format-header.html`, STRICTMINE). Be-Music uses the selected ruleset’s GREAT window, excluding both endpoints. The early bound uses the rank at the press and the late bound uses the rank at the crossing. **[I]**
- Only the first mine or potion of the lane is looked at. A lane whose long note is being held keeps its press.
- Holding through a mine or a potion works as without the word. Whether a mine counts a POOR stays with the ruleset.
- It is a gameplay option of the chart: `chartPlayOptions.options.strictMine` in a replay and `playOptions.strictMine` in the fingerprint.

## `.bmd` synthesis

In a `.bmd` chart a `#WAVxx` value is either a file name or a sound definition: one synthesizer note, written as letters with values. Be-Music renders each definition to PCM when the chart loads and plays it as it plays a sample, in the browser player, the terminal player and the offline audio renderer. [ADR 0057](../adr/0057-bmd-synthesis.md) has the design.

The manual does not say how KaleidBeat tells a definition from a file name. Be-Music reads a value as a definition when every token is a well-formed parameter in range, no letter repeats, `N` is given, and exactly one of `P` and `D` is. **[I]**

| Letter          | KaleidBeat                                                                                                     | Be-Music                                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `Pn`            | The program.                                                                                                   | Supported.                                                                                               |
| `D`             | A drum sound; `N` picks the instrument.                                                                        | Supported, on MIDI channel 10.                                                                           |
| `Bn`            | The bank. A bank the font lacks plays bank 0.                                                                  | Supported. A bank above 127 plays bank 0 too. **[I]**                                                    |
| `Nn`            | The note number.                                                                                               | Supported.                                                                                               |
| `Vn`            | The velocity.                                                                                                  | Supported. 100 when not written. **[I]**                                                                 |
| `Gn`            | The gate, in 1/192 of a whole note, timed by the BPM where the object is placed. Without it: a one-shot sound. | Supported; see [Length and tempo](#length-and-tempo).                                                    |
| `An`, `A t=v,…` | A fixed pan, or a pan curve.                                                                                   | Supported.                                                                                               |
| `W t=v,…`       | The pitch-bend curve in cents, for a sound with a gate.                                                        | Supported, with a gate only. The bend range widens to fit the curve.                                     |
| `E t=v,…`       | The volume curve (CC 11).                                                                                      | Supported.                                                                                               |
| `M t=v,…`       | The vibrato curve, with the Windows synthesizer (`gm.dls`) only.                                               | Not rendered: Be-Music plays a SoundFont, with which KaleidBeat does not apply it either.                |
| `C n=v,…`       | Controller values at the start of the sound.                                                                   | Supported. Reverb and chorus are heard only when the definition sets their sends (`C91`, `C93`). **[I]** |

A curve joins its points with straight lines; it holds the first value before the first point and the last value after the last. **[I]**

### Length and tempo

- A sound with a gate holds its key from its object to the point the gate's ticks end on the chart's timeline, rounded to the millisecond and at least 1 ms. Where the tempo does not change within the gate, this is the BPM where the object is placed, as the manual says; a BPM change, a STOP or a measure length inside the gate counts too. A sound that has started is not changed by what follows.
- The gate's curves (pan, pitch bend, volume) are rendered at the BPM that gives the gate that length. **[I]**
- Without a gate, a negative BPM counts by its size, and a BPM of zero gives the curves' ticks no length. A gate whose end the timeline never reaches has no length. **[I]**
- A sound without a gate holds its key until the instrument ends by itself, for at most four seconds. **[I]**
- A gate longer than 60 seconds is cut, and the release after the key is let go is rendered for at most 10 seconds. **[I]**
- One `#WAVxx` slot with a gate is a different sound for each length its gate lasts, so Be-Music renders it once for each. A slot with curves and no gate is rendered once for each BPM it is played at.
- A later object of a slot cuts the sound of an earlier one only when both gates last as long: the slot and the gate's length make one voice. Objects of one slot whose gates last different times sound together. A sound without a gate cuts per slot, as a sample does.
- The browser's Tempo option: **Pitch follows tempo (LR2)** plays a rendered sound faster or slower, as it plays a sample. **Keep pitch** renders it at the changed tempo instead of stretching it. **[I]**
- A stage of a NONSTOP course plays the sounds it plays alone, with its own `#SOUNDFONT` or the default font. FIT changes a stage's tempo as the Tempo option does: with **Pitch follows tempo (LR2)** the sound is rendered at the chart's own BPM and played faster or slower, and with **Keep pitch** it is rendered at the changed tempo. **[I]**

### SoundFont

KaleidBeat picks the font in this order: the launcher's override, the chart's `#SOUNDFONT` (looked up in the chart folder, then in KaleidBeat's system folder), the font selected in the launcher. Its own font is GeneralUser GS 2.0.3.

Be-Music has no launcher and no system folder, and picks the first of these that loads: **[I]**

| Order | Font                                              | Where                                                                                        |
| ----- | ------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1     | The file `#SOUNDFONT` names, in the chart folder. | Every player.                                                                                |
| 2     | The file given with `--soundfont`.                | The terminal player and the offline audio renderer.                                          |
| 3     | GeneralUser GS 2.0.3, as Be-Music serves it.      | Every player. Fetched on first use and cached; see [ADR 0057](../adr/0057-bmd-synthesis.md). |

When no font loads, the synthesized sounds stay silent and the player logs a warning. The Node players also take the default font from the file `BE_MUSIC_SOUNDFONT` names, or from the address in `BE_MUSIC_SOUNDFONT_URL`.

### Other choices

- `#VOLWAV` applies to a synthesized sound. `#WAVCMD` and `#EXWAV` do not: they name operations on a sample file. **[I]**
- A rendered sound is 6 dB below the synthesizer's output, the headroom the manual gives synthesized sounds against clipping.
- The select screen's preview of a chart without a preview file plays the synthesized sounds too, rendered as a play renders them. The PRACTICE bar auditions play them too, at the tempo of the practice.

## Replays and fingerprints

- **Replay.** New values: `lnMode: 4`; the note type `potion` with `recovery`; `chartPlayOptions.options.strictMine`; `zone` on the `freezone` note of a judged FREE ZONE and `zoneInner` on its inner notes. Dummies are not recorded. The replay version stays `0`, and the play-option program keeps its version: a build that did not know `STRICTMINE` never recorded it.
- **Fingerprint.** A potion is listed among `mines` with a negative `damage` (its recovery). `STRICTMINE` adds `playOptions.strictMine`. Long-note modes 2, 3 and 4 that come from `#CNOBJ`, `#HCNOBJ` and `#HLNOBJ`, and bmson's `ln_type` and `t` 4, are the notes' `ln`. Each `SF`–`SI` object is listed among `notes` with its channel as the `lane`, and with `zoneEnd` when it is the `#LNOBJ` object that ends a zone. Dummies and `ST` bar lines are left out. A bmson chart's `potion_notes`, `judge_rank_events` and `speed_events` are listed as the BMS objects they stand for. A chart that uses none of these keeps its fingerprint.
- **Verification.** A replay's judged zones are compared with the document's `SF`–`SI` objects: the zones are built again from the objects by the rules above, and each recorded zone must have the lane, start and end of one of them, with none left out. A recorded tap must be marked as an inner note exactly when it is one. Where the document cannot tell two readings apart (objects one beat apart across a measure whose length it rounds, or two objects of a channel at one position), either is accepted.
- A replay viewed on a re-arranged chart does not move the dummies with it.
- Synthesis changes neither: a replay and a fingerprint hold the `#WAVxx` text as they hold a file name, and no rendered audio.
- **Scoreboard.** The manual says KaleidBeat sends no `.bmd` score to its ranking. Be-Music sends them; the replay marks the chart (`chart.bmd: true`), and the Scoreboard ranks such a play like any other and labels it `.bmd`. See [the Scoreboard specification](../scoreboard.md).

## Open questions

- FOOTPEDAL uses skin type 19. Be-Music tries 9KEYS, 14KEYS and 10KEYS in that order if type 19 is missing. The manual lists these layouts but does not specify their priority. **[I]**
- A synthesized sound was not compared with KaleidBeat's by ear or by measurement. The synthesizer, the compressed font and the output level differ.
