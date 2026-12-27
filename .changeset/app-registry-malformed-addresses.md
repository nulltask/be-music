---
'@be-music/app-registry': patch
---

Answer 404 for an address with a malformed percent-escape, such as `/artists/%` or a preview file, instead of 500. The pages of Artists, Teams and packages decoded their address twice, so an escaped `%` broke them too, and a `#%` fragment stopped the page's script.
