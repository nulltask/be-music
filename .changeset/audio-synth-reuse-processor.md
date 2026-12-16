---
'@be-music/audio-synth': patch
---

Render BMD sounds about ten times faster: `renderBMDSound` reuses one synthesizer per font, sample rate and effects setting instead of building a new one for every sound, which took longer than rendering a short sound. The samples are unchanged.
