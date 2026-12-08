---
'@be-music/player-browser': patch
---

Fix a recording that fades out ending on a half-faded or unfaded frame when the scene renders slowly: the recorder now captures the fully faded frame when the fade ends, whatever the render rate, and keeps it even when the audio clock has not moved past the previous frame, and `fadeOutRecording` returns a promise that resolves once that frame is recorded.
