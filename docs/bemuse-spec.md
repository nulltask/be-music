[Japanese version](./bemuse-spec.ja.md)

# Bemuse implementation specifications

This document defines how `packages/chart-parser` / `packages/chart-writer` / `packages/player-engine` handles the Bemuse format (Music Server + assets package).

## Primary reference

- Official documentation: The `.bemuse` File Format
  https://bemuse.ninja/project/docs/bemusepack/
- Official Document: Music Server
  https://bemuse.ninja/project/docs/music-server/
- Official Document: Preparing BMS Song for Online Play in Bemuse [new method]
  https://bemuse.ninja/project/docs/song-workshop/
- Official implementation (`*.bemuse` export): `bemuse-packer.js`
  https://github.com/bemusic/bemuse/blob/master/packages/bemuse-tools/src/bemuse-packer.js
- Official implementation (`*.bemuse` reading): `bemuse-package.ts`
  https://github.com/bemusic/bemuse/blob/master/bemuse/src/resources/bemuse-package.ts
- Official implementation (`bemusepack_url` resolved): `getSongResources.ts`
  https://github.com/bemusic/bemuse/blob/master/bemuse/src/music-collection/getSongResources.ts
- Official type definition (`index.json` / song metadata): `bemuse-types`
  https://github.com/bemusic/bemuse/blob/master/packages/bemuse-types/index.d.ts

## Compliance status summary

- Compatibility level: Partially supported (the web player reads Bemuse music servers and `@be-music/chart-writer` writes sound packages and song entries; the parser and CLI do not)
- Policy: Treat bemuse as a "distribution container" rather than a "musical score format"
- Conversion policy: `sourceFormat` of `@be-music/chart-source` maintains `bms` / `bmson`, bemuse is absorbed in the input resolution layer

## Web player (`@be-music/app-play`)

