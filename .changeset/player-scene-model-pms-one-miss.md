---
'@be-music/player-scene-model': minor
---

Follow beatoraja's 9 KEY rule, which charges a note one miss at most: a BAD that leaves its note (`keepsNote`) breaks the combo without adding to the notes judged, and the `note-passed` event, or a seek's `passedNotes`, adds the note once it goes by (`PlayPassedNote`). Course results keep the run's `judgedNotes`.
