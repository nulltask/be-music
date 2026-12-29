[Japanese version](./bms-spec.ja.md)

# BMS implementation specification

Be-Music reads, writes, and plays BMS through `packages/chart-parser`, `packages/chart-writer`, and `packages/player-engine`.

## Primary References

- Command specifications (Japanese): https://hitkey.nekokan.dyndns.info/cmdsJP.htm
- Command specifications (English): https://hitkey.nekokan.dyndns.info/cmds.htm
- BMS Format Specification (1998-11-26): http://bm98.yaneu.com/bm98/bmsformat.html
- Bms:Spec (wiki.bms.ms, Wayback 2009-02-13): https://web.archive.org/web/20090213050609/http://wiki.bms.ms/Bms:Spec
- Basic specification of BML (RDM): https://nvyu.net/rdm/rby_ex.php
- STOP Sequence (`#STOPxx` / `#STP`): https://hitkey.nekokan.dyndns.info/exstop.htm
- Extended BPM (`#BPMxx` / `#EXBPM`): https://hitkey.nekokan.dyndns.info/exbpm-object.htm
- `#OPTION` / `#CHANGEOPTION` Specification: https://hitkey.nekokan.dyndns.info/option.htm
- Sonorous Proposal Extension (Supplementary Primary Reference): https://hitkey.nekokan.dyndns.info/bmsexts-ja.htm
- Obj Tech Lovers | Guidance chapter3-2 (Supplementary Primary Reference for `#WAV00` / rest semantics / landmine behavior): https://nekokan.dyndns.info/~otlovers/guidance/guidance_3a_txt.html
- Obj Tech Lovers | Guidance chapter4-7 (Supplementary Primary Reference for landmine damage semantics): https://nekokan.dyndns.info/~otlovers/guidance/guidance_4b.html
- Bemuse BMS Extensions (auxiliary primary reference): https://bemuse.ninja/project/docs/bms-extensions
- beatoraja Materials for music producers: https://github.com/exch-bms2/beatoraja/wiki/%E6%A5%BD%E6%9B%B2%E8%A3%BD%E4%BD%9C%E8%80%85%E5%90%91%E3%81%91%E8%B3%87%E6%96%99

## Reference materials

- `bms benchmark` (implementation comparison): https://hitkey.nekokan.dyndns.info/bmsbench.shtml
- `bmsplayer data` (compatibility check): https://hitkey.nekokan.dyndns.info/bmsplayer_data2010.shtml
- Numuther: BMS Scroll gimmick explanation (SCROLL/BPM/STOP example): https://note.com/numuther/n/n57bf895e7969
- How LR2, beatoraja and other players treat the same commands, and where Be-Music departs from them: [BMS / bmson compatibility notes](./format-compat.md)

## Compliance Status Summary

- Compatibility level: Partial compliance
- Policy: Rather than fully reproducing the entire specification, prioritize implementation of major score playback elements

## Supported (syntax accepted)

- [x] Accept object data line `#mmmcc:data`
- [x] Accept header line `#COMMAND value`
- [x] Ignore lines that do not start with `#`
- [x] Accept `LF` as line terminator
- [x] Accept `CRLF` by removing `CR` at the end of the line
- [x] Accept EOF as end of line even in files without trailing newline
- [x] `CR` Accept single newline as line end
- [x] Keep unknown header in `metadata.extras`
- [x] Keep `#mmmcc` as an event, whether known or unknown
- [x] Trim leading and trailing whitespace from every line, so indented commands are accepted
- [x] Accept the alternative spellings `#ELSE IF n` / `#END IF` / bare `#END` as `#ELSEIF n` / `#ENDIF` (normalized to the canonical form on save / output; `#END <other value>` remains an unknown header)

### line end

`chart-parser` splits BMS text on `LF`, `CRLF`, or `CR`.
`CRLF` is treated as a single line terminator, and `CR` single line breaks are accepted as well as `LF`.

EOF terminates the last line even without a final newline.
A file may mix the three.

## Supported Semantics

- [x] Interpret meta header `#TITLE`
- [x] Interpret meta header `#SUBTITLE`
- [x] Interpret meta header `#ARTIST`
- [x] Interpret meta header `#GENRE`
- [x] Interpret meta header `#COMMENT`
- [x] Keep `#SUBARTIST` as `metadata.extras.SUBARTIST` and use it for player's music selection screen metadata
- [x] Keep `#BACKBMP` as `metadata.backBMP` for browser LR2 special graphics
- [x] Keep `#BANNER` as `metadata.banner` and use it for the player's song selection screen banner
- [x] Interpret meta header `#STAGEFILE`
- [x] Display `#STAGEFILE` as a loading screen exclusive image after song selection
- [x] Interpret meta header `#PLAYLEVEL`
- [x] player: When `#PLAYLEVEL` is not specified in BMS, the display default value `3` is reflected on the song selection screen, TUI, and result display.
- [x] Keep `#PLAYLEVEL 0`
- [x] Hold string `#PLAYLEVEL`
- [x] Interpret meta header `#RANK`
- [x] Keep `#RANK 0-4` as judgment difficulty level specification
- [x] Interpret meta header `#TOTAL`
- [x] Interpret meta header `#DIFFICULTY`
- [x] player: Use `#DIFFICULTY 1-5` to display, sort, and filter the song selection list
- [x] player: Estimate a missing `#DIFFICULTY` from the chart's names (subtitle, bracketed title, file name), else from its note count as beatoraja does, and mark it as estimated (`HYPER?` / `3?` from the names, `HYPER??` / `3??` from the note count)
- [x] Interpret meta header `#BPM`
- [x] When `#BPM` is not specified in BMS, the compatible default value `130` is applied (IR default value is also unified to `130`)
- [x] Interpret resource header `#WAVxx`
- [x] Interpret resource header `#BMPxx`
- [x] Interpret resource header `#BPMxx`
- [x] Interpret resource header `#STOPxx`
- [x] Interpret resource header `#TEXTxx`
- [x] Interpret channel `02` (bar length: `#mmm02:length`)
- [x] Interpret channel `03` (hexadecimal direct value BPM)
- [x] Interpret channel `08` (`#BPMxx` reference BPM)
- [x] Interpret channel `09` (`#STOPxx` reference STOP)
- [x] Interpret channel `01` (background sound)
- [x] Interpret channel `1x` (play)
- [x] Interpret channel `2x` (play)
- [x] Interpret channels `17` / `27` as FREE ZONE (other than 9KEY / 24KEY)
- [x] When judging 9KEY, channel `17` is interpreted as a normal lane note.
- [x] `#PLAYER=1` is retained as SINGLE meta information, and lane determination prioritizes channel configuration.
- [x] `#PLAYER=2` (COUPLE) is retained. Explicit CHART HEADER (AUTO) selects independent authored sides under LR2; OFF remains the compatibility default.
- [x] `#PLAYER=3` is used as a 9KEY determination hint only when `17` channel exists
- [x] `#PLAYER=4` (BATTLE) is retained. Explicit CHART HEADER selects TWO-PLAYER under LR2: copy SP or preserve authored double-side banks. See [ADR 0028](./adr/0028-player-header-selection.md) for precedence, corpus evidence and replay policy.
- [x] Interpret channel `D1-D9` (mine)
- [x] Interpret channel `E1-E9` (mine)
- [x] Detonate LR2beta3 mines on a key-down strictly inside ahead-only GREAT, or a held crossing; retain hold-only beatoraja, and import LR2's policy under DX Mode, which has no mines.
- [x] Apply mine damage directly, preserving combo and EX-SCORE. LR2, and DX Mode with it, also counts one POOR/BP per hit; beatoraja keeps gauge-only accounting.
- [x] Fall back to a default damage of `4%` when the mine object value is not a two-character base36 ID or is `00` (case does not count, under `#BASE 62` either: `0a` is 10%, as in beatoraja)
- [x] When `#WAV00` is defined, use it as the landmine explosion sound on manual mine hit
- [x] Exclude landmines from the number of target notes for `TOTAL` / `EX-SCORE`

