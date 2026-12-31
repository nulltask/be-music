---
'@be-music/app-play': patch
---

A play link from the Be-Music Registry opens on its chart, or says why it cannot:

- A chart file that could not be downloaded was reported as a release that does not exist, or not at all. The dialog now gives the actual reason, with Try again where it may pass.
- The page showed nothing while the library was read, and a library that did not answer kept the link from opening. The loading overlay and its Cancel button now show from the start, and the link opens after 10 seconds at most without the library.
- A chart that only another profile of the release delivers, or that needs no Opus in a release that does, now opens.
- The cursor could stay off the linked chart or course when the library was listed again meanwhile.
