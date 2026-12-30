---
'@be-music/player-engine': patch
---

Give the same order of judgments when a BMD play is re-judged under another ruleset and a press came shortly before a `#CONDITIONAL` block that could have changed the note in front of it but did not. The play under that ruleset waits for the block, while re-judging gave the judgment at once, so the combo, the gauge or the empty POORs could differ. The replay now names the last block that had a say in a note, in the new optional field `decidingBlock`.
