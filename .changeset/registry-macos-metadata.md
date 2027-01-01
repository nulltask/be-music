---
'@be-music/app-registry': patch
---

Stop registering the files macOS writes beside real ones as tracks of their own. A folder or ZIP from a Mac can hold `._name.bms`, `._name.wav` or a `__MACOSX` folder, and each `._name.bms` passed for a chart. The upload now leaves these files out, in folders, ZIPs and ZIPs inside them, and the check no longer reads one sent through the API as a chart.
