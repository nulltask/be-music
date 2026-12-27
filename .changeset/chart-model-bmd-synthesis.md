---
'@be-music/chart-model': minor
---

Add `planBMDSynthesis`, which lists the sounds a KaleidBeat `.bmd` chart asks a synthesizer for (one for each definition and each length its gate lasts) with the voice each object plays in, `isBMDSoundTempoDependent`, `bmdGateMilliseconds` and `bmdVoiceKey`. A gate lasts from its object to the point its ticks end on the chart's timeline, so a BPM change inside it counts; the voice is the `#WAVxx` slot and the gate's length. A slot listed in `resources.wavSynthesis` plays the sound given there, so a NONSTOP chart keeps the sounds and the SoundFonts of its BMD stages.
