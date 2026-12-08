---
'@be-music/app-play': minor
---

Open Registry add links for Courses and difficulty tables (`/library/add?type=course|table&id=…`): a published Course joins the player's courses as it was published, and a difficulty table joins the tables in Options with its courses. A Course with a stage that has no MD5 is refused, since the player cannot keep it.
