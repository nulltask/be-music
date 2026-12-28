[日本語版](./0060-built-in-search-whole-library.ja.md)

# Search the whole library from any folder on the built-in select screen

## Context

A search on the select screen lists every chart of the library that matches at the root, and filters the open folder below it, as LR2 and beatoraja do. With the built-in screen's categories ([ADR 0058](./0058-select-tree-per-skin-family.md)), a player is usually inside a category (a creator, a level), and a search there could not find a chart of any other folder.

## Decision

- On the built-in screen, a search lists every chart of the library that matches, from any depth (`Library.searchWholeLibrary`). A chart filter expression (`?…`) does too.
- On the LR2 and beatoraja screens, a search keeps its reference scope: the whole library at the root, the open folder below it.

```mermaid
flowchart TD
  s[Search text] --> fam{Built-in screen?}
  fam -- yes --> all[Whole library]
  fam -- no --> depth{At the root?}
  depth -- yes --> all
  depth -- no --> open[Open folder]
```

## Consequences

- The search no longer narrows to a folder on the built-in screen; a player who wants that opens the folder and sorts or filters it.
- Charts only tried are found by a search too, though Library does not list them.
- The results are one flat list. Grouping them (library, recent plays, the Registry) and searching the Registry are left to a later change. (Since done: a text search lists the library first, then sections for recent plays, other sources and tables, and the Registry.)

## Considered options

- **Keep the folder scope.** Matches LR2 and beatoraja, but a search inside a category would miss most charts.
- **Leave the category before searching.** Moves the cursor and loses the folder the player was in.
