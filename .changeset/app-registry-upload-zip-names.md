---
'@be-music/app-registry': patch
---

Accept a ZIP with Japanese file names that was made without UTF-8 names, as macOS and older Windows archivers make them. The upload page read such names as Latin-1, so it refused the ZIP over a "control character" or stored garbled names, and the charts' sounds and images were reported missing. The page now reads names as the player does.
