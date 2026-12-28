---
'@be-music/app-play': minor
---

Add Courses and difficulty tables from the Be-Music Registry. A `/library/add?type=course|table&id=…` link adds a published Course under the Registry's course folders, or a difficulty table with its courses to the tables in Options.

- A Course is kept on the device by its Registry, Course ID and revision. When the Registry publishes a newer revision, the select screen offers it under the cursor, and the saved revision changes only when you take it. The same panel removes the Course from the library.
- A play link, `?course=<course ID | course URL>`, opens the select screen on the course without adding it to the library or starting it. The course stays in Recent.
- Stages missing from the library are looked up on the Registry, by MD5 or SHA-256, and loaded when the course starts, both for a Course and for a course of a difficulty table added from the Registry. The loading overlay counts the stages read and has a Cancel button (or press Escape).
- A course that does not open, or whose stage fails to load, says why in a dialog, with Try again when the failure may pass.
- The difficulty table settings link to the Registry's course editor when online services are enabled.
