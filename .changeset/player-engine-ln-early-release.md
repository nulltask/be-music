---
'@be-music/player-engine': minor
---

An LN let go early under the beatoraja rules is judged when its tail passes, as in beatoraja 0.9.0: pressing the lane again before then resumes it with the judgment of its head. The release settled it at once before, as in 0.8.9, and a replay played by those rules is still judged by them. It also still does when the chart has another note inside the LN or at its tail, which beatoraja drops and Be-Music keeps.

New `PlayerPlaySettings.beatorajaRules` plays a chart by the rules of a named beatoraja release, and `resolveReplayBeatorajaRules` reads the release a replay was played by. A host that plays a replay back passes one to the other.
