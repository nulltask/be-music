[日本語版はこちら](./README.ja.md)

# Comparing charts with beatoraja

`compare-beatoraja.ts` reads every chart of a folder with beatoraja's own parser and with Be-Music, and reports where the two differ. It compares the key mode, the note count, and the lane, position and time of every note, mine and invisible object, with the end and kind of long notes and the damage of mines. It does not compare sounds, BGA, scrolling or judgments.

## Running it

It needs Java 21 and two JAR files of beatoraja, which the repository does not hold:

- `lib/jbms-parser.jar` from the source of the beatoraja release to compare with. Put it first.
- `beatoraja.jar` from any release, for the JSON library that bmson charts need.

```bash
BEATORAJA_CLASSPATH=path/to/jbms-parser.jar:path/to/beatoraja.jar pnpm run compare:beatoraja path/to/charts
```

`--classpath` replaces the variable, `--output` names the report and `--limit` stops after that many charts. Charts with the same content are read once. Every `#RANDOM` draws 1 on both sides.

The report goes to `tmp/compatibility/beatoraja-charts.json`. It names the JAR files by hash, counts the differences by kind and lists up to three examples of each kind for every chart. It holds local paths, so do not commit it.

## Reading the differences

A difference is not automatically a bug. Look for the behavior in the [compatibility notes](../../docs/format-compat.md) first. These are deliberate:

| Difference                                 | Reason                                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `note-time` after a fractional STOP        | `#STOPxx` is read as an integer, as in LR2                                                                         |
| `note-time` after a negative BPM           | LR2's reverse scroll                                                                                               |
| `note-extra` by an `#LNOBJ` or an LN       | An end without a start, and a start without an end, are ordinary notes, as in LR2                                  |
| Any kind by an object line without a colon | LR2 takes any character there; beatoraja reads the line from its `#` on and makes notes of the measure and channel |
| `mode` `POPN_9K`                           | 9 KEY is also detected from `22`–`25` without the rest of the 2P side, and from `17` under `#PLAYER 3`             |
| `mode` `BEAT_7K` against `BEAT_5K`         | The lanes of a bmson chart decide, not `beat-7k`                                                                   |
| Anything by a command it does not read     | `#STP`, `#LNTYPE 2` and the 24 / 48 KEY channels, for example                                                      |

beatoraja keeps whole microseconds and cuts each STOP to one. Times may therefore differ by 2 µs, and by 1 µs more for each STOP of the chart.

To keep a case, reduce it to a minimal chart and add a test next to the code that reads it.
