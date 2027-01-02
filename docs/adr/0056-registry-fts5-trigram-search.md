[日本語版](./0056-registry-fts5-trigram-search.ja.md)

# Search the Registry's lists through FTS5 trigram indexes

## Context

Each public list of the Registry (tracks, Packages, Courses, difficulty tables) keeps a normalized `search_text` column: the names it is searched by, NFKC-normalized and lowercased. A search matched any part of it with `LIKE '%…%'`. A leading wildcard cannot use an index, so every search read the whole table, and the front page's search (`/search`) reads four of them at once. The [Registry specification](../registry-spec.md) §8 asked to measure Japanese partial matching and D1's rows read before adding FTS.

Titles and artist names are often Japanese, so a search must find any part of the text without word boundaries. FTS5's default `unicode61` tokenizer splits on spaces and punctuation, so it cannot find `夜の歌` inside `白い夜の歌`.

## Decision

Index each list's `search_text` in an FTS5 table with the `trigram` tokenizer (`migrations/0017_search_fts.sql`): `tracks_search`, `packages_search`, `courses_search` and `difficulty_tables_search`, each with the columns `id` and `search_text`.

- **A search is split at its spaces**, and a row must hold every word, in any order. `search_text` joins a track's title, artist, genre and the subtitles of its charts, so `roop colorbar` finds the title `colorbar` by the artist `roop`.
- **A word of three or more characters** (code points) goes through the index as one phrase, `search_text : "…"`. A trigram phrase matches the text as a substring, as `LIKE` did, in any script.
- **A shorter word** keeps the `LIKE` over the stored column, since no trigram covers one or two characters. Both paths match a word as a substring (`src/browse/search-text.ts`).
- **A track's Publisher is matched by name as the search runs**: each word may also be in the handle or the display name of the track's Publisher, whose tracks are added to what the index finds (`trackSearchCondition`). Nothing is copied into `search_text`, so a rename or a transfer needs no update.
- **Triggers** on each source table insert, replace and delete the indexed row. A trigger finds the row by `id : "<id>"`, which the index covers too, so an update reads two rows rather than the whole table. A search names the `search_text` column, so it never matches an ID.

```mermaid
flowchart TD
  q[Each word of the normalized search] --> len{3 or more characters?}
  len -- yes --> fts["FTS5 MATCH on *_search"]
  len -- no --> like["LIKE on search_text"]
  fts --> rows[Rows that hold every word]
  like --> rows
```

## Consequences

- Searches with a word of three or more characters read only the rows the index finds; the list's order and cursor stay as they were (newest first), since the index only filters.
- The index stores each text again, plus its trigrams: more storage and writes for each change of a list's name.
- A migration that rebuilds `tracks`, `packages`, `courses` or `difficulty_tables` drops their triggers, and must create them again.
- D1's `export` does not support virtual tables. The Registry's backups rely on Time Travel ([Registry operations](../registry-operations.md)), which is not affected.
- A track search reads the Publishers once per word, which grow as slowly as the list of Artists below. Display names are stored as typed, so each word is compared as typed and as normalized.
- Migration 0035 added the subtitles of the tracks stored before. SQLite lower-cases only ASCII letters and has no NFKC, so a subtitle with full-width or other letters is found as normalized once the track is published again.
- Artists are still searched by `LIKE` over their handle and display name, which have no `search_text`; that list grows slowly.

## Considered options

- **Keep `LIKE`.** Simple and exact, but every search reads the whole table, and the front page's search reads four.
- **FTS5 with `unicode61`.** Smaller index, but it cannot find part of a Japanese word.
- **External-content FTS5 keyed by `rowid`.** Saves storage, but the source tables have text IDs, and their `rowid` can change when a table is rebuilt or vacuumed, which would leave the index pointing at the wrong rows.
