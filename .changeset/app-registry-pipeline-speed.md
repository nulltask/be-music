---
'@be-music/app-registry': patch
---

Make the scan, the preparation and the publication of a draft faster. Sounds and images convert in batches: one FFmpeg process takes up to eight files, each by all of its recipes, instead of one process for each file and recipe, which converted keysounds about three times faster in the converter image. The preparation reads the files it stored back from memory or a bundle instead of a request each, makes the ZIPs and the Bemuse export at once while the videos convert, and publishes without checking again the blobs it just stored; a draft of 600 keysounds prepared in half the time in Miniflare. Publishing checks the blobs several at a time, a scan's preparation runs in the same Workflow instance, and the draft page reads itself again every two seconds.
