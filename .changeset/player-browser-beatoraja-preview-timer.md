---
'@be-music/player-browser': patch
---

Fix ModernChic showing "Pattern Preview..." on its lanes for the whole play: the beatoraja play screen started timer 141 with the scene and never stopped it, while beatoraja runs it only during its chart preview, as the chart loads with START or SELECT held. Be-Music has no such preview, so the timer now stays off, and the lane dividers open at READY as the skin draws them.
