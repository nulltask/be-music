[Japanese version](./README.ja.md)

# @be-music/player-scene-model

What every screen of the Be-Music player shows and how it behaves, whatever skin family draws it. The built-in, LR2
and beatoraja families share these models and only draw them (see
[ADR 0001](../../docs/adr/0001-skin-families-only-draw.md) and [ADR 0002](../../docs/adr/0002-scene-model-package.md));
the terminal player and the skin packages can use them too. The web runtime, the skin SDK and the LR2 and beatoraja
state resolvers use them today.

The package is runtime-neutral: no renderer, no DOM, no Node. Time and randomness come in as inputs, so every model
runs the same in the browser, in Node and in tests. It builds on `@be-music/chart-model`, `@be-music/chart-parser/core`,
`@be-music/chart-source`, `@be-music/player-engine` and `@be-music/shared-utils` only.

The models and the rules behind them are described in [Scene models](../../docs/scene-model.md).

## What it holds

- **Library**: the charts, folders and courses a select screen lists (`LibraryChart`, `LibraryFolder`,
  `LibraryCourse`, `LibraryEntry`), their root folders (`groupChartsByFolder`, `libraryRootFolders`), a chart's play
  variant and key mode, and the key that names a bar across rebuilds (`libraryEntryKey`).
- **Browse**: the select screen's folder stack, cursor, search, sort, filters and favourites as one immutable state
  (`BrowseState`), changed by commands (`reduceBrowse`) that report what happened for the screen's sounds and
  animations; the list derived from it (`browseEntries`); and its snapshot (`captureBrowse` / `restoreBrowse`), which
  every select screen keeps across a play.
- **Play options**: what the player picks before a play (`PlayOptions`), its defaults, each option's choices and role
  (`PLAY_OPTION_ROLES`: whether it shapes what is played, how it is judged or only what is drawn), validation of
  values set from untyped input (`resolvePlayOptionValue`, `resolvePlayOptions`), cycling (`cyclePlayOptionValue`),
  and the hi-speed range (`snapHiSpeed`, `stepPlayerHiSpeed`, `HiSpeedTransition`).
- **Play state**: the running gauge and EX score with their graphs, the combo (and a course stage's course combo),
  the timed judgments with early / late counts, the hi-speed under HS-FIX and the lane covers with LIFT and HIDDEN, as
  one immutable state fed by the engine's frames and judgments (`PlayState`, `reducePlayState`), and the view in the
  replay's units (`captureReplayView`).
- **Play result**: the one result payload for single plays, course stages, course runs and NONSTOP runs
  (`PlayResult`), read from a play state (`playResultFromPlayState`), from a course run (`playResultFromCourseRun`) or
  from the stitched play of a NONSTOP run (`playResultFromNonstopRun`).
- **Course view**: the course a screen shows (`CourseView`, `resolveCourseView`) and the course-wide combo.
- **System sounds**: a theme's cues and jingles by slot (`SystemSoundSet`), from an LR2 theme or a beatoraja theme, the
  result jingle a run plays and the cue a browse command plays.

## Example

```ts
import {
  browseEntries,
  captureBrowse,
  createBrowseState,
  reduceBrowse,
  restoreBrowse,
} from '@be-music/player-scene-model';

let state = createBrowseState();
const step = reduceBrowse(library, state, { type: 'move', delta: 1 });
state = step.state; // step.event: { kind: 'cursor', from: 0, to: 1, delta: 1 }
state = reduceBrowse(library, state, { type: 'open' }).state;
const bars = browseEntries(library, state);

// Across a play: keep the snapshot, then take it back over the library as it is then.
const snapshot = captureBrowse(library, state);
state = restoreBrowse(library, snapshot).state;
```
