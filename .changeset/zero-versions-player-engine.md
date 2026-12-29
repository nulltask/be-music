---
'@be-music/player-engine': minor
---

Every version a replay names is now 0, and `parseReplay` and `parseCourseReplay` refuse a replay that names another version or lacks one. **Replays recorded with earlier releases can no longer be played or judged again.** The rules that judged them as they were played are gone: the conversion of long notes, the rules of beatoraja 0.8.9, the NONSTOP stitching rules 1 to 9 and the earlier option programs.

Earlier spellings of option values, such as `lr2:RANDOM` and `dx:S-RANDOM`, are no longer read.

Removed exports: `canonicalOptionValue`, `migrateOptionValue`, `NONSTOP_STITCH_VERSIONS`, `CURRENT_BEATORAJA_RULES`, `hasBeatorajaRulesSince`, `resolveReplayBeatorajaRules`, `hasNativeLongNotes`, `hasLegacyLongNoteStructure`, `hasLegacyCourseLongNoteStructure`, `legacyLongNoteMode` and `withJudgedLongNotes`. `BEATORAJA_RULES` is now the one release, `0.9.0`, instead of a list.
