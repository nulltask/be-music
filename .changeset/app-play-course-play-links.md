---
'@be-music/app-play': minor
---

Add a play link for a Be-Music Registry Course, `?course=<course ID | course URL>`. It opens the select screen on the course without adding it to the library or starting it; the course stays in Recent, and the stages the library misses load from the Registry when it starts. A course that does not open says why in a dialog, with Try again when the failure may pass. A Course added to the library now loads its missing stages from the Registry the same way instead of staying greyed out, and a course whose stage fails to load says why instead of only not starting.
