---
'@be-music/chart-model': minor
---

Add `planBMDSynthesis`, which lists the sounds a KaleidBeat `.bmd` chart asks a synthesizer for (one for each definition and each length its gate lasts) with the voice each object plays in, `isBMDSoundTempoDependent`, `bmdGateMilliseconds` and `bmdVoiceKey`. A gate lasts from its object to the point its ticks end on the chart's timeline, so a BPM change inside it counts; the voice is the `#WAVxx` slot and the gate's length.
