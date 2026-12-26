---
'@be-music/app-registry': patch
---

An upload whose completion failed after its parts were put together could never be completed, and the file had to be sent again. Trying again now completes it.

An update that kept a chart's earlier version beside the edited one, under a name sorted before it, gave the chart's ID to the earlier version, so courses and scores followed the wrong file. A chart that keeps its path now keeps its ID, and only the other charts are matched by their bytes.

`GET /v0/tracks/{id}` listed the add-ons of a main BMS that was taken down, though none of their files could be read. It leaves them out.

A reader paging through a catalog could get `catalog-changed` right after an update, as the snapshot it was reading was deleted when it was more than an hour old. The hour now runs from when a newer one replaced it.
