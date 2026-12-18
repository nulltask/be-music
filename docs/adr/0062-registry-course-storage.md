[日本語版](./0062-registry-course-storage.ja.md)

# Keep a Registry Course by its ID and revision, apart from the player's own courses

## Context

Be-Music Play kept an added Registry Course with the courses the player made, in the course maker's `.lr2crs` record. That format has no room for where a course came from, so after a reload a Registry Course was listed as one of the player's own (MY DAN and the like). Its stages also needed an MD5, and nothing said which revision was kept or that the Registry had published a newer one.

## Decision

- Keep each added Registry Course in its own IndexedDB database, `be-music-registry-courses`, keyed by its issuer (the Registry's origin) and Course ID.
- A record holds the revision number, the `courseFingerprint` and the definition as the Registry published it. Play reads the course from that definition again each time it loads the record. The course maker's record and `.lr2crs` play no part.
- List the saved Courses under the Registry's course folders (EXPERT, DAN, NONSTOP), never among the player's own.
- Once a session, ask this page's Registry for each of its Courses' current revision. When it is newer, the select screen offers it under the cursor. Only the player's choice replaces the saved revision, and adding the Course again from the Registry does the same.
- Records stay keyed by the course fingerprint, so a new revision starts its own records and ranking.

```mermaid
flowchart LR
  add[Add from the Registry] --> store[(be-music-registry-courses)]
  store --> folders[Registry course folders]
  check[Session check] --> newer{Newer revision?}
  newer -- yes --> offer[Offer on the select screen]
  offer -- player updates --> store
```

## Consequences

- A Registry Course stays a Registry Course across reloads, and a stage known only by its SHA-256 can be kept.
- A Course added before this change was saved as one of the player's own courses and stays there. Play was not released, so no migration reads it back.
- The course maker no longer keeps courses from elsewhere: `CourseMaker.addCourse`, `isAddedCourse` and `resolveAddedCourseFolders` are gone from `@be-music/player-browser`.

## Considered options

- **Keep the courses in the course maker's record, with a source column.** One store for every course, but the course maker would carry Registry fields and keep the MD5-only `.lr2crs` format at its centre.
- **Take a newer revision on its own.** Always current, but a player's records and ranking would move to another course without their say.
