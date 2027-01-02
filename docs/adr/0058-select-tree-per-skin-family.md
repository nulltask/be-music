[日本語版](./0058-select-tree-per-skin-family.ja.md)

# Arrange the select list by skin family: categories on the built-in screen, the references' trees on LR2 and beatoraja

## Context

The select list was one tree for every skin: the imported folders, the Bemuse servers, the course folders and the Be-Music Registry folder. A Registry release sat in one place under the Registry folder, by the route that listed it (Artist, Package), and a release opened by its own link sat under its artist, so the same release could appear under two folders, and a player had to know which route a chart came by to find it.

LR2 and beatoraja define their own select lists, which their skins draw with their own bar types; Be-Music follows them ([Reference compatibility](../../AGENTS.md)). Neither knows the Registry. The built-in skins are Be-Music's own, so their list is free to follow how a player looks for a chart.

## Decision

The select policy of each skin family (`SelectPolicy.layout`, `packages/player-browser/src/session/select/select-policy.ts`) picks the tree.

- **Built-in** (`layout: 'categories'`): fixed category folders at the root, in this order, each listed only when it holds something (Library always): Be-Music Registry, Library, Favorites, Recent, Challenges, Rivals, Level, Difficulty tables, Courses, Records and Added from (Packages, Creators, and Folders and servers). `buildLibraryCategories` (`@be-music/player-scene-model`) builds them from the library, the favourites, the records and what the host gives (`LibraryCategorySources`). Be-Music Registry holds only what the Registry offers to try; the releases added to the library are under Packages and Creators, in Added from.
- **LR2 and beatoraja** (`layout: 'folders'`): the tree as before, Registry folder included, with their own bar types and search scope.

Both trees are built from the same rows, so a chart has the same row ID in either ([ADR 0059](./0059-registry-chart-row-id.md)). A position carried from one tree to the other is found by the focused row's key (`locateLibraryEntry`) when the saved folders are not there.

```mermaid
flowchart TD
  rows[Library rows] --> policy{Skin family}
  policy -- built-in --> cat[Category folders]
  policy -- LR2 / beatoraja --> tree[Reference tree]
```

A chart only tried (a release opened by its own link, a course's missing stage) is not in Library or Level on the built-in screen, and Records lists it only once it has a lamp, so trying a chart does not change the library's counts; it is in Recent and found by a search.

## Consequences

- A chart appears in every category that lists it (a Package and its creator, say), once in each folder.
- A built-in skin's folder bars need an icon per category kind (`folder-icon.ts` in `@be-music/player-ui`).
- How the LR2 and beatoraja screens show the Registry is left open, to settle once the built-in screen's shape is fixed. Until then a release can still sit under two folders of their Registry folder.
- Category labels follow the player's language, so a position is walked by label and then found by the focused row's key.

## Considered options

- **One tree for every family.** Keeps one code path, but either changes the LR2 and beatoraja screens away from their references or keeps the built-in screen organized by where a chart came from.
- **Category views (MUSIC / COURSE tabs, a key-mode context) on the built-in screen.** Departs from the folder model all three families share, and doubles the cursors to keep.
