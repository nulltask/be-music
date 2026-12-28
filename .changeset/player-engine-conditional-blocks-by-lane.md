---
'@be-music/player-engine': patch
---

Prepare a chart with many `#CONDITIONAL` blocks sooner. The whole chart was worked out and compared again for every branch of every block. A branch is now worked out and compared only on the lanes its block has objects on, except where one lane can change another (a FREE ZONE, `#4K` and its like, an inferred `#LNTYPE`, bmson). On 4,000-note charts with 50 to 200 blocks, working out the branches takes from a quarter to a thirtieth of the CPU time it did, and the charts play the same.
