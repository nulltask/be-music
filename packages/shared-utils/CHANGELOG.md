# @be-music/shared-utils

## 0.10.0

### Minor Changes

- c55ef7b: Add an option table for command-line tools to `./cli`: `parseCLIOptions` reads the arguments, `describeCLIOptions` writes the usage from the same table, and `parseCLINumber`, `cliNumberOption` and `cliPathOption` check the values. An option the table does not have, a missing or invalid value and an argument too many are errors.
- 8c051ab: `resolveFirstExistingPath` and the `./path` entry are gone. A host that reads a chart's files from disk finds them with `openChartFolder` of `@be-music/chart-model`, which follows the lookup rules the browser and the Registry use.
- 5d159fb: Add the type `SQLRows` to the core entry: the rows that raw SQL answers for each table of a Drizzle schema, by the names the tables and their columns have in the database.

## 0.9.0

### Minor Changes

- e11d268: Add `createSHA256` to `@be-music/shared-utils/hash`: a SHA-256 fed piece by piece, for files too large to hold in memory at once.
- 22b443b: Add `EveryField` and `withoutUndefined`: code that builds an object with them names every field, the optional ones too, so a field added to the type does not compile until each place has decided on it. `NoneLeftOut` does the same for a list of a type's keys.
- 16a3a38: Add `md5HexOfBytes` to `@be-music/shared-utils/hash`, moved from the browser player so the Registry identifies charts by MD5 the same way.
- b4e2847: Add `unzipEntries` in `@be-music/shared-utils/zip`: it unpacks a ZIP and reads the names an archiver wrote without the UTF-8 flag as UTF-8 or Shift_JIS. The rule moves here from the browser player, so the player and the Registry read an archive's names the same way.

### Patch Changes

- 42df1a8: Update fflate to 0.8.4, which fixes hangs and crashes on malformed compressed data.
- 4d2583d: Check a malicious asset path (`isMaliciousAssetPath`) with one pattern instead of splitting the path into segments, about five times faster. Asset lookups check every candidate path, so resolving a chart's sounds and images gets faster too.

## 0.8.1

### Patch Changes

- 7003f15: Fix CLI path resolution for relative paths containing parent segments in Node.js ESM.

## 0.8.0

### Minor Changes

- 1d99037: Add `resolveSampleVoiceEnvelope` (a slice envelope widened by a voice's own attack and release), `resolveStereoBalance` (FMOD-style balance gains) and `readSampleFrame` (an interpolated read at a fractional frame).
- 703a14b: Allow callers to check fallback paths in bounded batches while keeping the original candidate priority.

### Patch Changes

- e67502c: `normalizePath` returns a path that is already normal without splitting it, which is nearly every path of a dropped folder.

## 0.7.0

### Minor Changes

- 98cf28d: Add `resolveSampleSliceEnvelope`, `sampleSliceEnvelopeGain` and `SAMPLE_SLICE_FADE_SECONDS`, which compute the short linear ramps that keep a bmson sound slice from clicking where it cuts its source file. A continuation slice crossfades with the one before it and sums back to the uncut waveform.
- cb68004: Add runtime-neutral stereo PCM transformation with pitch-rate resampling, independent channel gain, sounding-time limits and cancellation.
- e441626: Add the runtime-neutral `@be-music/shared-utils/png` entry point with `decodePNGToRGBA8`, preserving native color samples and encoded alpha metadata before Canvas premultiplication. Decode indexed palettes, packed grayscale, low-bit Adam7 and PNG transparency into owned RGBA8 pixels.

## 0.6.0

### Minor Changes

- 65b213f: Add `./hash` for synchronous and Web Crypto SHA-256, `./async` for cleanup deadlines with an injectable scheduler, and Node-only `./cli` for main-module detection with optional SEA fallback. Cleanup waits cancel their timeout after settling, and the PCM writers reuse the shared float-to-PCM conversion.
  Rename `writeStereoPcm16LE` and `writeStereoPcm16BE` to `writeStereoPCM16LE` and `writeStereoPCM16BE`.

## 0.5.0

### Minor Changes

- 309c336: Rename the package from `@be-music/utils` to `@be-music/shared-utils` to identify its role consistently. Update imports and package filters to the new name.

## 0.4.0

### Minor Changes

- dfc7a17: Rename ASCII and PCM helpers to the canonical abbreviation spellings, including `normalizeASCIIBase36Code` and `writeStereoPcm16LE`. Update imports of their former names.
## 0.3.0

### Minor Changes

- 2184497: Add the `@be-music/shared-utils/optional-node-module` subpath with `loadOptionalNodeModule`, a loader for optional dependencies (native addons, large wasm packages) that falls back to `createRequire` resolution anchored next to the executable, the directory named by the `BE_MUSIC_OPTIONAL_NODE_MODULE_DIR` environment variable, and the working directory. Inside a Node single executable application (SEA), `import()` of a bare specifier always fails, so this lets SEA binaries load such modules from a `node_modules` directory shipped alongside them or extracted from embedded assets.

## 0.2.1

### Patch Changes

- 1c2acc4: Extract shared file-lookup helpers onto the package root: `findCaseInsensitiveMapPath`, `lookupCaseInsensitiveMapEntry`, `loadFileEntryBytes`, `readFilesIntoEntryMap`, and `isAudioAssetPath`.

## 0.2.0

### Minor Changes

- 2e34f19: Add `normalizeAsciiBase62Code` so callers can handle beatoraja `#BASE 62` object IDs (`0-9A-Za-z`). Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

- e0ac739: Split the Node-facing CLI / logging / PCM helpers out of the package root into narrow subpath exports so browser bundles can import only the helpers they need without pulling in `node:fs/promises` / `node:path`.

  New subpaths (the package root still re-exports each for backward compatibility):

  - `@be-music/shared-utils/cli-path` — `resolveCliPath`
  - `@be-music/shared-utils/log` — file logger / no-op logger / `LogEntry` / `Logger` types
  - `@be-music/shared-utils/pcm` — `writeStereoPcm16Le` and surrounding PCM helpers

### Patch Changes

- e0ac739: `resolveCliPath` now resolves absolute-path arguments correctly under pure-ESM Node runtimes (`tsx`, `node --import tsx/esm`). The previous slow path silently fell back to `cwd` when its lazy `eval('require')` lookup threw.

## 0.1.0

### Minor Changes

- Initial release.
