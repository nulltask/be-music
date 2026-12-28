[日本語](./scoreboard-positioning.ja.md)

> This note compares the Scoreboard as of `9cf4bacb9`. Since then it has gained score reports and moderation, replay statistics, local reference scores, lists that compare a player's bests with a rival's, rivals on LR2 and beatoraja skins, and progress for the tables the Registry publishes. See the specification for current behavior.

# Scoreboard positioning

Investigated 2026-12-13. The question: where is the Scoreboard ahead of the other online rankings for BMS, and where is it behind? See the [Scoreboard specification](../scoreboard.md) for what the Scoreboard does.

This note names no service. It compares the Scoreboard with three kinds of service:

| Kind                           | What it is                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------- |
| Rankings for desktop players   | A ranking server that an installed player submits to, often several at once   |
| Score trackers                 | A site that collects scores from several players and analyses them            |
| Players with their own ranking | A player, installed or in the browser, whose ranking only its own plays reach |

Sources: for Be-Music, the implementation in `packages/app-scoreboard`, `packages/app-play` and `packages/app-registry` through `9cf4bacb9`. For the other services, community guides and the services' public documentation. Parts of those guides date from 2021, and no service was signed in to or exercised, so their features and activity may have changed. That those rankings store the result the player reports, without recomputing it, is an understanding this investigation did not verify.

## Summary

- **Ahead**: the server recomputes every result from the replay, ranks one play under three rulesets, keeps every replay and plays it back in the browser, and needs no install.
- **Behind**: it has few players and little history, almost no moderation, and no way in for scores from other players.
- **Not behind, although it may look so**: ranking score targets and a ghost of the top run both work. The web player builds them from the ranking and replay APIs.

## Where the Scoreboard is ahead

- **Recomputed results.** A submission carries the replay, and the server recomputes the result from its inputs. It does not use the figures the client cached (`packages/app-scoreboard/src/scores/submit.ts`). The other rankings are understood to store what the player reports.
- **Three rulesets from one play.** Each play is rejudged under three rulesets and ranked in all three. The other rankings each rank under the rules of the player that submitted, so their figures cannot be compared across players.
- **Chart identity by content.** A chart is identified by its Be-Music Fingerprint, with the file's SHA-256 and MD5 kept as aliases. Re-saved or re-encoded files of one chart share a ranking. The other rankings key a chart by a file hash.
- **Course identity by content.** A course is identified by its kind, constraints and stage charts, not by its name. The same course read from different definition files shares a ranking.
- **Replays anyone can watch.** Every ranked play keeps its replay, and a score page opens it in the web player. The top run's replay also serves as a ghost (`packages/app-play/src/services/ghost.ts`).
- **Targets from the ranking.** The score target can be the EX score at a place on the chart's ranking (`packages/app-play/src/services/ranking-target.ts`).
- **No install, low barrier.** A guest account is enough to submit, and a passkey or a linked sign-in makes it a regular account. Rankings for desktop players need an installed player, and some need a particular build of it.
- **Full history.** Every submission is stored, not only the best. Bests for EX score, lamp and miss count are held separately, each pointing at the play that set it.
- **Pages and sharing.** Score, chart, course and player pages, share images, and a generated OpenAPI document come with the service.
- **Difficulty tables in the same account.** The Registry creates and publishes difficulty tables and courses, and the web player lists the imported courses in music select.

## Where the Scoreboard is behind

- **Players and history.** The other rankings hold many years of scores from large communities. The Scoreboard is a public beta and says its rankings may be reset.
- **Rivals.** Rivals exist (one-way, as a score target and a ghost), but a skin's rival slots stay empty and there is no feed of what rivals played. Rankings for desktop players have had rivals for years.
- **Moderation.** A player can hide their own plays, submissions are rate-limited, and a chart is listed once two non-guest players have played it or it matches a tracked difficulty table. There is no report route, no admin view, no ban, and no detection of unusual input. A recomputed result is not proof that a person played it.
- **Scores from elsewhere.** Only the web player submits. The terminal player does not, and nothing imports scores from other players. Score trackers accept scores from several players and from score files.
- **Progress by difficulty table.** A player's page links to their lamps per level of a table, under the three rulesets side by side. It covers a fixed list of tables and counts unmatched entries as unplayed; lamp viewers and score trackers read a player's whole local score database.
- **Analysis.** There is no skill rating, goal, session or folder view. Score trackers are built around these.
- **Community features.** A player can run an event: a ranking over a few charts and a period that others join through a link. There is no chart level voting and no shared collection that appears in music select; some rankings for desktop players have them.
- **Multiplayer and social.** There is no online versus play, chat, title or achievement. Some players with their own ranking have them.
- **Ecosystem.** Difficulty table sites and lamp viewers read the established rankings' accounts and data. None reads the Scoreboard.

## By kind of service

| Compared with                  | The Scoreboard is ahead in                                     | The Scoreboard is behind in                                 |
| ------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------- |
| Rankings for desktop players   | Recomputed results, three rulesets, public replays, no install | Players, rival activity, level voting, links to table sites |
| Score trackers                 | Recomputed results, replays, one service with the player       | Ratings, goals, sessions, table progress, score import      |
| Players with their own ranking | Rulesets comparable with other players, local charts, replays  | Online versus play, chat, titles, reach among new players   |