#### Landmine damage basis

The original BM98-era core BMS specifications do not define landmine damage as part of the base format, so this implementation follows later public extension references and LR2-compatible implementations.

- LR2beta3 executable behavior supersedes the 2008-01-14 `history.txt` announcement used by #141: [ProcSinglenote](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L7434-L7460), corroborated by VA 0x4188ad–0x4188d2, reads GREAT with a strict ahead-only boundary. [ApplyJudgeMine](https://github.com/GOMazk/OpenLR2/blob/583a38503555e59c4bafa49d60b9d0714c9007c2/LR2f.cpp#L2043-L2060), reconciled with VA 0x40659c–0x4065bd, adds POOR once. The transcription's second counter increment is not in the binary. Fixed in [#590](https://github.com/nulltask/be-music/issues/590).
- "Damage = the value itself (as a decimal percentage)" follows losak's writeup, verified against the real LR2. beatoraja (jbms-parser `Section.java` / `JudgeManager`) applies the raw value directly as damage, matching this.
- Hitkey command memo's `value / 2` is the nanasi-lineage rule and differs from LR2's actual behavior, so it is not adopted.
- `#WAV00` as the dedicated landmine reaction sound is corroborated by Hitkey's memo and Obj Tech Lovers chapter3-2 / chapter4-7.
- `ZZ` (= 1295 %) instantly FAILs survival gauges (HARD / DEATH); on the `2-100%` GROOVE / EASY gauges it clamps to the `2%` floor (matching losak's "EASY / GROOVE just drop to 2%").
- [x] Keep channel `SC` as `#SCROLLxx` reference event
- [x] Exclude channel `SC` from audio triggering
- [x] Reflect scroll speed of channel `SC` to player drawing
- [x] Keep channel `SP` as `#SPEEDxx` reference event
- [x] Exclude channel `SP` from audio triggering
- [x] Reflect visual interval interpolation of channel `SP` to player drawing
- [x] Use channel `04` as BGA base for display
- [x] Channel `07` is used for display as BGA layer
- [x] Use channel `0A` for display as BGA layer2
- [x] Combine display of `04` / `07` / `0A` (priority: `04` < `07` < `0A`)
- Browser Native, Canvas, LR2 and beatoraja scenes keep `07` and `0A` independent, including their clear cues and NONSTOP stage stacks. The skin frame exposes them as `layer` and `layer2`. A video BMP reused on multiple tracks receives separate video playheads, and pause/resume and seek include both overlays.
- [x] Treat black (`#000000`) as a transparent color in layer (`07`)
- [x] Apply the same transparency rules to layer2 (`0A`) as layer (`07`)
- [x] Handle BGA images assuming a 256x256 canvas
- [x] Do not normally scale BGA images
- [x] Images smaller than 256x256 aligned on the center of the X axis / top aligned on the Y axis
- [x] Images larger than 256x256 (long edge over 256) and videos fill the BGA frame, as in LR2. On a beatoraja skin they fit inside it by the BGA size, which keeps the aspect ratio by default, as beatoraja does; Be-Music's own skins keep a video's aspect inside the frame, over black
- [x] The base / POOR canvas around a smaller image is black (a 1x1 black `#BMPxx` blanks the BGA); the layer canvas is transparent
- [x] `#BGAxx` crops are placed at their `dx dy` on the 256x256 canvas (browser player)
- [x] Undefined in `04` / `07` / `0A` Treated as 256x256 black when referencing `#BMPxx`
- [x] Play BGA video by drawing (audio ignored)
- [x] Preserve control construct `#RANDOM` and evaluate at runtime
- [x] Preserve control construct `#SETRANDOM` and evaluate at runtime
- [x] Preserve control construct `#ENDRANDOM` and evaluate at runtime
- [x] Preserve control construct `#IF` and evaluate at runtime
- [x] Preserve control construct `#ELSEIF` and evaluate at runtime
- [x] Preserve control construct `#ELSE` and evaluate at runtime
- [x] Preserve control construct `#ENDIF` and evaluate at runtime
- [x] Preserve control construct `#SWITCH` and evaluate at runtime
- [x] Preserve control construct `#SETSWITCH` and evaluate at runtime
- [x] Preserve control construct `#CASE` and evaluate at runtime
- [x] Preserve control construct `#DEF` and evaluate at runtime
- [x] Preserve control construct `#SKIP` and evaluate at runtime
- [x] Preserve control construct `#ENDSW` and evaluate at runtime
- [x] Keep extension header `#PREVIEW` in `bms` extension area
- [x] Keep extension header `#LNTYPE` in `bms` extension area
- [x] Keep extension header `#LNMODE` in `bms` extension area (`1` = LN, `2` = CN, `3` = HCN, `4` = HLN)
- [x] The player plays `#LNMODE 1` / `2` / `3` / `4` long notes as LN / CN / HCN / HLN under every ruleset ([ADR 0063](./adr/0063-long-note-kinds.md))
- [x] Initial `#OPTION charatbeatHDX:LONGMODE 0` / `1` selects CN / HCN after branch selection. Valid explicit `#LNMODE` wins, followed by the last valid HDX declaration, then the user default. Timed A6 LONGMODE is diagnosed without changing notes. Fingerprints, replay modes, bmson conversion and NONSTOP stitching (since version 3) retain the effective mode. See [ADR 0027](./adr/0027-hdx-long-note-modes.md).
- [x] Keep extension header `#LNOBJ` in `bms` extension area
- [x] Keep extension header `#VOLWAV` in `bms` extension area
- [x] Keep extension header `#DEFEXRANK` in `bms` extension area
- [x] Keep extension header `#EXRANKxx` in `bms` extension area
- [x] Keep extension header `#ARGBxx` in `bms` extension area
- [x] Keep extension header `#PLAYER` in `bms` extension area
- [x] Keep extension header `#PATH_WAV` in `bms` extension area
- [x] Apply `#PATH_WAV` when loading Node gameplay samples and diagnostic durations, using the shared prefix-first / bare-path fallback resolver
- [x] Keep extension header `#BASEBPM` in `bms` extension area
- [x] Keep extension header `#STP` in `bms` extension area
- [x] Keep extension header `#OPTION` in `bms` extension area
- [x] Keep extension header `#CHANGEOPTIONxx` in `bms` extension area
- [x] Keep extension header `#WAVCMD` in `bms` extension area
- [x] Keep extension header `#EXWAVxx` in `bms` extension area
- [x] Keep extension header `#EXBMPxx` in `bms` extension area
- [x] Keep extension header `#BGAxx` in `bms` extension area
- [x] Keep extension header `#SCROLLxx` in `bms` extension area
- [x] Keep extension header `#SPEEDxx` in `bms` extension area
- [x] Keep extension header `#POORBGA` in `bms` extension area
- [x] Keep extension header `#SWBGAxx` in `bms` extension area
- [x] Keep extension headers `#VIDEOFILE`, `#VIDEOf/s`, `#VIDEODLY`, `#VIDEOCOLORS` and `#MOVIE` in `bms` extension area and play the video they name
- [x] Keep extension header `#CHARFILE` in `bms` extension area
- [x] Keep extension header `#MIDIFILE` in `bms` extension area and play it as background music
- [x] Keep extension header `#MATERIALS` in `bms` extension area
- [x] Keep extension header `#DIVIDEPROP` in `bms` extension area
- [x] Keep extension header `#CHARSET` in `bms` extension area
- [x] Keep extension header `#BASE 62` (beatoraja-compatible base-62 ID extension) in `bms.base`; with `#BASE 62`, indexed-header keys (`#WAVxx`, `#BMPxx`, …) and channel-stream tokens are treated as case-sensitive (lowercase `a-z` is a separate ID space)
- [x] Adopt EOF side for single value header, indexed header, and duplicate definition of `#mmm02`
- [x] `#STP` / `#LNOBJ` / Control constructs keep duplicate lines in declaration order
- [x] `#PREVIEW` is used preferentially in song selection screen preview playback
- [x] Reflect `#VOLWAV` to player / chart-audio-renderer playback gain
- [x] Interpret `#xxx97` as dynamic volume change on BGM side
- [x] Interpret `#xxx98` as dynamic volume change on playable/key side
- [x] Interpret `#EXRANKxx` and `#xxxA0` as dynamic decision width changes of player
- [x] Supports LR2 100001x BPM gimmick by `#BPMxx` with time resolution
- [x] Read nanasi `#EXBPMxx` as an alias of `#BPMxx`: it is stored and written as `#BPMxx`, so the later line for one index wins ([cmds](https://hitkey.nekokan.dyndns.info/cmds.htm#EXBPMXX))
- [x] Read `#GENLE`, a misspelling, as `#GENRE`, as uBMplay does ([cmds](https://hitkey.nekokan.dyndns.info/cmds.htm#GENLE))
- [x] Keep every `#WAVCMD` line in `bms.wavCmds`; browser, Node and offline playback apply the `01` percentage-volume parameter
- [x] Parse `#EXWAVxx` and apply its `v` volume parameter in browser, Node and offline playback

`#EXWAVxx` accepts the nanasigroove whitespace-separated parameters in flag order, such as `pvf 0 -600 44100 sample.wav`: a flag word of up to five of `p`, `v`, `f` and `r`, in any case, a repeated letter replacing the earlier value, as nanasigroove 1.552 reads it. Earlier Be-Music comma-separated parameters remain accepted. The filename starts after all flag parameters and may contain spaces. A valid EXWAV definition supplies the effective filename, even without WAV. `#WAVxx` and `#EXWAVxx` share the slot and the later line in the file wins, as in nanasigroove; a later `#WAV` also drops the EXWAV effects. Invalid EXWAV leaves WAV intact (Be-Music's reading: nanasigroove misreads such a line). Browser decoding/playback, Node playback/diagnostics and offline rendering use the same resolver. NONSTOP remaps EXWAV filenames and WAVCMD parameters per stage. Browser, Node and offline playback execute pitch, sounding-time limits and pan/frequency through the shared [extended-audio policy](./adr/0024-extended-bms-audio.md).

- [x] Use `#BASEBPM` as the chart reference BPM for browser HS-FIX calibration through `@be-music/chart-model`
- [x] Browser player renders `#BGAxx` sub-region BGA. Static alias chains resolve independently of declaration order, compose each intermediate placement on the 256×256 canvas and clip source/destination edges. Fully clipped base/POOR images become black, while overlay images become transparent. Explicit BMP/EXBMP declarations override aliases even when the declared asset fails to load. SWBGA renders only through the input-bound A5 engine controller; the former cue-driven helper is removed.
- [x] Terminal BMP/PNG/JPEG EXBMP keying runs before cropping/resizing: RGB matches within ±8, source alpha matches exactly, alpha-less images compare as zero, and the all-zero tuple disables keying. Other colors and black survive without tinting. Keys have separate caches and follow implicit POOR/NONSTOP resources. Unkeyed source coverage is retained for the composition described below. See the [experimental specification](https://bms.ms/~hitkey/diary1811.php). Shared APIs are `resolveBMSExBMPColorKey` and `applyBMSColorKey`.
- [x] Terminal ANSI/Kitty preserves fractional PNG and encoded BMP source alpha through EXBMP keying, native sub-region crops, nearest/Lanczos resizing and worker frame transfer. Source coverage multiplies plane opacity, with RGB tint applied to source colors; source-over composition retains alpha until output is flattened against the black viewport. Resampling filters associated RGB and alpha together, preventing hidden transparent colors from bleeding into visible edges. Binary frames keep their compact mask representation; fractional coverage is allocated when needed. POOR replacement/overlay, SWBGA, seek/resize and NONSTOP resource loading use the same path. The composition follows [source-over](https://www.w3.org/TR/compositing-1/#simplealphacompositing); encoded-alpha video decoding and exact native-player pixel parity remain unverified.
- [x] Browser Native, Canvas, LR2 and beatoraja apply EXBMP transparent-color keys to still images, including aliases and NONSTOP resources. Key PNG pixels before Canvas premultiplication, including indexed, packed grayscale, Adam7 and native `tRNS`; use native RGBA for TGA/DDS and encoded alpha metadata for BMP/JPEG. Unkeyed pixels retain their source alpha and color; a keyed base reveals the black BGA viewport. The browser no longer interprets EXBMP as tint or global alpha. `@be-music/shared-utils/png` exposes the runtime-neutral `decodePNGToRGBA8` decoder shared with terminal output. Exact DirectX alpha/premultiplication parity remains unverified.
- [x] Browser Native/Canvas/LR2/beatoraja and terminal ANSI/Kitty also apply EXBMP transparent-color keys to opaque video frames. Be-Music treats their decoder-inserted alpha as an alpha-less source (comparison alpha 0), keys native pixels before cropping/resizing and updates moving aliases for subsequent frames. Unselected black survives, all-zero tuples disable keying, each plane retains its own playhead, and a keyed base reveals the black viewport. This is Be-Music's video application of the shared keying policy; encoded-alpha video and exact nanasigroove video behavior remain unverified. Opaque movie keying does not establish encoded-alpha video compatibility.
- [x] `A1`–`A4` select decimal `#ARGBxx a,r,g,b` definitions independently for base/layer/layer2/POOR. RGB multiplies source colors and A replaces the plane opacity; `0B`–`0E` replace that same alpha while retaining RGB. This follows the drawing math in [BGAEncAdvance source](https://yaruki0.net/programs/bgaencadv.html) (`source/main.d`), separately from EXBMP color keys. Browser Native/Canvas/LR2/beatoraja and terminal ANSI/Kitty apply these controls, retain skin/crossfade alpha, restore them on seek and preserve each NONSTOP stage's color history. Canvas skins receive tinted images. Unselected definitions have no rendering effect, even when their ids equal BMP ids. `00`, missing definitions and malformed/out-of-range decimal tuples leave the current state unchanged. Equal-time conflicts use event-array order (canonical channel/value order for parsed BMS), with the last control winning; the [experimental reference](https://bms.ms/~hitkey/diary1811.php) leaves conflict priority implementation-dependent. `pickBGATint` reads the RGB state from `buildBGAOpacityTimelines`; the existing `pickBGAOpacity` reads their shared alpha.
- [x] Standard SWBGA parsing and engine state: `parseBMSKeyBoundBGA` reads `fr:time:line:loop:a,r,g,b pattern`, with millisecond intervals and packed BMP-family ids including real frame `00`. `buildKeyBoundBGATimeline` times valid `A5` selections; `pickKeyBoundBGAFrame` loops or holds the last frame and enforces finite duration. The deterministic `KeyBoundBGAController` starts on a fresh matching press, keeps duration-zero sequences until release, lets finite-duration sequences outlive release and gives the newest matching press exclusive visibility. Selecting a new definition does not itself trigger an animation. Its `read` supports sparse frames and backward queries; manual seeks discard live history while replay/AUTO history remains reproducible. Engine `PlayerUIFramePayload.keyBoundBGA` carries the active definition, BMP id, frame start and raw ARGB fields. AUTO/AUTO SCRATCH synthesize 100 ms tap holds and authored LN holds without altering judgments or recorded inputs. Stock-player rendering and NONSTOP placement are described below. See the [tested command reference](https://hitkey.bms.ms/cmds#SWBGAXX).
- [x] `A0`–`A6` controls do not trigger a WAV sample whose id happens to match the control value.
- [x] Browser Native/Canvas/LR2/beatoraja and terminal ANSI/Kitty render input-bound SWBGA selected by `A5`, including BMP00, EXBMP-only resources, placed aliases and moving video crops. The animation overlays normal and POOR planes and disappears on release or expiry. Each definition owns its keyed resources and video playhead; a fresh press restarts the selected video frame. SWBGA matches its transparent-color tuple against decoded RGBA (opaque RGB images/videos compare alpha 255), with RGB ±8, exact alpha and all-zero disabling; EXBMP keying runs first. Video keying runs before cropping on every decoded frame. This matching policy reuses the EXBMP experimental model; exact nanasigroove/DirectX parity remains unverified. NONSTOP support is described below.
- [x] NONSTOP remaps SWBGA definitions and every image dependency into stage-owned namespaces. `NonstopStitchMap.keyBoundBGA` keeps structured frame arrays, preserving internal ids longer than two characters in mixed bmson courses. Trimmed stages start with their latest preceding A5 selection; selections outside the stage window are dropped, and reversal freezes later selections. FIT scales animation intervals and finite durations; cue/frame `playbackRate` scales source movie time. Cue `endSeconds` ends both selection and active animation at the exclusive stage boundary, even for long timed animations or keys held across stages. An unconfigured stage inherits no binding; the next animation requires a fresh press. These are Be-Music composition rules because LR2 does not implement standard SWBGA. Browser sessions pass the map automatically. Other hosts pass `map.keyBoundBGA` as `PlayerOptions.keyBoundBGACues`, `LoadPlayBGAOptions.keyBoundBGACues` and/or `BgaANSIOptions.keyBoundBGACues`; Node UI adapters forward the same data. Replay restitching rebuilds this presentation state from source stages.
- [x] Browser Native, Canvas, LR2 and beatoraja, and terminal ANSI/Kitty output apply opacity channels `0B` / `0C` / `0D` / `0E` to base / layer / layer2 / POOR. A nonzero hexadecimal byte sets opacity to `value / 255`; `00` is a rest, and the default is opaque. Changes use chart timing, retain the last value until replaced, and restore prior state on seek. Replacement POOR dims over black; overlay POOR blends over the normal BGA. NONSTOP stitching retains opacity events, restores each stage's effective initial values, and exposes stage-owned histories for crossfades. Browser NONSTOP rendering uses each stage's own histories, multiplied by its crossfade and the skin opacity. ARGB channels share this opacity state as described above.
- [x] Browser video sub-regions keep native source coordinates, share the plane's video playhead through chained aliases, preserve authored placement and restart on repeated cues. Base, both overlays and POOR use independent playheads when they share a source; pause/resume includes POOR. Canvas skins receive a live cropped canvas instead of a cached first-frame bitmap. Videos used as sub-region sources disable the transcode resolution cap so authored coordinates remain valid.
- [x] Native, Canvas, LR2 and beatoraja keep every visible NONSTOP stage video synchronized through a crossfade. Each video uses its own cue time; changing the leading stage does not restart it, and a departed stage pauses. Backward/paused seek restores all visible stage videos, resume includes every active stage, and the intro gate still holds playback. A frozen cue clock keeps the selected movies running on the playback clock.
- [x] NONSTOP stitching remaps EXBMP-only filenames and BGA sub-region dependencies, preserving per-stage ids, crop coordinates and placement; mixed bmson output retains long internal ids. Canvas and beatoraja play views receive sub-region origins as well as the cropped images.
- [x] Browser and terminal load filenames declared only by `#EXBMPxx a,r,g,b filename`, including implicit POOR slot `00`; an explicit `#BMPxx` filename takes precedence. The comma-before-filename spelling remains accepted. Standard A5 SWBGA uses the rendering path described above.
- [x] Terminal renders `#BGAxx` sub-regions on base, both overlays and POOR, including implicit slot `00`. Crop coordinates refer to the original image or video before resizing or video-border trimming; `dx dy` places the crop on the 256×256 canvas, clipped at its edges. Base/replacement POOR uses black outside the crop; overlays retain transparency. Streamed video frames keep the same transform. Explicit BMP/EXBMP resources take precedence over a BGA alias; missing or cyclic aliases use the missing-resource frame.
- [x] Interpret channels `51-59` / `61-69` (and the extended `5A-5O` / `6A-6O`) as long notes. `#LNTYPE 1`, the default when `#LNTYPE` is omitted, pairs objects as start / end; `#LNTYPE 2` (MGQ) makes a run of consecutive non-`00` cells one long note
- [x] `#LNOBJ`: every declaration is kept in declaration order in `bms.lnObjs`, and the last one names the end object, as in LR2 and beatoraja; the object ends the long note started by the previous note on its lane and is not sounded (the HDX key-up sound is not adopted). A `#LNOBJ` object with no note before it becomes an ordinary note, which the next `#LNOBJ` object ends
- [x] Where `51-69` and `#LNOBJ` long notes start on the same lane and position, the `51-69` long note wins
- [x] The player keeps one note per lane and position: a `51-69` long note wins over a tap, otherwise the object of the later line; a replaced object is dropped with its keysound, and the keysound of a tap at the start of a long note plays as background. A note inside a long note or at its end is dropped with its keysound ([player spec — Duplicate notes](./player-spec.md#duplicate-notes))
- [x] Play channel `06` as the POOR BGA: it is shown on a miss and takes priority over `04` / `07` / `0A` while shown
- [x] Unless `#POORBGA` is `2`, use `#BMP00` as the POOR image until the first `06` object (a missing, unparsable or out-of-range `#POORBGA` is `0`)
- [x] Apply `#STP xxx[.yyy] zzzz` (and the short form `xxx zzzz`, read as `.000`) as a `zzzz` ms stop in timing; stops at one position add up

### Negative BPM (`#BPMxx` via channel 08) basis

LR2 is the baseline (issue #134; verified against OpenLR2's reconstruction of LR2 beta3 100201 — branch `LR2Beta3-v100201` at `583a385`, `LR2f.cpp` — and the matching code in LR2body.exe, plus hitkey's command memo and LR2's own `history.txt`):

- **Timing.** LR2 parses `#BPMxx` sign-preserving and integrates note times at **|BPM|** when it precomputes timing at load (`LR2_bmsload.cpp:2841-2843`) — the timeline never runs backwards. The timing resolver (`@be-music/chart-model`, `timing.ts`) does the same: it integrates `Math.abs(bpm)` and exposes the first reversing event's position as `TimingResolver.reversal` (beat and seconds), which the Resolved Chart carries as `ResolvedChart.reversal`. An undefined channel `08` slot behaves like an explicit `#BPMxx -1` and reverses at 1 BPM.
- **Truncation.** LR2 converts the BPM to int before its `< 0` check (LR2body.exe 0x42b960 `__ftol`): only `trunc(BPM) < 0` arms the reversal, so `-1 < BPM < 0` never reverses — it just crawls at |BPM|. NOWBPM shows `|trunc(BPM)|` for a negative value (0 for `-0.5`, 65 for `-65.5`) while timing keeps the full |BPM| (`TempoPoint.displayBPM`, `TimingResolver.displayBPMAtBeat`).
- **Event pump.** When the negative BPM fires, LR2's event pump freezes for good: no later BGM keysound, BGA cue, BPM, or STOP event fires, autoplay stops, and NOWBPM holds `|trunc(BPM)|`. On the reversal tick itself LR2 orders events by op (`CMP_NotesByRealTimingOp`, `LR2f.cpp:24013`): BGM (op 1), BPM (op 3) and the BGA layers (ops 4 / 6 / 7) fire **before** the negative BPM (op 8); STOP (op 9), lane sounds (10–29) and invisible objects (30+) on that tick are frozen. The engine, the offline renderer and the select-scene preview filter with `firesBeforeTempoReversal` (`0A` is grouped with the BGA layers). A movie BGA that is already playing keeps running; only cue changes stop.
- **Display.** LR2 mirrors the chart **position**, not the clock: past the reversal R it draws from `2·pos(R) − pos(now)`, where `pos(now)` keeps advancing through the |BPM| tempo map (`LR2f.cpp:2185-2188`; LR2body.exe 0x406d81). The reverse scroll therefore runs at the post-reversal tempo — at the |BPM| of the negative value, following later BPM changes in the timing table, and pausing during post-reversal STOPs — rather than retracing the pre-reversal tempo. The engine publishes `displayBeat = 2·beat(R) − beat(now)` on the UI frame (`mirrorBeatAtTempoReversal`); the TUI grid, the beatoraja layers and the web scene's `currentBeat` scroll from it. The displayed position can continue below zero. LR2's note-drawing rules carry on through the reversal: its `draw_count` never moves back, so a note, mine or bar line that went before the reversal stays gone as the scroll recedes, while the notes charted after the reversal, never judged, rise away from the line; under beatoraja's drawing rules (charts with SCROLL or SPEED) object times are compared with the mirrored judge clock (`resolveReversedDrawClock`).
- **Judging.** LR2 keeps judging presses on the mirrored clock `t' = 2R − now` (`LR2f.cpp:12624`, `:12931`; LR2body.exe 0x42c25b / 0x42c788). Notes within roughly R ± the BAD window stay hittable just after R, a press still fires an empty POOR while the lane's next note is within reach of `t'` (LR2's 1 s early reach, so for about a second past R), and because `t'` never passes R nothing is swept into a miss past it. An LN spanning R BADs when released (`LR2f.cpp:7613-7616`) and stays open if it never is. The engine's judge core gets the reversal as chart data (`reversalSeconds`) and judges presses, releases, and hold checks on that mirrored clock (logs, gauge history, and UI cues keep the true time), and the replay simulator mirrors post-reversal inputs the same way, so replays and re-simulations reproduce the run. Mines freeze at the reversal.
- **Exit and result.** LR2 checks the event count and song clock immediately after dispatching the reversing event (LR2body.exe 0x42bf02–0x42bf37). The stage finishes on that update if the event was last in the internal queue or the play clock has strictly passed the song end. Generated bar lines through measure 999 also occupy that queue. Otherwise the pump freezes and reaching the deadline on a later update does not finish the stage. Gauge failure and player exit still end it. Outstanding scorable notes, including open holds, set the gauge to zero on exit [R][D] (LR2body.exe 0x42c525).
- **Activation.** The first update strictly past the event captures the clock and chart position used for mirroring judgment and drawing. Replays store the observed time in microseconds.
- **Initial BPM.** A negative initial `#BPM` integrates signed time and does not itself arm a reversal. LR2body.exe's position conversion (0x4ad7e0) checks intervals in chart order and returns the final table position when none contains the clock.
- **Zero BPM policy.** An initial zero defaults to 130. A zero extended BPM reference keeps the preceding tempo.
- **Ruleset scope:** the LR2 model applies under every judge ruleset (`lr2` / `beatoraja` / `dx` / `plugout`), deliberately. Negative `#BPMxx` is an LR2-ism — the charts that use it (Sofa $15 → $1, U9, …) were authored and tuned against LR2's reverse scroll, so that is the presentation their authors intended. beatoraja itself rejects negative `#BPMxx` definitions at parse time (`BMSDecoder`: "#negative BPMはサポートされていません"), which would silently turn the gimmick into a plain tempo-continuation; we prefer the de facto behavior the charts were made for over that. The judge ruleset only picks windows, gauge, and scoring — chart timing interpretation, the mirrored judge clock, and the FAILED result are shared, and the offline renderer and the select-scene preview (which have no ruleset) agree with gameplay.
- Channel 03 (inline hex `01`–`FF`) can express neither zero nor negative values; a `00` pair is a rest.

Fixtures: [`test/fixtures/negative-bpm-reverse.bms`](../test/fixtures/negative-bpm-reverse.bms), [`negative-bpm-zero.bms`](../test/fixtures/negative-bpm-zero.bms), [`negative-bpm-undefined-slot.bms`](../test/fixtures/negative-bpm-undefined-slot.bms).

- [x] Timing interpretation of `#STP` format `xxx[.yyy] zzzz` and abbreviation `xxx zzzz`
- [x] Browser player: `#BGAxx` interpretation of sub-region cutting and placement parameters

### `#BASE`

`#BASE` is a beatoraja-compatible extension that selects the radix for BMS object IDs.
The default is `36`, which uses `0-9A-Z` and folds lowercase ASCII letters to uppercase.
`#BASE 62` switches indexed headers and object-stream tokens to case-sensitive `0-9A-Za-z`, so `0a` and `0A` are different IDs.

The parser pre-scans the BMS source for `#BASE 36` / `#BASE 62` before normal parsing starts.
The scan covers the whole file, as beatoraja's does, so `#BASE` may appear anywhere, even after object data, and control-flow blocks are not evaluated for it.
When the file has several `#BASE 36` / `#BASE 62` lines, the last one wins.
Unsupported values are ignored.

Runtime and round-trip behavior:

- `chart-parser` stores the active base in `bms.base`; `#BASE 36` is equivalent to the default and does not need to be emitted.
- `chart-writer` emits `#BASE 62` when `bms.base` is `62`.
- `#WAVxx`, `#BMPxx`, `#BPMxx`, `#STOPxx`, `#TEXTxx`, `#LNOBJ`, BGA-related indexed maps, and object-stream values are normalized with the active base.
- Control-flow contents (`#RANDOM` / `#IF` / `#SWITCH` blocks) use the same base as normal lines, so lowercase IDs inside branches survive parsing and branch resolution.
- `player-engine`, `chart-audio-renderer`, `chart-model`, and `player-browser` resolve sample, BGA, BPM/STOP, LN, mine, and timing references through `resolveBMSBase()` so base-62 lowercase IDs remain distinct at runtime.

Example:

```bms
#BASE 62
#WAV0a lower.wav
#WAV0A upper.wav
#00111:0a0A
```

This plays `lower.wav` and `upper.wav` as two different sample references.
Without `#BASE 62`, both keys fold into the same base-36 ID and the later definition wins.

### `#VOLWAV`

`chart-parser` holds `#VOLWAV` as a non-negative number in `bms.volWAV`.
`chart-writer` outputs the value of `bms.volWAV` as is if it exists, as `#VOLWAV n`.

During playback and rendering, `#VOLWAV` is treated as a linear gain applied to the entire score.
If omitted, the default value is `100`. A value with `0 < n < 200` gives the magnification `n / 100`; any other value plays at the original volume.

- `#VOLWAV 100`: Original volume
- `#VOLWAV 50`: Half the original volume
- `#VOLWAV 150`: `1.5` times the original volume
- `#VOLWAV 0`, `#VOLWAV 200` or above: Original volume

The range is beatoraja's (it applies `#VOLWAV` only for `0 < n < 200`); LR2 ignores `#VOLWAV`. Following beatoraja keeps `#VOLWAV 0` from muting a chart and large values from amplifying it into clipping. `@be-music/chart-model`'s `volWAVToLinearGain` implements the rule.

This magnification applies to real-time playback of `player-engine`, song selection screen preview, and `renderJSON()` / `renderChartFile()` of `chart-audio-renderer`.
It does not reproduce player- or hardware-specific volume differences, and is treated as a simple gain multiplication factor in actual equipment.

### `#xxx97` / `#xxx98`

`chart-parser` / `chart-writer` keep `97` / `98` as regular object channels.
`00` is treated as an empty token as usual, and only non-zero values ​​of `01-FF` are events.

During playback and rendering, `97` is treated as a dynamic bus volume on the BGM side and `98` on the playable/key side.
The value converts the hex integer `1-255` to the gain of `value / 255` and applies it from that point forward.

- `#xxx97`: Switch from `01` / BGM minimum volume to `FF` / original volume
- `#xxx98`: Switch from the minimum volume of `01` / KEY SOUND to the original volume of `FF` /
- `00`: Since it is a rest, it is not turned into an event, and the volume does not change.

In actual implementation, these channels themselves are not treated as sample triggers.
Also, volume changes will only be reflected in the initial gain of new sounds that are played after that point, and will not be reflected in the voices of the same type that are already playing.

## Chart text model

The [TEXT command observations](https://hitkey.nekokan.dyndns.info/cmds.htm#TEXTXX) describe channel `99` as text selection and nanasigroove `TEXT00` as miss text. `buildChartTextTimeline` resolves these selections on chart time, including BPM/STOP timing, and `pickChartText` performs stateless lookup for seek/restart. Before the first selection the timeline is empty; TEXT00 is not initial text. An empty definition or missing reference clears the previous selection. Zero object `00` remains a rest. Equal-time selections use the last cue in normalized IR order.

Display values remove one matching outer pair of double quotes, retaining inner whitespace and literal characters. Raw definitions stay unchanged in the IR and BMS/JSON round trips. Channel `99` never triggers a WAV with the same resource id. The engine publishes `PlayerUIFramePayload.chartText` for native, Canvas, LR2, beatoraja and terminal display. [ADR 0025](./adr/0025-chart-text-playback.md) defines Be-Music’s 0.5-chart-second miss override, pause/seek/restart/reversal rules and one-second final-cue presentation tail. NONSTOP hosts pass the stage-owned `NonstopStitchMap.chartText` program as `chartTextStages`; FIT, trimmed starts, empty-stage clears and per-stage TEXT00 use the same source-clock rules. Browser hosts connect this automatically.

## Chart-authored option declarations

Repeated `#OPTION` lines combine whole vendor-specific declarations. The parser retains them in `bms.options`; `bms.option` remains a legacy last-value alias. Never split these payloads on whitespace: charatbeatHDX declarations can contain numeric arguments. For charts with control flow, the complete ordered OPTION program is interleaved with the branch directives; resolving the chosen outcome rebuilds the active declaration list without appending unconditional lines twice. Canonical BMS and Be-Music JSON preserve the order and payloads, as well as unknown option IDs.

`buildChartOptionTimeline` collects initial declarations and timed channel `A6` references after RANDOM/SWITCH resolution. It follows BPM/STOP timing, preserves base-62 IDs and normalized-IR order at equal times, and retains undefined references for later diagnostics. Object `00` is a rest. The timeline collects whole declarations. `compileChartOptions` compiles supported effective operations and diagnostics; `resolveChartOptionsAt` performs stateless lookup at chart microseconds. HI-SPEED now executes across engine, browser and terminal at its authored 0.25–100 range, preserving hundredths and initial legacy numeric HSP aliases. [ADR 0026](./adr/0026-chart-authored-display-options.md) defines compulsory precedence, equal-time IR order, replay profiles, clear/seek/reversal and unchanged rank eligibility. NONSTOP retains stage-owned effective programs in `NonstopStitchMap.chartOptions`, including FIT time, trimmed starts and empty-stage clears. Browser hosts connect them automatically. Program profile version 2 also executes HIDDEN, CHANGE-HS and the CRAZY size / wave subfamilies with documented Be-Music formulas ([ADR 0032](./adr/0032-chart-authored-visual-families.md)); version 3 adds HIDDEN_M-SUDDEN, the remaining visual CRAZY options and the initial-only legacy `HID-*` / `CRA-*` aliases ([ADR 0036](./adr/0036-chart-authored-skin-level-options.md)). `compileChartPlayOptions` compiles initial RANDOM and judgment CRAZY declarations into the play's gameplay options, which replace the player's lane and mine options and narrow the judge windows ([ADR 0033](./adr/0033-chart-authored-gameplay-options.md)); their timed use is diagnosed `initial-only-option`. The same program carries initial NOTES DOUBLE / COPY / DBLCOPY, which the engine's chart preparation runs as note conversions, COPY making a 5 / 7 KEY chart 10 / 14 KEY outside a course ([ADR 0035](./adr/0035-chart-authored-notes-options.md)). `compileChartGaugeOptions` reads initial GAMELEVEL and EXTRA, which select the play's gauge on each ruleset ([ADR 0034](./adr/0034-chart-authored-gauge-options.md)); their timed use is diagnosed the same way. Other families are diagnosed without effect; see the [support boundary](./research/chart-authored-options.md#support-boundary-decision).

### Legacy nanasigroove options

Be-Music uses nanasigroove 1.552 as its compatibility reference for legacy `774:` IDs. A chart supplies no target nanasigroove version, so it uses the same interpretation on every player. The audit found no `#OPTION` declarations in 6,301 BMS-family files. [Decision in #1075](https://github.com/nulltask/be-music/issues/1075) · [hitkey’s option catalog](https://hitkey.nekokan.dyndns.info/option.htm)

| Initial option     | Behavior in 1.552                        | Be-Music support                                       |
| ------------------ | ---------------------------------------- | ------------------------------------------------------ |
| `774:HSP-CHANGE`   | Leaves HI-SPEED alone                    | Leaves HI-SPEED alone and reports `unsupported-option` |
| `774:GTP-COOL`     | Same gauge as `GTP-FULL` and `GTP-EXTRA` | `unsupported-option`                                   |
| `774:GLV-TOTAL100` | Same gauge as `GLV-VERYHARD`             | `unsupported-option`                                   |
| `774:GLV-ABYSS`    | Same gauge as `GLV-VERYHARD`             | `unsupported-option`                                   |
| `774:CRA-2JUDGE`   | Equivalent to `CRAZY_HELLJUDGE`          | Halves judgment windows                                |

## KaleidBeat extensions

KaleidBeat adds its own commands to BMS, in `.bmc` files, and a dialect for synthesized charts, `.bmd`. Be-Music reads both, keeps every command in `bms`, and writes it back.

- Played: `#CNOBJ`, `#HCNOBJ`, `#HLNOBJ` and `#LNMODE 4` (HLN); `#4K`, `#6K` and `#8K`; potion notes (`Fx` / `Gx`); dummy objects (`Hx`–`Ox`); `ST` bar lines; the FREE ZONE objects `SF`–`SI`; the `#OPTION` words `CONSTANT`, `FORECAST`, `DISPLAYINVISIBLE` and `STRICTMINE`; the `.bmd` sound definitions, synthesized with the chart's `#SOUNDFONT` or the default SoundFont; `#MAKER`, shown as the sub-artist when `#SUBARTIST` is absent; `#CONDITIONAL` blocks, whose branch is picked during play; the chart's own loading images and system sounds, with `#SONGSOUNDMODE`; `#BGAOVERFLOW`.
- A song list counts the notes and the length of a `#CONDITIONAL` block from its first `#DEFAULT` branch, and leaves out a block inside an `#IF` or a `#SWITCH`.
- Browser only: `#TARGETHASH`. Assets a difficulty patch lacks are looked up beside the chart it names, when the same source holds exactly one such chart.

[KaleidBeat extensions](./research/kaleidbeat-extensions.md) lists each command with its source, the choices Be-Music made and the open questions.

## Runtime support boundary

Preserving syntax does not imply player execution. `#MIDIFILE` (`bms.midiFile`) is synthesized and played from the start of the chart; [ADR 0069](./adr/0069-midi-file-background-sound.md) defines how. `#VIDEOFILE` (`bms.videoFile`) repeats under every BGA image from the start of the chart, changed by `#VIDEOf/s`, `#VIDEODLY` and `#VIDEOCOLORS`, and `#MOVIE` (`bms.movie`) plays once in the place of the still base images; [ADR 0073](./adr/0073-chart-video-headers.md) defines both. `#WAVCMD` applies pitch, percentage volume and playback-duration limits. `#EXWAVxx` applies volume, stereo balance, native-rate frequency and the `r` rate; [ADR 0024](./adr/0024-extended-bms-audio.md) defines their composition. The [original MacBeat specification](http://harinezumi.s14.xrea.com/download/mbm.txt) defines pitch 60 as unity, volume 100 as unity and command `02` as duration in 0.5 ms units (zero plays to the original end), not looping. Be-Music multiplies WAVCMD percentage gain, EXWAV attenuation, VOLWAV and dynamic bus gain. For duplicate WAVCMD parameters, the last value for each slot/parameter wins; this is Be-Music policy because MacBeat leaves duplication undefined. EXWAV playback clamps volume to -10000..0, with -10000 silent. `BMSExWAV.volumeMillibels` and `exWAVVolumeMillibelsToLinearGain` use millibels (hundredths of a decibel). `#TEXTxx` drives chart text as described above; pomu's obsolete `#SONGxx` (`bms.songText`) fills an index `#TEXTxx` leaves undefined, whichever line comes first, and is written back as `#SONGxx`. `#CHANGEOPTIONxx` executes supported HI-SPEED, HIDDEN and CHANGE-HS operations and the visual CRAZY options; other families currently produce diagnostics rather than effects.

Header and object interpretation follows the support tables above and this document’s control-flow rules. Asset lookup is defined in [format compatibility](./format-compat.md), browser-specific rendering in the [browser player specification](./player-browser.md), and terminal rendering and audio in the [terminal player specification](./player-tui.md).

## Player-Specific Behavior

- Automatically determine lane mode from used channel (`5 KEY SP`, `5 KEY DP`, `7 KEY SP`, `14 KEY DP`, `9 KEY`, `24 KEY SP`, `48 KEY DP`)
- Every host (the engine, the CLI, and the web player) decides the lane mode with one shared rule, `resolveChartPlayVariant` in `@be-music/chart-model`, unless the host declares the variant explicitly. For a play it runs over the chart after `#RANDOM` / `#SWITCH` are resolved, so lanes a chosen branch adds count
- Lane usage counts the `1x` / `2x` lane channels and the `5x` / `6x` `#LNTYPE` long-note channels on the lanes they map to (so `#LNOBJ` and `#LNTYPE` spellings of a chart agree). KaleidBeat potion notes and dummy objects count as a use of their lane. Mines (`Dx` / `Ex`) and invisible objects (`3x` / `4x`) count for the 2P side and the 6 / 7 key columns, as in beatoraja (LR2 counts the invisible ones), but are no sign of a 9 KEY or 24 / 48 KEY chart
- A mode the chart declares comes first: `#4K` / `#6K` / `#8K` (scratchless keyboards), a bmson `mode_hint` that names a keyboard or `generic-Nkeys`, or an LRX `lanetype`
- Extended lane channels (`1A..1O` / `2A..2O`) then select `24 KEY SP` / `48 KEY DP` ahead of the rules below
- be-music-specific: channels `1P` / `1Q` (`2P` / `2Q` on the 2P side) are the 24 / 48 KEY wheel, up / down — the BMS spelling of the bmson `keyboard-24k` wheel lanes (`x` = 25 / 26). Other BMS players do not define these channels. They count as extended lanes, so they select the keyboard modes too
- A `.pms` chart (or a Nanasi Groove 2 `.n2s` chart, which holds one) is `9 KEY` regardless of its channels; this is checked right after the extended-lane rule, before the content rules [n2s implementation specification](./n2s-spec.md)
- `9 KEY` is also detected from content: `#PLAYER 3` with channel `17` (when the That-Which-Must-Not-Be-Named 2P side `21` / `26..29` is absent; with it the chart is That-Which-Must-Not-Be-Named DP with a FREE ZONE), a 1P chart that uses every channel `11..19`, and a chart that uses `22..25` without `21` / `26..29` (PMS-STD written as `.bms` / `.bme`)
- Otherwise the That-Which-Must-Not-Be-Named families apply: a 6 / 7 key column (`18` / `19` / `28` / `29`) means `7 KEY SP` / `14 KEY DP`, otherwise `5 KEY SP` / `5 KEY DP`. The lanes in use decide, whatever the extension: a `.bme` chart without a 6 / 7 key column is `5 KEY SP` / `5 KEY DP`, as in beatoraja (Be-Music decision; see [format-compat §5](./format-compat.md#5-be-music-decisions-in-short))
- `.pms` The 9KEY of the musical score is estimated from the standard array (`PMS-STD`) / compatible array (`PMS-COMPAT`) from the channel distribution and reflected in the `LANE` display.
- FREE ZONE (`17` / `27`) does not create an independent lane and draws on the scratch lane (`16` / `26`); under `9 KEY` and the `24 KEY` / `48 KEY` keyboard modes those channels are ordinary lanes instead
- FREE ZONE Note length is fixed at quarter note
- FREE ZONE is not subject to judgment (not included in `TOTAL` / `EX-SCORE` / `SCORE`)
- The BGA viewport is black where no picture covers it. On a beatoraja skin the black is drawn only while there is no base image, as in beatoraja, so the skin shows beside a fitted picture
- For scores containing control syntax, the selected `#RANDOM` pattern is displayed in `RANDOM current/total` format.
- During play, `Shift+R` will restart the performance from the beginning, and `#RANDOM` will be redrawn.
- The default keyboard layout for That-Which-Must-Not-Be-Named series is `Z S X D C F V` for 1P and `B H N J M K ,` for 2P.
- Automatically opt-in to kitty keyboard protocol for key input, use left/right `Shift` for 1P/2P scratch, left/right `Ctrl` for reverse scratch
- On macOS, use left/right `Option` instead of left/right `Ctrl` for reverse scratch
- Conventional input, on terminals without a key protocol, does not report `Shift`, `Ctrl` or `Option` on their own, so the scratch has no key there. Use `--auto-scratch`.
- HIGH-SPEED operation is performed with `Alt/Option` + lane input (decelerate on odd lanes, accelerate on even lanes)
- The song selection screen preview gives priority to `#PREVIEW`, and if it is not specified or its file cannot be played, it will generate a fallback from the first pronunciation of the score.
- Rendering of the song selection screen preview is interrupted when the focus moves, but if it is the same `#PREVIEW` (same real file) or the same fallback signature, it will continue playing (fallback ignores performance channel arrangement differences)
- The result screen waits for `Enter` / `Esc`, and `r` plays the same chart again, in single-chart and directory mode alike.
- Result transition is executed after waiting for the draining of the audio being played, instead of a fixed waiting time.

### player judgment/audio rules

- FAST/SLOW adds only `GREAT` / `GOOD`, not `PERFECT`
- How a long note is judged depends on its kind and the ruleset ([Player judgment](./player-judgment.md)). The end object is not sounded.
- Playback audio uses real-time trigger method for any of `AUTO` / `AUTO SCRATCH` / `MANUAL`
- `--play-volume` applies to performance lanes, `--bgm-volume` applies to non-performance lanes.
- `SC` / Landmine / `LNOBJ` Exclude terminal suppression target events from audio trigger targets
- Undefined, missing, or undecodable `#WAVxx` references are treated as silence (a substitute debug tone can be enabled with the `missingSampleToneSeconds` option)

### SCROLL/BPM/STOP compatibility policy

- In `SCROLL 0`, when multiple notes overlap in the same lane and same drawing cell, the preceding note is placed at the reference position, and the subsequent notes are stacked in order toward the side (upward) away from the judgment line.
- Web player: `SCROLL < 0` runs notes backwards as beatoraja does; a note still ahead that ends up below the judgement line is drawn there, down to the bottom of the stage ([Browser player — Note visibility](./player-browser.md#note-visibility))
- Terminal player: `SCROLL < 0` prioritizes "maintaining note approach display" rather than "faithful reproduction of backward running display", and drawing distance is handled by `abs(distance)`
- Visible search for `SCROLL` is capped at `MAX_SCROLL_LOOKAHEAD_BEATS` (`4 * 64` beat, in `packages/player-terminal/src/tui/tui.ts`)
- As in beatoraja's `LaneRenderer`, the search ends at the first point where the chart runs past the top of the lane: notes a later negative `SCROLL` brings back into the lane are not drawn until the playhead reaches them (web player and terminal player; see [Browser player — Note visibility](./player-browser.md#note-visibility))
- Even with gimmicks that include BPM×`100001` + `STOP` correction, the BPM display uses the value used in internal time calculation as is.
- Beatoraja-specific drawing bug-dependent scores are not compatible, and a reproduction mode is not implemented at this time.
- Verify regression of the above policy with `packages/player-terminal/src/tui/lane-stacking.test.ts`, `packages/chart-model/src/timelines.test.ts`, `packages/player-terminal/src/bga.test.ts`

## Handling of event location

- `data` splits by two characters, `00` is empty event
- `data` is truncated at the first whitespace character; everything after it is ignored
- Characters outside the object ID alphabet are skipped without taking a slot, and a trailing odd character is dropped
- Position is kept as `position: [numerator, denominator]`
- `denominator = number of tokens`
- `numerator = zero-based token index`

## Character Encoding

- Adopt UTF-8 / UTF-16LE / UTF-16BE with BOM first
- If there is no BOM, resolve the `#CHARSET` declaration (only when it canonicalizes to a supported encoding)
- ASCII-only files are treated as UTF-8
- A buffer that passes strict UTF-8 validation (fatal decode succeeds with multibyte sequences present) is UTF-8
- A buffer whose every non-ASCII byte pairs up as KS X 1001 (`0xA1`–`0xFE` lead and trail, beatoraja's EUC-KR probe) and whose non-ASCII text is at least 90 % Hangul syllables is Korean `euc-kr`
- Otherwise infer by scoring `shift_jis`, `utf8`, `euc-jp`, `latin1`
- This detection is unified in `@be-music/chart-parser`'s `decodeBMSText`, so CLI / TUI / Web all produce the same result

## chart-writer rules

- Determine intra-measure resolution from denominator information of `position`
- For the same measure and same channel, the least common multiple of the denominator is used.
- With the `maxResolution` option of `stringifyBMS` (the CLI has none), the resolution stops at that limit. Objects are rounded to that grid, and of those that land on one cell only the last is written.
- A chart read from bmson is converted where BMS spells things differently: long notes become `#LNTYPE 1` pairs on `5x` / `6x` with `#LNMODE` from `ln_type` / `t`, a mine's value becomes its damage in base 36 (its sample becomes `#WAV00`), `judge_rank` becomes `#DEFEXRANK`, and the percentage `total` is not written as `#TOTAL`. Native bmson BGA becomes `#BMPxx` resources on unused two-character keys and `04` / `07` / `06` objects at their pulses; a clear (id 0) or an id without a header points at one undefined key. bmson sequences, `id_set`, conditions and intervals have no BMS form and are reported through `onDiagnostic` and skipped, as is the difference in layer black transparency (#840). Details: [bmson spec — Converting between BMS and bmson](./bmson-spec.md#converting-between-bms-and-bmson)

## Evaluation rules for control constructs

- `chart-parser` retains control syntax as `bms.controlFlow` and does not commit branches when parsing
- Branches are decided once per play by explicit draws (`RandomDraws`, drawn with `drawRandomOutcomes`); `evaluateControlFlow` in `@be-music/chart-model` is the only evaluator, and the parser's `resolveBMSControlFlowWithDraws` expands the active blocks into a resolved chart without `bms.controlFlow`. Hosts resolve before playback or rendering and hand the engine the resolved chart with its draws ([Player spec — Handling control syntax](./player-spec.md#handling-control-syntax))
- `#RANDOM n` / `#SWITCH n` generate integers of `1..n` and use them as selection values
- `#SETRANDOM n` / `#SETSWITCH n` fix the selection value
- `#IF` chain branches at the current RANDOM selection value, `#ELSEIF` / `#ELSE` are invalid if there is a previously established branch
- `#SWITCH` chain evaluates `#CASE` / `#DEF` and aborts at `#SKIP` until `#ENDSW`
- `#SWITCH` falls through to subsequent `#CASE` / `#DEF` if `#SKIP` is missing
- Header lines apply in file order, as in LR2 and beatoraja: a definition in a taken branch beats an earlier top-level line of the same header and loses to a later one. The parser marks a branch header that a later top-level line overrides (`overriddenByLaterHeader`) and resolution skips it; repeatable headers (`#STP`, `#WAVCMD`, `#OPTION`) add up
- BPM, STOP, SCROLL and SPEED objects go by file order too: of several at one position the one of the later line counts, whether that line is in a taken branch or outside. So do measure lengths (`02`): of several for one measure the later line counts. The parser records the order (`bmsLineOrder`) where a measure and channel has several lines, for a measure length where one of them is inside control flow

`evaluateControlFlow` walks `bms.controlFlow` once, line by line, over one stack of `#RANDOM` / `#IF` / `#SWITCH` frames. Each line is handled like this:

```mermaid
flowchart TD
  line(["each line, in file order"]) --> kind{"line kind"}
  kind -->|"#RANDOM / #SWITCH<br/>#SETRANDOM / #SETSWITCH"| push["push a frame with<br/>its draw's value"]
  kind -->|"#IF / #ELSEIF / #ELSE"| ifs["push or update the<br/>innermost #IF frame"]
  kind -->|"#CASE / #DEF / #SKIP"| sw["update the innermost<br/>#SWITCH frame"]
  kind -->|"#ENDIF / #ENDRANDOM / #ENDSW"| pop["remove the innermost<br/>frame of its kind"]
  kind -->|"header or object"| active{"innermost #IF and every<br/>#SWITCH frame active?"}
  active -->|yes| apply["apply the line"]
  active -->|no| skip["skip the line"]
```
