[日本語版](./0073-chart-video-headers.ja.md)

# Play a chart's `#VIDEOFILE` under its images and its `#MOVIE` as its base image

## Context

A video BGA is usually a file in `#BMPxx` that channel `04` starts. Two older headers name a video that starts by itself, with the chart. The [command memo](https://hitkey.nekokan.dyndns.info/cmds.htm#VIDEOFILE) describes both [C]:

| Header       | Origin    | Also in                             | What the memo says                                                                                                                                                                                                                                              |
| ------------ | --------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#VIDEOFILE` | bemaniaDX | TypeAce, Be-Pachi Music, RDM, ruvit | Plays from `#000` and repeats while the chart runs; its sound is ignored. bemaniaDX draws it under `04` and `07` and makes the black of both transparent, and on a miss `06` takes their place above the video. RDM and ruvit show either the video or the BGA. |
| `#MOVIE`     | DXEmu     | IIDXv, HDX                          | Plays from the head of `#000`, once, silently, and stops on its last frame. It wins over still images on `04` and loses to a video there.                                                                                                                       |

bemaniaDX adds three headers that change `#VIDEOFILE`: `#VIDEOf/s` sets its frame rate, `#VIDEODLY` "from what frame a video is played back", and `#VIDEOCOLORS` its bit depth, 16 when omitted.

LR2 [C] and beatoraja [V] read none of them, and none of the 5,344 charts of the [corpus scan](../research/historical-bms-commands.md) uses one. Be-Music kept `#VIDEOFILE` and played nothing. [#849](https://github.com/nulltask/be-music/issues/849) had left `#VIDEOCOLORS` out for good, because a decoder chooses its own output format; but the depth can be applied to the decoded picture. ([C] and [V] are the [evidence labels](../format-compat.md#13-evidence-labels).)

## Decision

**Give each header the place its own player gave it.** A `#VIDEOFILE` is a plane of its own, under every image. A `#MOVIE` takes the place of the base image. Neither becomes a `#BMPxx` slot or a channel event, so no BMP id is taken and the event list, which the fingerprint and the replay read, stays as authored.

```mermaid
flowchart BT
  videofile["#VIDEOFILE"] --> base["Base (04)<br/>or #MOVIE"]
  base --> layer["Layer (07)"]
  layer --> layer2["Layer 2 (0A)"]
  videofile --> poor["POOR (06) that replaces 04 / 07 / 0A"]
```

**Follow bemaniaDX for `#VIDEOFILE`**, the origin of the header and the one player whose layering the memo spells out. In a chart whose video is found, a still image on `04` or `06` loses its black as one on `07` does, and no black canvas is drawn around a small one. A video in `#BMPxx` on `04` stays opaque, so it covers the `#VIDEOFILE`.

The memo leaves the rest open. These answers are Be-Music's:

| Question                       | Behavior                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Both headers in one chart      | `#VIDEOFILE` plays, which more players read. `#MOVIE` is not a fallback for it.                                                                                                      |
| `#VIDEODLY n`                  | The video starts at its frame `n`, counted from 0. The memo also calls it a delay, which could mean that the video appears late.                                                     |
| `#VIDEOf/s n`                  | The video runs at `n` / its own rate: 30 plays a 15 fps file twice as fast.                                                                                                          |
| Unknown frame rate             | Neither header can be applied. The video plays from its start at its own rate, with a warning in the browser's log.                                                                  |
| `#VIDEOCOLORS n`               | 16 keeps 5-6-5 bits of red, green and blue, 15 keeps 5-5-5 and 8 keeps 3-3-2. Other values change nothing: 24 and 32 lose no colour, and a palette of 1 or 4 bits is not documented. |
| `#VIDEOCOLORS` omitted         | Full colour. bemaniaDX's default of 16 would coarsen every `#VIDEOFILE` whose author did not ask for it.                                                                             |
| The three headers and `#MOVIE` | They do not apply. They belong to bemaniaDX, which does not read `#MOVIE`.                                                                                                           |
| End of a repeated video        | It starts over at its first frame, not at the frame of `#VIDEODLY`.                                                                                                                  |
| Pause, seek, tempo             | The video stands where the chart stands, as a video in `#BMPxx` does. A tempo option speeds it up with the chart.                                                                    |
| Length of the play             | Unchanged. The video neither extends nor cuts the chart.                                                                                                                             |
| `#ARGB` and opacity channels   | They act on the four BGA planes, so they do not change a `#VIDEOFILE`. A `#MOVIE` is drawn as the base image and follows the base's.                                                 |
| NONSTOP                        | Each stage's video starts where that stage's second 0 falls, at the stage's rate and through its crossfade.                                                                          |
| File lookup                    | As for `#BMPxx`: the chart's folder, ignoring case, then other extensions.                                                                                                           |
| Several lines of one header    | The last one wins, as for any header.                                                                                                                                                |

**Play on without it.** When the file is missing, the chart plays as if the header were not there: the images keep their black, and the base images show where a `#MOVIE` would. A file that cannot be decoded is left out too, with one difference in the browser, described below.

## Consequences

- Every way of drawing the BGA shows both headers: Native, Canvas, LR2 skins, beatoraja skins, and the terminal's ANSI and Kitty output. A Be-Music Skin that composites the BGA itself receives the `#VIDEOFILE` as `videoFile` and a `#MOVIE` as `base`. One that ignores `videoFile` shows the images alone.
- Browsers do not tell the frame rate of a video. Be-Music reads it from the header of an AVI or MPEG file and measures it from the packets of the others, only for a chart that has `#VIDEOf/s` or `#VIDEODLY`.
- The terminal keeps the black of a PNG on `04`, as it does on a layer, because it takes a PNG's own alpha for its transparency.
- The terminal repeats a video once it has decoded all of it, because the length a file states can be wrong or missing. Until then it holds the last frame it has.
- The Registry delivers the video with the chart, and reports a missing one with the missing images.
- The browser keys out the black of the images while it loads them, before it knows whether the video decodes. For a video that does not, the images' black shows the background of the BGA frame instead.
- A NONSTOP course plays only in the browser; the terminal has none.

## Considered options

- **Turn the header into a `#BMPxx` slot and a `04` event at the start.** It would reuse the whole path, but it would take a BMP id that the chart may use, add an event to the list the fingerprint reads, and leave no plane for the images above a `#VIDEOFILE`.
- **Show either the video or the BGA, as RDM and ruvit do.** A chart written for bemaniaDX would lose its images.
- **Keep black opaque on `04`.** Any base image would then hide the video for good.
- **Read `#VIDEODLY` as the time before the video appears.** The memo's first sentence names a frame of the video, and its default is frame 0.
