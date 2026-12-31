---
'@be-music/app-registry': patch
---

A registration no longer loses its files while it waits on somebody else. The hourly cleanup deleted the files of every draft untouched for 7 days and sent it back to the start, so an add-on that its main BMS's publisher approved after a week had nothing left to publish. The cleanup now keeps a draft that waits for an approval, a free preparation slot, an automatic publication, an owner or admin of its team, or a paused intake, and gives its author 7 days from when that wait ends.
