---
'@be-music/app-registry': patch
---

A chart no longer plays without the sounds and images it names only inside a `#RANDOM` or `#SWITCH` branch. The scan read only the definitions outside the branches, so the release and the Bemuse export lacked these files, and a missing one was not reported. Every branch is now read, and a sound that an object plays must be among the files. The Bemuse export also no longer leaves out a chart over a missing sound that it never plays.
