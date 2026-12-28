[Japanese version](./shared-utils.ja.md)

# Shared utilities

`@be-music/shared-utils` owns general operations reused across packages. Import narrow subpaths in browser and runtime-neutral code; the package root also exports Node-specific file and logging helpers.

| Entry                                   | Runtime          | Purpose                                                                                      |
| --------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------- |
| `./core`                                | Browser and Node | Numeric bounds, fractions, ASCII codes, asset entries and paths                              |
| `./hash`                                | Browser and Node | Synchronous, incremental and native asynchronous SHA-256, and synchronous MD5                |
| `./png`                                 | Browser and Node | Decoding a PNG to RGBA8 pixels without a canvas                                              |
| `./path`, `./log`, `./cli-path`         | Node             | Asset lookup on disk, file loggers and CLI path arguments; also exported by the package root |
| `./workerize`, `./optional-node-module` | Node             | Worker startup and optional native modules; not exported by the package root                 |
| `./async`                               | Browser and Node | Bounded waiting for cleanup with an injectable timer                                         |
| `./cli`                                 | Node             | Main-module detection for normal CLI and SEA startup                                         |
| `./pcm`                                 | Node             | Stereo PCM16 output into buffers                                                             |
| `./zip`                                 | Browser and Node | Unpacking a ZIP with its file names read as they were written                                |

## Hashing

`sha256Hex(text)` hashes UTF-8 text synchronously. `sha256HexOfBytes(bytes)` hashes the selected bytes of a typed array. `sha256HexAsync(textOrBytes)` uses Web Crypto and returns a promise. `createSHA256()` hashes bytes given in pieces. Every variant returns lowercase hexadecimal SHA-256. `md5HexOfBytes(bytes)` is for outside formats that use MD5 (Bemuse chunks, chart file hashes). Keep the synchronous path for deterministic fingerprint construction; services and browser file hashing can use native asynchronous hashing. The existing `@be-music/chart-model` export of `sha256Hex` remains available.

## ZIP archives

`unzipEntries(archive, accept)` unpacks a ZIP that somebody else made, and is the only place that decides how its names read. A name flagged as UTF-8 and an ASCII name stay as they are. Archivers on macOS and older ones on Windows leave the flag out, so any other name is read as UTF-8 when its bytes are valid UTF-8, and as Shift_JIS otherwise; a name that is neither is read as Latin-1. The player and the Registry's upload page both use it, so a pack's charts find the same files in both. Each entry also keeps the archive reader's own name (`rawName`), for matching it with other readings of the archive's directory.

## Cleanup deadlines

`settleWithTimeout(task, timeoutMs, scheduleTimeout?)` returns `true` once a cleanup task fulfills or rejects, and `false` when its deadline wins. Synchronous cleanup and `undefined` complete immediately. A deadline stops waiting; it does not cancel the task. Late rejections stay handled. The helper cancels its timer after the wait.

The optional scheduler takes a callback and a duration and returns a cancellation function. The player engine supplies its engine scheduler so characterization tests continue to use virtual time. Other callers use host timers by default.

## CLI startup

`isCLIEntryPoint(() => import.meta.url, options?)` checks the process entry file and rejects worker-thread startup. Reading the module URL inside the callback lets the helper handle unavailable `import.meta` in SEA/CJS bundles. `allowExecutableFallback: true` permits a match against `process.execPath` only when the module URL cannot be used. A usable module URL that names another file never activates this fallback.

## Existing numeric helpers

Reuse `normalizeASCIIBase36Code` for ASCII validation and case folding, and `clamp` for ordinary closed bounds. Keep format-specific validation, rounding and exclusive upper bounds in the owning package. Skin authors can use the same `clamp` through `@be-music/player-skin-sdk`, preserving the skin SDK import contract. PCM writers use the existing `floatToInt16` conversion.
