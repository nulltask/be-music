---
'@be-music/player-browser': minor
---

Notes reached the judgment line, and were judged on time, before their sound was heard: the play clocks ran on `AudioContext.currentTime`, ahead of the speakers by the output latency (a few milliseconds over a cable, often more than 100 ms over Bluetooth). A play now measures the latency before it starts and runs its judge and playfield clocks that far behind, so the notes and the judgment follow the sound that is heard. `PlaySessionOptions.outputLatencyCompensation` (`'auto'` by default, or `'off'`) selects it, and `PlaySessionOptions.onOutputLatency` (`on.outputLatency` in the host API) reports the latency measured and applied as the play starts. `readOutputLatencySeconds` and `createOutputLatencySampler` (from `@be-music/player-browser/audio`) let a host show the live latency.
