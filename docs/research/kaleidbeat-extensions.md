[日本語](./kaleidbeat-extensions.ja.md)

# KaleidBeat extensions (`.bmc`, `.bmd`)

Investigated on 2026-12-15. This note records what KaleidBeat adds to BMS, what Be-Music does with each addition, and what is still unknown.

## Sources

- The manual bundled with KaleidBeat: `documents/format-header.html` (headers), `documents/format-channel.html` (channels) and `documents/format-bmd.html` (the `.bmd` dialect).
- What the manual states is **[C]** in terms of the [compatibility evidence labels](../format-compat.md#13-evidence-labels): documented by the author. Details the manual leaves out (the order of precedence, the reach of a window, what a press does) are described as KaleidBeat plays them. A choice that is Be-Music's own is marked **[I]**.
- LR2 and beatoraja define none of these commands. Where a KaleidBeat feature touches a rule they do define (mines, long notes, key-mode detection), Be-Music keeps the LR2 or beatoraja rule and adds the KaleidBeat behaviour next to it.

## File types

| File   | What it is                                                                                                                               | Be-Music                                                                                                                                  |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `.bmc` | A BMS file that uses KaleidBeat's own commands. The extension keeps other players from loading it and playing every branch at once.      | Read as BMS. The browser and terminal players accept the extension.                                                                       |
| `.bmd` | A BMS dialect for charts whose sounds are synthesized: object IDs are always base 62, `;` starts a comment, object data may hold spaces. | Read with those rules (`parseBMS(text, { bmd: true })`, kept as `bms.bmd`) and written back in the same dialect. No sound is synthesized. |

The Registry's scanner and manifest do not list `.bmc` and `.bmd` yet.

## Headers

| Header                                                                                                   | KaleidBeat                                                                         | Be-Music                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#CNOBJ`, `#HCNOBJ`, `#HLNOBJ`                                                                           | `#LNOBJ` for a CN, an HCN and an HLN.                                              | Supported. The long note that ends on such an object has mode 2, 3 or 4, whatever `#LNMODE` says. Each header names one ID and a later line replaces an earlier one; an ID named by several is the `#HLNOBJ` first, then the `#HCNOBJ`, the `#CNOBJ` and the `#LNOBJ`. Every line is kept in `bms.cnObjs` / `hcnObjs` / `hlnObjs`. |
| `#LNMODE 4`                                                                                              | HLN: an HCN whose end is not judged.                                               | Supported; see [HLN](#hln).                                                                                                                                                                                                                                                                                                        |
| `#OPTION <word> ...`                                                                                     | `CONSTANT`, `FORECAST`, `DISPLAYINVISIBLE`, `STRICTMINE`.                          | Supported; see [`#OPTION` words](#option-words).                                                                                                                                                                                                                                                                                   |
| `#CONDITIONAL` … `#ENDCONDITIONAL` (`#WHEN`, `#ELSEWHEN`, `#DEFAULT`)                                    | Branches chosen during play from live values such as the combo or the gauge.       | Kept in `bms.controlFlow` and written back. Only the first `#DEFAULT` block is played; the chart gets the `unsupported-conditional` diagnostic.                                                                                                                                                                                    |
| `#LOADINGFILE`, `#READYFILE`                                                                             | Images for the loading and READY screens.                                          | Kept (`loadingFile`, `readyFile`); not shown.                                                                                                                                                                                                                                                                                      |
| `#DECIDEFILE`, `#PLAYSTOPFILE`, `#RESULTFILE`, `#RESULTCLEARFILE`, `#RESULTFAILFILE`, `#RESULTFIRSTFILE` | System sounds the chart supplies.                                                  | Kept (`decideFile`, `playStopFile`, `resultFile`, `resultClearFile`, `resultFailFile`, `resultFirstFile`); not played.                                                                                                                                                                                                             |
| `#SONGSOUNDMODE`                                                                                         | `EXCLUSIVE` or `MIX`: whether those sounds replace the player's or play with them. | Kept (`songSoundMode`); not used.                                                                                                                                                                                                                                                                                                  |
| `#BGAOVERFLOW`                                                                                           | Draws the BGA past its frame.                                                      | Kept (`bgaOverflow`); the BGA stays in its frame.                                                                                                                                                                                                                                                                                  |
| `#TARGETHASH`                                                                                            | The SHA-256 of the chart a difficulty patch belongs to.                            | Kept (`targetHash`); not used.                                                                                                                                                                                                                                                                                                     |
| `#SOUNDFONT`, `#WAVxx` with a synth definition (`.bmd`)                                                  | The SoundFont and the notes to synthesize.                                         | Kept (`soundFont`, and the `#WAVxx` text as a sample path). Nothing is synthesized; a definition gets the `unsupported-sound-definition` diagnostic and plays no sound.                                                                                                                                                            |
| `#MAKER`                                                                                                 | The chart's author.                                                                | Kept in `metadata.extras`, like any header Be-Music does not interpret.                                                                                                                                                                                                                                                            |

`#SPEEDxx` and channel `SP` are the Bemuse extension Be-Music already supports.

## Channels

`x` is the lane digit, `1`–`9`. None of these channels triggers a sample.

| Channel     | KaleidBeat                               | Be-Music                                                                                |
| ----------- | ---------------------------------------- | --------------------------------------------------------------------------------------- |
| `Fx` / `Gx` | Potion note (1P / 2P).                   | Supported; see [Potion notes](#potion-notes).                                           |
| `Hx` / `Ix` | Dummy note.                              | Supported; see [Dummy notes](#dummy-notes).                                             |
| `Jx` / `Kx` | Dummy long note, as start and end pairs. | Supported. An unpaired start is drawn as a dummy note.                                  |
| `Lx` / `Mx` | Dummy mine.                              | Supported.                                                                              |
| `Nx` / `Ox` | Dummy potion.                            | Supported.                                                                              |
| `ST`        | An extra bar line at the object.         | Supported: a bar line is drawn there. It does not change the measure structure.         |
| `SF` / `SH` | A FREE ZONE note (1P / 2P).              | Supported when the lane mode has a FREE ZONE: a zone one beat long on lane `17` / `27`. |
| `SG` / `SI` | A FREE ZONE long note, as pairs.         | Supported under the same condition.                                                     |

## HLN

An HLN is a long note with one judgment and no tail: letting go before the end costs nothing, and the note keeps the judgment of its head. Like an HCN, it moves the gauge while it passes the judgment line, up while its lane is held and down while it is not, and after it has been let go only a key that is down makes it gain. `#LNMODE 4` makes every long note of the chart one; `#HLNOBJ` makes one of the long note it ends.

| Ruleset                      | How an HLN plays                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------- |
| LR2                          | As an LN, early release included: LR2 rules have no gauge ticks to give it. **[I]**    |
| beatoraja                    | As above: the head judgment alone, kept on an early release, with the HCN gauge ticks. |
| That-Which-Must-Not-Be-Named | As an HCN. **[I]**                                                                     |

KaleidBeat plays an HLN the same way in each of its judge modes. It is counted as one note, like an LN, and drawn as an HCN. A replay records the mode as `lnMode: 4`.

## Potion notes

A potion is the opposite of a mine: it restores the gauge.

- The object value is the recovery in gauge percent, read as a number in the chart's object-ID base: base 36, or base 62 in a `#BASE 62` chart and in a `.bmd` chart. `00` is no object. KaleidBeat reads a mine's damage the same way; Be-Music keeps reading mine damage in base 36, as beatoraja does.
- It is taken when its lane is held as it crosses the judgment line. It changes no judgment, combo or score, is not counted as a note and gives no POOR. A potion that passes untaken is gone.
- The gauge rises by the raw value, up to its maximum, whatever the gauge type. In Be-Music a gauge that takes no recovery (a bmson chart whose TOTAL is 0 under the specification reading) does not rise. **[I]**
- It stays under the mine modifier REMOVE. LR2's EXTRA mode removes it, as it removes mines.
- AUTO play does not take potions.
- KaleidBeat draws a potion with the skin's potion image (`#SRC_POTION` / `#DST_POTION`), or with the mine image in inverted colours when the skin has none. Be-Music draws the mine image as it is.

## Dummy notes

A dummy object is drawn and never judged.

- Dummy notes and dummy long notes use the skin's note images and leave at the judgment line. Dummy mines and dummy potions never fire.
- They are not counted, change no judgment and play no sound.
- The lane options move them with the notes of their lane, as they move invisible objects.
- The mine modifier REMOVE removes dummy mines. LR2's EXTRA mode removes every dummy, as it removes mines.
- A dummy or a potion counts as a use of its lane when the lane mode is decided, as a note there does: a 5-key chart with a dummy on `H8` is a 7-key chart. Their `x7` is not a lane of these layouts and decides nothing.

## `#OPTION` words

The words are read in any case, separated by whitespace or commas, several to a line; `-` and `_` inside a word are ignored (`display_invisible`). A value with a source prefix (`774:`, `charatbeatHDX:`) is never read as KaleidBeat words, so those declarations keep their meaning. A word KaleidBeat does not define gets the `unsupported-option` diagnostic and the rest of the line still applies. A word used through `#CHANGEOPTIONxx` is `initial-only-option`.

| Word               | Be-Music                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CONSTANT`         | Draws the chart with the player's CONSTANT option on. The visible time is the player's current setting, not the value at the start of the chart as in KaleidBeat. **[I]** |
| `FORECAST`         | Shows the BPM-change warning.                                                                                                                                             |
| `DISPLAYINVISIBLE` | Draws invisible objects.                                                                                                                                                  |
| `STRICTMINE`       | The first mine or potion ahead of a lane takes a key press, under every ruleset; see below.                                                                               |

A display word turns the aid on when the chart or the player asks for it. It does not change the player's stored option, and none of the three is an assist option in Be-Music.

### `STRICTMINE`

KaleidBeat sets a mine off the beatoraja way by default: only when the key is held as the mine crosses. Be-Music already follows the selected ruleset there, and LR2 rules also set a mine off on a press ahead of it, inside the early GREAT window, without taking the press away from the notes.

`STRICTMINE` replaces the press rule under every ruleset: the first mine or potion ahead of a lane takes the press.

```mermaid
flowchart TD
  press[Key press] --> front{Mine or potion within 1 s ahead on the lane?}
  front -- no --> notes[The press judges notes as usual]
  front -- yes --> waiting{Unjudged note at or before it?}
  waiting -- yes --> notes
  waiting -- no --> taken["It takes the press. No note is judged, no empty POOR"]
  taken --> window{Inside the early GREAT window?}
  window -- yes --> fire[It goes off]
  window -- no --> none[Nothing else happens]
  held[Key held as the object crosses] --> fire
```

- A note behind a mine cannot be hit until the mine has passed. A note at the same time as the mine, or before it, is judged as usual and the press does not set the mine off.
- The window is the selected ruleset's own GREAT window, early side only, and the object must be strictly inside it.
- Only the first mine or potion of the lane is looked at. A lane whose long note is being held keeps its press.
- Holding through a mine or a potion works as without the word. Whether a mine counts a POOR stays with the ruleset.
- It is a gameplay option of the chart: `chartPlayOptions.options.strictMine` in a replay and `playOptions.strictMine` in the fingerprint.

## Replays and fingerprints

- **Replay.** New values: `lnMode: 4`; the note type `potion` with `recovery`; `chartPlayOptions.options.strictMine`. Dummies are not recorded. The replay version stays `0`, and the play-option program keeps its version: a build that did not know `STRICTMINE` never recorded it.
- **Fingerprint.** A potion is listed among `mines` with a negative `damage` (its recovery). `STRICTMINE` adds `playOptions.strictMine`. Long-note modes 2, 3 and 4 that come from `#CNOBJ`, `#HCNOBJ` and `#HLNOBJ` are the notes' `ln`. Dummies, `ST` bar lines and the FREE ZONE notes of `SF`–`SI` are left out. A chart that uses none of these keeps its fingerprint.
- **Verification.** A replay's FREE ZONE notes that the fingerprint document has nothing for are not compared.
- A replay viewed on a re-arranged chart does not move the dummies with it.

## Open questions

- A FREE ZONE in KaleidBeat is one judged note: it is a PGREAT when every note inside it was hit, a GREAT when it was pressed at all and a miss otherwise, and the notes inside it are not counted on their own. Be-Music keeps its own FREE ZONE rule for `SF`–`SI`, as for `17` / `27`: the zone has no judging effect.
- KaleidBeat merges FREE ZONE objects that overlap on a lane into one zone, and ends a zone on the `#LNOBJ` object that follows it. Be-Music gives each `SF` / `SH` object its own beat.
- KaleidBeat also reads the older headers `#ENABLECONSTANT`, `#ENABLEFORECAST`, `#DISPLAYINVISIBLE` and `#STRICTMINE` as the `#OPTION` words, and `#4K` / `#6K` as key-mode overrides. Be-Music keeps them as unknown headers.
- `#CONDITIONAL` needs the judge core and the replay to carry live conditions.
- The chart's own system sounds and loading images, `#BGAOVERFLOW` and `.bmd` synthesis are not implemented.
- A potion has no image of its own.
- `CONSTANT` does not fix the visible time at the start of the chart.
