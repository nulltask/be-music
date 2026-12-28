---
'@be-music/skin-beatoraja': minor
---

Read `len` and `ref` of an `image[]` as beatoraja does. A `len` above 1 splits the cells into that many groups, `ref` picks the group, and `timer` / `cycle` animate the cells inside it; `ref` used to pick a single cell, so a clear lamp with several cells a row showed another lamp. Without such a `len`, `ref` does nothing and every cell animates. `imageRefFrame` takes the elapsed time as a third argument for this.

Add `imageListIndex`, beatoraja's rule for every image list: a value past the end picks image 0 instead of the last image, and a negative value picks none. `imageRefFrame` follows it, and returns `undefined` for a negative value or a `len` above the number of cells.
