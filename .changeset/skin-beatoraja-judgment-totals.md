---
'@be-music/skin-beatoraja': minor
---

Leave the mine hits that LR2 counts as POORs out of the notes judged and the combo breaks (number 425). They stay in the POOR and BP numbers.

Take the play's own count of the notes judged (`BeatorajaScoreInput.judgedNotes`) for the numbers read from it. On 9 KEY a BAD leaves its note to be judged again, so the judgments do not add up to the notes.
