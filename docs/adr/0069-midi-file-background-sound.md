[日本語版](./0069-midi-file-background-sound.ja.md)

# Render a chart's `#MIDIFILE` before play and sound it from the chart's start

## Context

`#MIDIFILE` names a MIDI file that plays as a chart's background music. BM98 introduced it, and BMSV, DDR, RDM, IIDXv and HDX support it [C]. The [command memo](https://hitkey.nekokan.dyndns.info/cmds.htm#CDDA) says that the sound depends on the hardware, that a software synthesizer delays it, and that BMS authors should avoid it. It says nothing about where the file starts, which tempo it follows, what happens at its end, or how loud it is. LR2 [C] and beatoraja [V] do not play the command, so neither settles those questions, and none of the 5,344 charts of the [corpus scan](../research/historical-bms-commands.md) uses it. ([C] and [V] are the [evidence labels](../format-compat.md#13-evidence-labels).)

Be-Music kept the value and played nothing. It has since gained a synthesizer, a default SoundFont and a way to play synthesized sounds, for `.bmd` charts ([ADR 0057](./0057-bmd-synthesis.md)). That way renders each sound to PCM before play. A `.bmd` sound is one note; a MIDI file is a whole song, so we measured whether it still fits. Node on an Apple silicon Mac rendered a dense song (up to 136 voices) with GeneralUser GS at 48 kHz, reverb and chorus on:

| Song  | Main thread | Worker    | PCM    |
| ----- | ----------- | --------- | ------ |
| 40 s  | 1.3–1.9 s   | 1.6–3.3 s | 15 MB  |
| 5 min | 15 s        | 9.6 s     | 116 MB |

The machine was busy with other work during the runs, so read the times as upper estimates. While the worker rendered five minutes, the main thread never stalled for more than 3 ms. The PCM is as large as that of a five-minute BGM file once decoded.

## Decision

**Render the whole file to PCM before play, as ADR 0057 does for `.bmd` sounds.** `renderMIDIFile` (`@be-music/audio-synth`) does it, with the fonts in the order `.bmd` sounds use: the chart's `#SOUNDFONT`, then the `--soundfont` of a Node player, then the default font. The browser renders in its worker pool; without workers, and in Node, the render yields every quarter second of sound. The browser keeps the last play's render, so a retry or another difficulty of the same track starts at once.

**Hand the result to the engine as a sound of the audio session, not of the chart.** `AudioSession.backgroundSounds` lists it, and the engine plays it from the cursor that plays the chart's background sounds, so pausing, seeking, restarting and starting partway work as they do for a long `#WAVxx`. The judge core, the note list, the end of the chart, the replay and the fingerprint never see it.

```mermaid
flowchart LR
  chart["#MIDIFILE"] --> plan["Resolve the file<br/>in the chart folder"]
  font["#SOUNDFONT, --soundfont<br/>or the default font"] --> render[renderMIDIFile]
  plan --> render
  render --> pcm[PCM]
  pcm --> session["AudioSession.backgroundSounds"]
  session --> cursor[Engine's background cursor]
  pcm --> offline[Offline renderer]
```

**Settle what no reference defines with the narrowest reading: the file is a BGM that someone rendered beforehand and placed at the start of the chart.** Every answer below is a Be-Music choice.

| Question                       | Behavior                                                                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start                          | Second 0 of the chart, the start of measure 000. A leading rest in the file stays.                                                                                                                               |
| Tempo                          | The file's own tempo map. The chart's BPM changes and STOPs do not move it.                                                                                                                                      |
| End                            | It plays once; loop points are ignored. It neither extends nor cuts the chart, and a file longer than the chart rings on as a long BGM does. At most 15 minutes are rendered.                                    |
| Pause, seek, restart           | It stops and moves with the chart's clock. A seek or a PRACTICE range that starts partway enters the file at the same second.                                                                                    |
| Tempo option, FIT              | With **Pitch follows tempo** it plays faster or slower as samples do. With **Keep pitch** it is rendered at the play tempo.                                                                                      |
| NONSTOP                        | Each stage's file starts where that stage's second 0 falls, at the stage's rate and through the stage's fades. When the course cuts the stage's opening, the file starts partway.                                |
| Volume                         | The BGM bus. `#VOLWAV` and the dynamic BGM volume (channel `97`) apply, as they do to a sound on channel `01`. The level is the synthesizer's own, and loudness normalization measures it with the other sounds. |
| `#WAVxx` BGM in the same chart | Both play.                                                                                                                                                                                                       |
| Several `#MIDIFILE` lines      | The last one wins, as for any header.                                                                                                                                                                            |
| File lookup                    | The chart's folder, ignoring case. `#PATH_WAV` does not apply.                                                                                                                                                   |

**Play on without it.** A file that is missing or is not MIDI, or a font that cannot be loaded, logs a warning, and the chart plays without the music. The font is looked up only once the file is found, so a chart with a missing file never downloads one.

## Consequences

- The first play of a chart with a long MIDI file waits for the render, some ten seconds for five minutes of music. A play without the file kept in memory, such as one at another tempo with **Keep pitch**, waits again.
- The first play may also download the default font (8.5 MB).
- The music sounds as Be-Music's SoundFont makes it, not as the author's sound module did.
- The browser's PRACTICE previews, which play a few bars, leave the file out. The 30-second preview of a chart without a preview file includes it.
- The Registry delivers the MIDI file and the chart's own font, untrimmed, because the file may use any instrument. The previews it generates leave the music out: its Container has no default font and no network to fetch one.
- The terminal player waits for the file to end after the chart, as it does for its other sounds.

## Considered options

- **Synthesize while the chart plays**, in an audio worklet or in chunks from a worker. A play would start sooner and hold less memory. But seeking would have to replay the file's controller state, the tail, the loudness measurement and the offline renderer would need another path, and a slow machine would drop out mid-song instead of loading longer. The measurements do not call for it.
- **Turn the file's notes into chart events.** They would follow the chart's BPM, but they would enter the event list that the fingerprint, the replay and the note count read, and the file has a tempo map of its own.
- **Read the file with a general-purpose MIDI parser from another package.** `spessasynth_core`, which already synthesizes `.bmd` sounds, has a parser of its own (`BasicMIDI`), and its sequencer takes what that parser returns. Another parser would add a dependency, and we would have to convert its result to `BasicMIDI` or write a sequencer that handles tempo changes and controllers. We therefore did not compare other parsers.
- **Loop the file until the chart ends.** No reference documents it, and a BGM in `#WAVxx` does not loop.
- **Lower it by the 6 dB headroom of `.bmd` sounds.** That headroom exists because many `.bmd` sounds overlap. A MIDI file is one mix.