Options → Library & records → Bemuse music servers registers server URLs. Until the player changes the list, it holds the public servers (`DEFAULT_BEMUSE_SERVER_URLS`): Bemuse's official server (`music4.bemuse.ninja/server`) and the servers Bemuse's documentation and server list ([bemuse-meta `servers.yml`](https://github.com/bemusic/bemuse-meta/blob/master/servers.yml)) link that still serve songs — `flicknote.bemuse.ninja`, METTATUNES and The Forgetalia on `bmson.nekokan.dyndns.info` (read through the proxy: they send no CORS header) and `yuinore.net/bms`. "Add default servers" registers the ones a list lacks. The URLs are stored in `localStorage` (`be-music.bemuse-server-urls`), carried to the player's other browsers with the Options settings (`bemuseServerURLs`), and loaded each time the player opens. A server URL resolves to its index as Bemuse resolves `?server=` (`bemuseServerIndexURL`).

Use public HTTPS URLs without embedded credentials or secret query parameters. Be-Music Play checks server addresses and linked resources before sending a request or using the proxy. It skips blocked entries in older lists. The server index and asset metadata each have a 4 MiB limit and a 15-second request timeout.

- Each server becomes a library folder `Bemuse <host/path>/<song folder>/…` of deferred files (`services/bemuse-servers.ts`). Listing fetches `index.json`, each song's `assets/metadata.json` and its chart files.
- What a server serves is kept in this browser, so that a server is asked for as little as can be and stays listed while it cannot be reached:
  - The index is kept in Cache Storage (`be-music-remote-v1`, `services/remote-cache.ts`) and serves for a day (`BEMUSE_INDEX_MAX_AGE_MS`); a reload of the folders (F8 / F2, or Options → Library & records → Reload folders) asks for it at once. An index due is asked for as a revalidation (`cache: 'no-cache'`), so a server that sends validators answers an unchanged one with a 304; a server that cannot be reached is listed from the index kept last time.
  - A song's `assets/metadata.json`, its chart files and whether its default preview exists are kept under the song's version: a hash of what the index says about the song. They are asked for again only when the index lists the song differently (a missing default preview is asked about again after a week). A song repacked while the index lists it the same way leaves the kept asset index naming chunks the server no longer has: the first packed file that cannot be read asks for the asset index again, once, and reads from the new one.
  - A chart's `charts[].md5` is part of the song's version, so a chart the index lists anew is fetched again. A chart is not checked against it: some servers list an MD5 that is not their file's, and those charts would otherwise be fetched on every visit. Earlier builds kept charts by that MD5 in `be-music-bemuse-charts`, which the player now deletes.
  - So opening the player again within a day sends a server no request until a song is played.
- A packed sound file is cut out of its `*.bemuse` chunk when a play opens it. Recent chunk payloads are held in memory (32 chunks); the file bytes themselves are not. The chunks are kept in Cache Storage too (`be-music-bemuse-chunks`, `services/bemuse-chunk-store.ts`), keyed by URL: a chunk's name carries its payload's hash, so a kept chunk is never asked for again. A chunk is kept only when `refs[].hash` is given and the payload's MD5 matches it. The kept chunks take at most 1 GiB (`BEMUSE_CHUNK_BUDGET_BYTES`); past it, the ones used longest ago go first, by a list of sizes and use times in `localStorage` (`be-music.bemuse-chunk-cache`).
- Files outside the package follow Bemuse: a packaged song serves only names matching `fallbackPattern` (`/\.(?:png|jpg|webm|mp4|m4v)/`) beside its package, and a song with `bemusepack_url: null` serves every file, a sound under the names `SamplesLoader` tries (`.ogg`, `.m4a`, `.flac`, `.mp3`, then the name). The files a chart names are read from its text (`scanChartFileReferences`), since a server cannot list its files.
- A request the browser blocks (no CORS header) is sent again through the player's proxy (`/__url-load-proxy`), and once the proxy reaches the server, later requests to that origin go there directly (`services/bemuse-fetch.ts`). Those origins are stored in `localStorage` (`be-music.bemuse-proxied-origins`, the latest 64), and the nekokan servers' origin (`KNOWN_PROXIED_BEMUSE_ORIGINS`) goes to the proxy from the first visit, so the browser logs a CORS error at most once for an origin rather than on every visit.

What the index says about a song beyond its charts goes onto the parsed charts (`applyBemuseSongExtras`), filling only what a chart leaves out. None of it is part of the chart fingerprint (BGA, video, preview and volume are excluded), and the chart files stay as served, so their hashes and records are those of the same chart read from disk.

| Field                                         | Bemuse                                                                                          | Be-Music                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `preview_url` (default `_bemuse_preview.mp3`) | Plays on the song list; none for a tutorial                                                     | The preview of a chart without `#PREVIEW` / `preview_music`. The default file is used only when a HEAD request finds it.          |
| `video_url` / `video_file`, `video_offset`    | Plays the video from its start at chart second `video_offset`; never shows a chart's BGA images | A BGA cue at that second, added only when the chart has no BGA the song serves (Be-Music shows a chart's own BGA when it can).    |
| `eyecatch_image_url`                          | Shown while the song loads                                                                      | The chart's `#STAGEFILE` when it has none                                                                                         |
| `back_image_url`                              | Shown behind the play                                                                           | The chart's `#BACKBMP` when it has none                                                                                           |
| `replaygain`                                  | Sound volume `10^((gain + 4) / 20)`, `-12.2 dB` when missing or not `"<n> dB"`                  | The same gain, multiplied into the chart's `#VOLWAV` gain (kept inside `0 < n < 200`); Options → "Bemuse ReplayGain" turns it off |
| `preview_start`                               | Not used by the player (used when the preview file is made)                                     | Kept with the song (`indexMetadata`), not used                                                                                    |

The song's `readme` and `chart_names` are kept with it (`indexMetadata`), and each chart's `noteCount`, `bpm`, `duration`, `keys`, `scratch` and `bga` with the chart (`indexInfo`); Be-Music reads those facts from the chart itself and shows none of them yet. They are left out of a song's version (`bemuseTrackVersionJSON`), so keeping them never fetches a song again.

A song may serve neither the files its chart's BGA names nor a video, so none of the chart's BGA loads. The built-in skins then show SOUND ONLY in the monitor instead of a black square. An LR2 skin still reads the chart's BGA declaration for its HAS_BGA op (170).

## Format overview

- Music Server index: `index.json`
- Song metadata: `bemuse-song.json` (or `songs[]` in `index.json`)
- Asset index: `assets/metadata.json`
- Asset chunk: `*.bemuse`

## `assets/metadata.json` structure

```json
{
  "files": [{ "name": "snare.ogg", "ref": [2, 1415370, 1430427] }],
  "refs": [
    {
      "path": "ogg.3.8ed2dece.bemuse",
      "hash": "8ed2dece0eef7cd65195d7ef6a72708d",
      "size": 1430441
    }
  ]
}
```

- `files[].ref = [index, start, end]`
- `index`: refer to chunk of `refs[index]`
- `start`, `end`: Byte range for chunk payload (`[start, end)`)
- Resolve file names case-insensitively when loading (official implementation is `toLowerCase()` map)
- `refs[].size` is provided in the official docs, but is not required in the official loading implementation

## `*.bemuse` structure

- First 10 bytes: ASCII `BEMUSEPACK`
- Next 4 bytes: `metadataLength` (UInt32LE)
- followed by `metadataLength` byte: metadata area (empty in current tool output)
- Remaining: payload (concatenated binary)

Extraction formula:

- `payloadOffset = 14 + metadataLength`
- `fileBytes = chunk.slice(payloadOffset + start, payloadOffset + end)`

## `bemusepack_url` resolution rule

- `bemusepack_url === undefined`: Use `assets/metadata.json`
- `bemusepack_url === null`: Disable bemuse package and read the actual file directly
- `bemusepack_url` is a string: Relative resolution from song base URL is used.

## Differences between primary sources and adoption rules

| Discussion points | Official docs  | Official code                                  | Adoption in this repository                                         |
| ----------------- | -------------- | ---------------------------------------------- | ------------------------------------------------------------------- |
| Header 4byte      | All `0x00`     | Read as `metadataLength`                       | Interpret as `UInt32LE metadataLength` and do not assume 0 fixation |
| `refs[].size`     | Field included | Unused in type                                 | Accepted as an optional item                                        |
| Image/video file  | Not specified  | With fallback pattern (`png/jpg/webm/mp4/m4v`) | keysound prioritizes package, image/video allows fallback           |

## Compatibility checklist

### parser (bemuse -> `@be-music/chart-source`)

- [x] Accept `index.json` (`MusicServerIndex`) and enumerate `songs[]` (web player)
- [x] Keep `songs[].id` / `songs[].path` and normalize `/` at the end of `path` (web player)
- [x] Resolve music file URL/path from `song.path` + `charts[].file` (web player)
- [x] `bemuse-song.json` Accept single input (web player)
- [x] `?server=<url>` resolves by auto-completion when `index.json` is omitted. (web player)
- [x] Resolve `?server=<url/to/bemuse-song.json>` as single-song server (web player)
- [x] Resolve `undefined/null/string` in `bemusepack_url` according to rules. (web player)
- [x] Solved by decomposing `bemusepack_url` string into `assetsBase` and `metadataFilename` (web player)
- [x] Read `assets/metadata.json` and refer to `files[].name` case-insensitively (web player)
- [x] Verify `BEMUSEPACK` / `metadataLength` of `*.bemuse` (web player)
- [x] Extract payload range with `ref = [index,start,end]` (web player)
- [x] Invalid reference (outside index range, `start > end`, out of payload range) is treated as an error. (web player)
- [x] Retains extended items of `SongMetadata` (`replaygain`, `preview_start`, `preview_url`, `video_url`, `video_offset`, `readme`, `chart_names`) (web player)
- [x] Retains additional information of `charts[]` (`md5`, `noteCount`, `bpm`, `duration`, `keys`, `scratch`, `bga`) (web player)
- [x] Delegate the obtained music score string to the existing `parseBMS` / `parseBmson` (web player)

### chart-writer (`@be-music/chart-source` -> bemuse assets)

The writer is `@be-music/chart-writer` (`bemuse-pack.ts`, `bemuse-index.ts`); the Registry's exporter calls it with the sounds it has converted. `app-play/src/bemuse-export.test.ts` reads its output back with the web player's reader.

- [ ] Collect audio files referenced in `resources.wav` (the Registry's exporter, which chooses the converted files)
- [x] Apply the upper limit of chunk division to `1,474,560` byte (`max` in official implementation) (`packBemuseAssets`)
- [x] Pack files in descending size order, next fit; equal sizes keep the names' order
- [x] Generate `[start,end)` of `files[].ref` in payload concatenation order
- [x] Output chunk name in `<group>.<seq>.<md5-8>.bemuse` format, `seq` from 1
- [x] Output `refs[].hash` in MD5 of payload
- [x] Fixed the output policy (omission/output) of `refs[].size` as per the implementation policy: omitted, as the official packer omits it
- [x] Export binary with `BEMUSEPACK` + `metadataLength` + payload (`writeBemuseChunk`)
- [x] Policy on whether or not non-empty `metadata` blocks (`metadataLength > 0`) can be written: `writeBemuseChunk` can, the packer writes none
- [x] Simultaneously output `assets/metadata.json`
- [x] Supports `bemuse-song.json` / `index.json` generation (single-song / multi-song server): `bemuseChartEntry` and `bemuseSongEntry`

The chart entries follow bemuse-indexer (verified against its source: `index.ts`, `bpm-info.ts`, `duration.ts`, `keys.ts`):

- `keys`: channels 11–29, long-note channels 51–69 folded by 40. A 2P lane makes `14K` when lanes 8–9 of either side have notes, `10K` otherwise; one side makes `7K` or `5K`.
- `scratch`: a note on channel 16 or 26. bemuse-indexer folds long-note channels by 20 here, so a long scratch alone does not count; the writer keeps that.
- `bpm`: the time up to the last object is cut at every tempo and stop event and weighted by seconds. `min`, `median` and `max` are the 2nd, 50th and 98th percentiles. A song's `bpm` is the upper-middle median of its charts' medians.
- `duration`: seconds to the last object, BGM included.
- Inferred, since the `bms` library was not read: `noteCount` counts a long note once and #LNOBJ ends are counted as notes; a subtitle is `#SUBTITLE`, or a trailing `[…]`, `(…)`, `-…-` or `"…"` of the title.

### player / chart-audio-renderer

- [x] Accept `index.json` / `bemuse-song.json` as input (web player)
- [x] keysound resolved from `assets/metadata.json` + `*.bemuse` (web player)
- [x] Images/videos that are not included in the package fallback to base resources (web player)
- [x] Apply caching strategy using `refs[].hash` as key (web player)
- [x] Fixed target extension of image/video fallback to `png|jpg|webm|mp4|m4v` (web player)
- [x] `preview_url` Resolved default value `_bemuse_preview.mp3` when not specified. (web player)
- [x] Apply rule that `video_url` overwrites `video_file` (web player)
- [x] Reflect `video_offset` to the video playback start position (web player)

## MVP Acceptance Criteria

- You can read a local single song folder (`bemuse-song.json` + `assets/*` + `.bms/.bmson`) with `parse`.
- keysound can be extracted from bemuse package and played with `player --auto` / `audio-render`
- Returns an explainable error with corrupted chunks (magic invalid, range invalid)
