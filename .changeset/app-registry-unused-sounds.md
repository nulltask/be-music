---
'@be-music/app-registry': patch
---

A chart is no longer reported as missing sounds, and left out of the distribution, over sound definitions it never plays. Authors often leave such definitions behind when they remove notes. Only the sounds that an object of the chart plays, in any `#RANDOM` or `#SWITCH` branch, have to be among the files.

A chart no longer plays without the sounds and images it names only inside a `#RANDOM` or `#SWITCH` branch. The release and the Bemuse export lacked these files, and a missing one was not reported. The Bemuse export also no longer leaves out a chart over a missing sound that it never plays.
