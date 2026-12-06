---
'@be-music/player-browser': minor
---

A play can compensate the audio output latency. The play clocks run on `AudioContext.currentTime`, ahead of the speakers by the output latency (a few milliseconds over a cable, often more than 100 ms over Bluetooth), so a note reaches the judgment line before its sound is heard. With `PlaySessionOptions.outputLatencyCompensation: 'auto'`, a play measures the latency before it starts and runs its judge and playfield clocks that far behind, so the notes and the judgment follow the sound that is heard. It is `'off'` by default, as in LR2 and beatoraja, which keeps keysounds in time with the BGM. `PlaySessionOptions.onOutputLatency` (`on.outputLatency` in the host API) reports the latency measured and applied as the play starts, with compensation on or off. `readOutputLatencySeconds` and `createOutputLatencySampler` (from `@be-music/player-browser/audio`) let a host show the live latency.
