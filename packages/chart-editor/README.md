[Japanese version](./README.ja.md)

# @be-music/chart-editor

A chart editing library and the `bms-editor` CLI for importing, modifying and exporting BMS, bmson and Be-Music JSON charts.

## Commands

`init`, `import`, `export`, `set-meta`, `add-note`, `delete-note`, `list-notes`

## Usage

Run the editor from the repository root:

```bash
pnpm run editor import chart.bms chart.json
pnpm run editor set-meta chart.json title New Title
pnpm run editor add-note chart.json 0 11 1 2 01
pnpm run editor export chart.json chart.bms
```

`set-meta` takes a BMS header name without the `#`, for a bmson chart too: it sets the `info` field the header stands for (`playlevel` is `level`, `bpm` is `init_bpm`). A header whose lines add up, such as `#STP` or `#WAVCMD`, gets one more line. An empty value (`""`) takes the header out, with all of its lines outside control flow. The lines inside a branch of `#RANDOM`, `#SWITCH` or `#CONDITIONAL` stay as they are.

`export` prints what the written file cannot hold as the chart has it to standard error, and `exportChart` passes it to `onDiagnostic`. [Reported losses](../../docs/format-compat.md#41-reported-losses) lists the codes.
