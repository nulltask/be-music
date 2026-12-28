# @be-music/shared-utils

## 0.9.0

### Minor Changes

- 8e92aba: Add `createSHA256` to `@be-music/shared-utils/hash`: a SHA-256 fed piece by piece, for files too large to hold in memory at once.
- 254a746: Add `EveryField` and `withoutUndefined`: code that builds an object with them names every field, the optional ones too, so a field added to the type does not compile until each place has decided on it. `NoneLeftOut` does the same for a list of a type's keys.
- a4e7820: Add `md5HexOfBytes` to `@be-music/shared-utils/hash`, moved from the browser player so the Registry identifies charts by MD5 the same way.
- 2b8137b: Add `unzipEntries` in `@be-music/shared-utils/zip`: it unpacks a ZIP and reads the names an archiver wrote without the UTF-8 flag as UTF-8 or Shift_JIS. The rule moves here from the browser player, so the player and the Registry read an archive's names the same way.

### Patch Changes

- ad4c649: Update fflate to 0.8.4, which fixes hangs and crashes on malformed compressed data.
- 12bc372: Check a malicious asset path (`isMaliciousAssetPath`) with one pattern instead of splitting the path into segments, about five times faster. Asset lookups check every candidate path, so resolving a chart's sounds and images gets faster too.

## 0.8.1

### Patch Changes

- 8d8fa1f: Fix CLI path resolution for relative paths containing parent segments in Node.js ESM.

## 0.8.0

### Minor Changes

- e5dce2a: Add `resolveSampleVoiceEnvelope` (a slice envelope widened by a voice's own attack and release), `resolveStereoBalance` (FMOD-style balance gains) and `readSampleFrame` (an interpolated read at a fractional frame).
- 829cb1b: Allow callers to check fallback paths in bounded batches while keeping the original candidate priority.

### Patch Changes

- 70b30d6: `normalizePath` returns a path that is already normal without splitting it, which is nearly every path of a dropped folder.

## 0.7.0

### Minor Changes

- 1285493: Add `resolveSampleSliceEnvelope`, `sampleSliceEnvelopeGain` and `SAMPLE_SLICE_FADE_SECONDS`, which compute the short linear ramps that keep a bmson sound slice from clicking where it cuts its source file. A continuation slice crossfades with the one before it and sums back to the uncut waveform.
- dd9ba17: Add runtime-neutral stereo PCM transformation with pitch-rate resampling, independent channel gain, sounding-time limits and cancellation.
- a229436: Add the runtime-neutral `@be-music/shared-utils/png` entry point with `decodePNGToRGBA8`, preserving native color samples and encoded alpha metadata before Canvas premultiplication. Decode indexed palettes, packed grayscale, low-bit Adam7 and PNG transparency into owned RGBA8 pixels.

## 0.6.0

### Minor Changes

- b80a4f9: Add `./hash` for synchronous and Web Crypto SHA-256, `./async` for cleanup deadlines with an injectable scheduler, and Node-only `./cli` for main-module detection with optional SEA fallback. Cleanup waits cancel their timeout after settling, and the PCM writers reuse the shared float-to-PCM conversion.
  Rename `writeStereoPcm16LE` and `writeStereoPcm16BE` to `writeStereoPCM16LE` and `writeStereoPCM16BE`.

## 0.5.0

### Minor Changes

- 559897f: Rename the package from `@be-music/utils` to `@be-music/shared-utils` to identify its role consistently. Update imports and package filters to the new name.

## 0.4.0

### Minor Changes

- 8a051a5: Rename ASCII and PCM helpers to the canonical abbreviation spellings, including `normalizeASCIIBase36Code` and `writeStereoPcm16LE`. Update imports of their former names.
## 0.3.0

### Minor Changes

- ca1012c: Add the `@be-music/shared-utils/optional-node-module` subpath with `loadOptionalNodeModule`, a loader for optional dependencies (native addons, large wasm packages) that falls back to `createRequire` resolution anchored next to the executable, the directory named by the `BE_MUSIC_OPTIONAL_NODE_MODULE_DIR` environment variable, and the working directory. Inside a Node single executable application (SEA), `import()` of a bare specifier always fails, so this lets SEA binaries load such modules from a `node_modules` directory shipped alongside them or extracted from embedded assets.

## 0.2.1

### Patch Changes

- 73dff9a: Extract shared file-lookup helpers onto the package root: `findCaseInsensitiveMapPath`, `lookupCaseInsensitiveMapEntry`, `loadFileEntryBytes`, `readFilesIntoEntryMap`, and `isAudioAssetPath`.

## 0.2.0

### Minor Changes

- 632f274: Add `normalizeAsciiBase62Code` so callers can handle beatoraja `#BASE 62` object IDs (`0-9A-Za-z`). Charts that don't declare `#BASE 62` keep the historical 36-base behaviour.

- 135f822: Split the Node-facing CLI / logging / PCM helpers out of the package root into narrow subpath exports so browser bundles can import only the helpers they need without pulling in `node:fs/promises` / `node:path`.

  New subpaths (the package root still re-exports each for backward compatibility):

  - `@be-music/shared-utils/cli-path` — `resolveCliPath`
  - `@be-music/shared-utils/log` — file logger / no-op logger / `LogEntry` / `Logger` types
  - `@be-music/shared-utils/pcm` — `writeStereoPcm16Le` and surrounding PCM helpers

### Patch Changes

- 135f822: `resolveCliPath` now resolves absolute-path arguments correctly under pure-ESM Node runtimes (`tsx`, `node --import tsx/esm`). The previous slow path silently fell back to `cwd` when its lazy `eval('require')` lookup threw.

## 0.1.0

### Minor Changes

- Initial release.
