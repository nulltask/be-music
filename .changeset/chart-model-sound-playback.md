---
'@be-music/chart-model': minor
---

New `listAutoPlaySounds`, `listPlayedVolumeChanges` and `createSoundVoiceResolver` answer what a chart that plays itself sounds and which sounds cut each other: an invisible note stays silent, nothing sounds past a negative-BPM reversal, a BMS slot has one voice, and a synthesized sound of a `.bmd` chart plays in the voice of its slot and the length of its gate. Every audio backend now reads these instead of putting the rules together itself.
