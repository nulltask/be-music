# @be-music/app-scoreboard

## 0.14.0

### Minor Changes

- 5e4aa37: Charts, courses, players, chartsets and events now have their own picture in link previews, where they used to show the site's. A player's shows their avatar, an event's the avatar of who runs it, and a chart's the `#STAGEFILE` and `#BANNER` when the Registry publishes the chart.
  
  Store the `User-Agent` header of each score and course submission, so a bug report can be traced to the browser and operating system that sent the play. It is kept for triage only: neither the API nor the pages show it.

### Patch Changes

- Updated dependencies: `@be-music/registry-schema@0.4.0`, `@be-music/service-link-preview@0.1.0`

## 0.13.0

### Minor Changes

- bce4135: Players can now report a course run or another player, as well as a play.
  
  Moderators can hide a play or course run from its own page without waiting for a report, hide a player's name, icon, bio and links, and suspend a player who keeps cheating. A suspended player's submissions are refused, and their plays leave the rankings and lists until the suspension is lifted. Every action can be undone.
  
  The moderation page shows the score, the times and who reported it, and has lists of what is hidden, the suspended players and the history of who did what and why. Moderators can also open the plays they have hidden.
  
  The moderation page moved from `/moderation` to `/admin`, as on the Registry. To anyone but a moderator, it and every path under it answer like a page that does not exist.
  
  Show profile links to about 100 social, video, music, art, game, writing and support services as their logos, above the links to other sites.
  
  Show phone users where to switch rulesets in Scoreboard Help. Explain when Play sends replays and which rulesets can score them. Show all chart statistics without horizontal scrolling on phones.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.12.0`, `@be-music/service-notifications@0.2.1`

## 0.12.0

### Minor Changes

- bdba9ff: The notifications page is now the page of the push settings. The list under the header bell loads older notifications as you scroll it, and opens on that page too. The Japanese notifications address other players politely.

### Patch Changes

- 1b70a27: Keep accepting a play, listing a player's events and merging accounts fast as the Scoreboard grows. They read every claimed chart file, event, sign-in identity, report or block; they now find their rows through indexes.
- Updated dependencies: `@be-music/registry-schema@0.3.0`, `@be-music/service-notifications@0.2.0`, `@be-music/service-web-theme@0.11.0`

## 0.11.0

### Minor Changes

- fcf364a: The header bell shows when a rival beats your score or someone adds you as a rival. Notifications stay available for 90 days. Choose which types to receive by Web Push.

  Confirm event deletion and reference score resets in the page. Dialogs open as half-height sheets on phones and keep the close and action buttons visible while scrolling. Supported browsers fade the edge when more content follows.

  A progress bar and button spinner show when sign-in, sign-out, event entry or saving is in progress. Moderation forms return 404 for anyone without moderator access.

### Patch Changes

- Updated dependencies: `@be-music/service-notifications@0.1.0`, `@be-music/service-web-theme@0.10.0`

## 0.10.0

### Minor Changes

- be67f3a: Link a chart to its ranking on BMS-IR in the related links, when a play reported the chart file's MD5.

### Patch Changes

- 55e503e: Keep About, Help and GitHub together and give the ranking reset notice its own row in the footer.
- Updated dependencies: `@be-music/service-web-theme@0.9.0`

## 0.9.2

### Patch Changes

- f64262e: Stop a button's tooltip from staying over the page after a tap on a touch screen.
- Updated dependencies: `@be-music/service-web-theme@0.8.2`

## 0.9.1

### Patch Changes

- 938f977: The footer, the About page and the API description say that unavoidable circumstances during the Public Beta may lead us to reset rankings or delete data, instead of saying that we may do so without notice.
- 38d2a23: Show the DX Mode results of plays from October 2026 again. They were stored under an id the service no longer reads, so those plays said they had no DX Mode score and took no place in its rankings.
- 59b782c: Errors and `5xx` responses are now grouped in Workers Issues. A creator page that cannot reach the Registry logs why, failed work after a response is logged as an error, and a failed query no longer writes its parameters to the logs.
- Updated dependencies: `@be-music/service-web-theme@0.8.1`, `@be-music/player-engine@0.22.1`, `@be-music/service-auth-client@0.5.0`

## 0.9.0

### Minor Changes

- 8c783ac: Accept replays of version `0.0.0` only. A submission in the earlier format is refused with `invalid-replay`. Results already stored stay as they are, but their replays can no longer be played.
  
  The Scoreboard also checks the BPM range of a replay, the number of mines REMOVE took away and what scroll REMOVE changed against the chart, since they decide which board the play ranks on. A play sent from this release on is identified by its chart, ruleset, gauge, end and inputs, so a later change of the replay format does not let it in twice.
- 50c9a44: A play is accepted only if its replay is in the current format, so plays recorded with earlier versions of Be-Music can no longer be submitted. Scores already on the Scoreboard stay. Results that were marked as judged by the earlier long-note rules no longer appear on the pages.
  
  The public chart API moves from `/api/v1` to `/api/public/v0`: version 0 may change without its path moving.
  
  The hourly job that filled in older plays from their replays is removed.

### Patch Changes

- 5f848a8: Group Dashboard, Account settings and Sign out below the personal and moderation links.
- d98b8c4: The Scoreboard's pages and public API no longer answer a signed-in player with an error while Accounts does not respond: they answer as they do signed out. Submissions, other changes and the player's own pages and data answer `503` (`accounts-unavailable` from the API) until Accounts can confirm the player again, instead of `500`, or `401` for an access token.
- ac6a1e5: A hidden play or course run no longer stays in the rankings when the database fails while it is being hidden, and a play sent while another is being hidden, shown or merged is no longer lost from the personal bests. Every change to a play now recomputes the player's bests from the stored plays in the same transaction, and a migration repairs the bests that were stored wrong.
- 4aa9585: A chart BMS Search cannot answer about no longer holds up the hourly check of the others: the charts due are asked in turn, by when each was last asked, where 20 charts that kept failing used to be asked every hour and no other ever was. Migration `0034` adds `chart.chartset_asked_at` for it.
- 6bc6752: A player whose handle Accounts gave to another account now gets a generated handle of an adjective, a noun and four digits (`happy_note_0427`) until their next visit, instead of `player_` and eight random characters.
- 1be6345: Hide the import of LR2 and beatoraja reference scores by default: the home page no longer links to it, `/references` answers 404, and chart pages leave the saved scores out. Set `SHOW_REFERENCE_SCORES=true` to show them.
- 5c3357f: Update hono to 5.0.6, which includes security fixes: a `HEAD` request now cancels the streaming body of the `GET` route that answers it, and the request validator no longer takes quadratic time on a crafted `Content-Type` header.
- 1389eb5: Open the page the plain way when a filter or another update in place is answered by a failing server, instead of emptying the page.
- ce4a3fb: Refuse a course's stage chart that a player has already prepared for play. The Scoreboard prepares the chart itself when it checks a course, so a player cannot choose those values.
- f80a91d: The API reference and `openapi.json` describe the library routes (`/library/subscriptions` and `/library/contains`), which they left out.
- c581b93: A player who has taken in many guests can sign in again. The Scoreboard asks Accounts which guests to merge only when there are more than it has merged, so signed-in requests no longer look up each guest. A token of a guest who was merged before ever opening the Scoreboard no longer makes a separate player.
- 288347e: Update lucide-static to 1.96.0, which redraws the help icon.
- 6591e8c: Signing in with an existing account after playing as a guest now also brings the guest's rivals, followers, blocks, event entries and handles to that account. Before, only its scores, course runs, reports and chart files moved, and the rest was deleted with the guest. The merge and the guest's deletion are one transaction, so one that fails changes nothing and the next request does it whole.
- 1689822: Count the notes of a NONSTOP course with `#CNOBJ`, `#HCNOBJ` or `#HLNOBJ` end sounds as its stages have them. An end sound could count as a note of its own, or replace the long note. Runs that a player without the matching fix recorded on such a chart are refused (`nonstop-chart-mismatch`); results already stored stay.
- fe8edde: Refuse a NONSTOP course run that plays the LNs of its charts, or of a course that asks for LN, as charge notes (`replay-chart-mismatch`). Each counts twice, so such a run could score more than the course allows. Runs that a player without the matching fix recorded this way are refused too; results already stored stay.
  
  The notes of a course with a negative BPM or STOP are checked too.
- 554493a: Refuse a NONSTOP course run whose replay does not carry the chart it was played on. The server rebuilds the stitched chart from the stage charts, but compared only its fingerprint, so a replay edited after the play could leave notes out, widen the judge rank or raise the TOTAL and still be ranked. The notes, judge ranks, TOTAL and format are now compared as a single play's are (`replay-chart-mismatch`), a gauge or combo carried in is refused (`course-carry-in-mismatch`), and a run that passes is stored as `L5`.
  
  The comparison of every play is stricter too: a mine turned into a potion, a missed note marked as the inner note of a FREE ZONE that is not there, and another judge rank or TOTAL on a chart with a negative BPM or STOP are refused. A stage chart that would take without end to stitch is refused instead of holding the request.
- 8f48559: Rankings, personal bests and rival lists count only results judged by the current revision of their ruleset. A play judged by an earlier revision keeps its page and its figures. Every result stored so far is of the current revision, so no ranking changes now.
- a732721: The ranking API no longer tells who played a chart that is not listed yet. `GET /api/v0/charts/{chartFingerprint}/scoreboard` named its players to anyone, signed in or not, and `/scoreboard/me`, the answer to a submission and the chart's page counted them, while the page itself promised to show each player their own record alone. Each of them now tells a player of their own plays only until the chart is listed; the ranking of rivals tells of theirs once the player has a record on the chart, as the list of opponents does.
- b186745: A difficulty table entry follows its chart when the chart's fingerprint changes. Once the Registry had confirmed which chart a file is, the Scoreboard never asked again, so the entry kept pointing to the old chart. It now asks again, at most once a week, while a player's play names another chart for the file. The file still moves only when the Registry names another chart.
- fc785d7: A public replay no longer shows the path of the chart on its player's disk. The Scoreboard refuses a replay that names the path, and leaves it out of the replays stored with one when it serves them.
- 6423dcc: The explanations of the rulesets now match how plays are scored. They no longer say that every play is scored under all three rulesets, the About page lists every kind of play the rankings leave out, and the help covers the clear lamps of assisted plays and the gauges each ruleset lacks. The page of a play or a course run now says why a ruleset has no score for it, and marks a score that covers only part of a play as unranked.
- f1c6621: Update @scalar/hono-api-reference to 0.12.34, which supports Hono 5 and no longer lets the API reference's theme switch the color scheme of the page around it.
- f8f5d19: A player without an uploaded avatar now gets a signal flag drawn from their account ID instead of a turntable.
- 006fad1: A chart is now listed when a hidden play is shown again and makes its player the second one on the chart. It stayed unlisted, with its ranking kept from everyone but its own players, until somebody played it once more. The same happened when the database failed right after a play was stored. The chart is now listed in the same transaction as the personal bests, whichever change gave a player theirs.
- 02a35de: A play of a chart that is not listed yet now stands alone in the latest plays and on its player's own page, where its place (`#2 / 2`) told the player that someone else had played the chart. A guest's own play in the latest plays counts its player too, where the first play of a chart read `#1 / 0`.
- b346d96: Update valibot to 1.6.0, which checks object schemas faster and fixes several string validations.
- b62bfc2: Reject a score whose replay of a chart with `#CONDITIONAL` blocks is judged on other notes than it lists, with `replay-chart-mismatch`. An edited replay could list every note of the chart and leave some out of the ones its blocks are run on.
- adc2e21: Accept plays that were refused as plays of another chart though they were genuine: mine REMOVE on a chart with mines in its `#CONDITIONAL` branches or together with LR2's ADD MINES, and a branch with an object that a long note played before it could have ended at.
- 75dab4c: Refuse a score whose replay names another chart format than the chart has. A play of a BMS chart with `#DEFEXRANK` could be sent as a play of a bmson chart, and was judged with wider windows. Scores of bmson charts sent from now on are kept under a new fingerprint, apart from earlier ones.
- f005447: - Clarify community plays, chart rankings, personal bests, judgment rules and help in Japanese and English.
  - Preview and copy ranking embeds, save score cards as images and get help when sharing fails.
  - Improve profile validation, guest account guidance, rival management and reporting. Keep drafts after failed submissions and prevent duplicate actions.
  - Keep showing that a report was sent after the page is reopened. The form used to come back, and a second report was dropped while the page said it was sent.
  - Distinguish moderator restrictions from player visibility settings and let players restore hidden plays from the page header.
  - Keep the public chart API and hosted API documentation disabled unless explicitly enabled.
  
  Hide recent course runs on the home and player pages by default while keeping direct links available.
- de6e013: Players can add, edit and remove a public bio on their Scoreboard profile. The bio is independent of their Registry profile.
- 6ad10ef: Players can publish up to eight HTTPS links alongside their Scoreboard bio and edit them on their own player page.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-source@0.11.0`, `@be-music/player-engine@0.22.0`, `@be-music/registry-schema@0.2.0`, `@be-music/service-auth-client@0.4.0`, `@be-music/service-avatar@0.3.0`, `@be-music/service-web-theme@0.8.0`, `@be-music/shared-utils@0.10.0`

## 0.8.0

### Minor Changes

- ac48e58: Score and course run pages say that the Scoreboard calculated the score from the key presses in the replay, which only a help tip said before. The line links to the help, which now also says what the Scoreboard does not check: whether a person played.
- 18f93c1: Add the `ScoreboardCharts` entrypoint, which the Registry calls over a service binding. It looks up chart fingerprints by the hashes of confirmed chart files, so the Registry's Courses over charts it does not host share the Scoreboard's rankings, and answers the Registry's track and draft pages with a listed chart's chartset and LR2 play counts.
- f569fc7: `POST /api/v0/charts/summaries` says of up to 200 charts at once how many players have a record, how many cleared it and how many have a FULL COMBO or better, and for a signed-in player their rank and their three best rivals, so the web player can show them on its select screen. A chart that is not listed yet is summarized only for a player with a record on it, and counts only that player.
- 071bc57: Name the ruleset that follows That-Which-Must-Not-Be-Named DX Mode. The API and links name it `dx` and no longer take its earlier id. A migration renames it in the stored scores, results, bests, gauges and lane options; no figure or rank changes. The migration can run again after the deploy, to take in plays stored under the earlier id in between. Replays uploaded under the earlier id stay stored, but no longer open in Play.
- ed6901f: Add events: a player creates a ranking over one to ten charts and a period under one ruleset on the new `/events` page, and shares its link. Whoever has the link joins with any account, a guest one included, and `/events/:id` ranks the players who joined by the sum of their best EX scores on each chart among the unassisted plays accepted in the period.
  
  - An event's maximum counts the judgments of its charts, so a charge note counts twice, and each chart of an event carries its `judgmentCount`.
  - The API gains `/events`, `/events/{id}`, `/events/{id}/entry` and `/me/events`.
  - The pages are hidden unless the deployment sets `SHOW_EVENTS` to `true`; the API and the stored data do not depend on it.
- 6e2c91e: Rate a play over its own judgments on charts with charge notes. A charge note is judged twice but counted once in the chart's note count, so the chart page and a player's average and DJ LEVEL spread read too high, up to 75% where the play's own page said 60%. Each entry of `GET /charts/{chartFingerprint}/scoreboard` carries the `noteCount` of its play.
- a739bcf: Rank together only plays whose long notes were judged alike. LR2, DX Mode and plugout rules used to change a chart's long notes, so an old result can count other judgments than a play today. Such a result stays stored with the outcome `legacy-long-notes`, out of the rankings and personal bests, and its page says why. A migration marks the results already stored. The chart page names the HLN mode.
- a9c0fcc: Add `/api/v0/library/subscriptions`: the signed-in account's Be-Music Registry subscriptions, charts included, read and changed through the Registry's `RegistryLibrary` service binding. A subscription is answered with its current revision, and conditional changes are forwarded to the Registry.
  
  Add `GET /api/v0/library/contains?type=&id=`, which says why a target is in the signed-in account's Registry library.
- 8de2511: Add `GET /api/v0/me/summary`, the signed-in account's totals for the Dashboard, which only the Accounts issuer's origin may read from the browser with credentials.
- 0e08140: `GET /api/v0/me/near` lists the charts on which the player is just short of a clear (a failed play that ended within 10 points of its gauge's clear border) or of the place above theirs (within 1% of the maximum EX score, counted over the chart's judgments). Each chart is listed once, the nearest goal first, with its `judgmentCount`.
- 1b77558: `GET /api/v0/charts/{chartFingerprint}/opponents` lists the players the caller can race on a chart: their rivals whose best has a public replay, and the player on the place above.
- b1b3816: `GET /api/v0/me/overtaken` lists the charts on which a rival passed the player in the last 30 days: where the rival leads now and first beat the player's present best after the player set it. Each chart is listed once, the latest first, with the best of the rivals who passed.
- 33a98f5: Show where Be-Music Registry publishes a chart or a course on its Scoreboard page, and name a chart whose plays never gave a title or artist after its Registry release. Each page waits at most 1.5 seconds for the Registry and renders without it when it is missing or fails. Links use the new `REGISTRY_ORIGIN` binding.
- 6b94565: The Scoreboard checks the chart a replay carries. It refuses a replay whose notes, judge rank or TOTAL are not the ones its play document describes (`422 replay-chart-mismatch`), judged FREE ZONEs included (their lane, start, end and inner notes), and a play of a chart with `#RANDOM` whose play document is none of the chart document's outcomes (`422 play-not-a-chart-outcome`). The counts a replay reports for its long-note and mine modifiers, which decide whether it ranks as assisted, must be the changes its notes show.
  
  A play that passes is stored at the new verification level L5, which the score page and the help explain; a new `#RANDOM` outcome reaches L4 and L5 instead of staying at L3. Plays with an option that builds another chart (EXTRA NOTE, BATTLE and the like), NONSTOP course runs, charts with a negative BPM or STOP and plays that took a `#CONDITIONAL` branch other than `#DEFAULT` cannot be compared and stay at L4.
- 77d3900: `GET /api/v0/me/rivals/{handle}/charts` lists the charts a player and one of their rivals are compared on: where the rival leads, where the scores are within 1% of the chart's maximum, what only the rival has cleared, and what the rival played lately. The maximum counts the chart's judgments, so a charge note counts twice, and each chart carries its `judgmentCount`. `POST /api/v0/charts/offers` says where the Be-Music Registry delivers charts, so the web player can list a chart its library does not hold. Both use a rate limit apart from the submissions'.
- fc8ad28: Add rivals: a player follows up to 100 other players one way, without approval or a notice, from the buttons on a player page and on the player's rows in chart and course rankings. On the new `/rivals` page they manage their rivals and put them in the order the `RIVAL_<n>` targets count in (a new rival goes last).
  
  - `/rivals` also lists the players who have you as a rival, shown to you alone, marks mutual rivals and offers buttons that add a follower back or block them.
  - A player can stop others from adding them or block one player, and both refusals answer alike.
  - `rivals=1` on a chart's or a course's ranking, and the Rivals switch on their pages, keep only the signed-in player's rivals.
  - The API gains `/me/rivals` (`PATCH` with `order` sets the order) and `/me/blocks`.
- 9cbbfdf: Add difficulty-table progress: a player's page links to each difficulty table the Scoreboard follows, and `/players/:handle/tables/:tableId` shows the clear lamps of their unassisted bests per level under each of the three rulesets side by side, with the charts of a level behind `?level=`. A link with a player's former handle leads to their new one.
  
  - The Scoreboard reads a fixed list of tables from their sites once a day, and follows every difficulty table the Registry publishes until the Registry no longer does.
  - A chart a table names is listed publicly once its chart file is confirmed.
  - The API gains `GET /tables` and `GET /players/{handle}/tables/{tableId}`.
  - The pages are hidden unless the deployment sets `SHOW_TABLE_PROGRESS` to `true`; the API and the stored data do not depend on it.
- 4331014: The Scoreboard scores and ranks every play under three rulesets: LR2, beatoraja and DX Mode. plugout is no longer one of them: the pages and the API leave out its results, and a ranking request for it is answered with 400. A play or course run made under plugout is still accepted and ranked under the three rulesets.
- 4a41818: A score page with a public replay has a Watch the replay button, which opens the replay in the web player instead of only offering its file to download.
- bb776ae: Show replay statistics and input device filters on charts, aggregate public results for Registry creators and expose the top ten through a versioned read API and embeddable ranking.
  
  Players can compare local SQLite records without submitting them, read in the browser with the inline WebAssembly build of sql.js 1.17.0. They can also report scores for moderator review; the moderation queue stays inaccessible until an operator sets the optional `MODERATOR_SUBS`.

### Patch Changes

- b1ce2b1: Show how to register with a passkey, Google or Discord from Settings alongside guest access.
- aefb640: Fill in the chart file and length of older plays six at a time instead of one after another. Each play is still written on its own, so a run that is cut short keeps what it did.
- 2729937: Fix help cards losing their place: the cards marked themselves with `data-tooltip`, Basecoat's tooltip attribute, which pinned them in the page flow and could draw an empty bubble on hover. The sign-in and sign-up dialogs now use Basecoat's dialog, and the help "?" button is a Basecoat ghost icon button at its former size, so a line holding it keeps its height.
- 2c52c0c: The pages' stylesheet takes only the Basecoat components the pages use instead of all of Basecoat: it shrinks from about 243 KB to 130 KB (26 KB to 17 KB gzipped).
- bb362bf: Update Better Auth to 1.7.32, a set of session, cookie and sign-in fixes.
- bee8a09: Fix a page opened while another tab was signing in showing up signed out, or a sign-in in one tab failing because another tab started one: each sign-in now keeps its transaction in its own cookie, and a silent sign-in pauses the next ones for a minute only after it fails, not while it runs.
- 5bb82b7: A chart file's SHA-256 and MD5 now name a chart for everyone only once they are confirmed: two players who are not guests report the same chart, or the Registry has read the file. Until then a player's report counts on that player's own table progress and chart pages alone. Difficulty-table listing, the BMS Search lookup and the answers to the Registry use confirmed files only, and the Registry's reading overrides the players'. Existing files are kept where two such players reported them.
- 6e2c91e: Read which plays count from one rule in every list, count and ranking.
  
  - Stop telling that a chart not listed yet was played. Its page showed how many plays and players each of its files had, and its chartset showed the number of players.
  - Leave hidden plays out of the player counts of a chartset.
  - Fill the lists of the latest plays and course runs when the newest ones were cut short under the ruleset shown. The lists came out short, or empty.
  - Compare a play in those lists with the player's earlier best, not with an earlier result that was cut short.
- 14ced1e: Store and rank a course run that went on past a stage given up with ESC, as LR2's courses do, as a failed run. It was refused as `aborted`.
- 1d369d0: Accept a course run in which a foot-pedal chart is a stage the run never reached or a NONSTOP stage. The submission's stage chart can carry `pedal`, which says that the chart's file or folder name marks channel 17 as a foot pedal, so the server rebuilds the stage with it instead of with FREE ZONEs.
- 9a24775: Fix visitors being sent in circles between two addresses after a player took an old handle back: a browser kept the redirects of a former handle for good, and now checks them every time.
- f7134dc: Show only the avatar in the header: the handle moves to a tooltip on it, and an account without an avatar gets a user icon.
- ccf3ae6: Update hono to 5.0.0. hono-openapi 1.5.0 imports `checkOptionalParameter`, which Hono 5 removed, so a patch replaces it with a local copy until an upstream release supports Hono 5 (rhinobase/hono-openapi#335).
- 083a35f: Fix a player showing as signed out for up to ten minutes after keeping a guest account: a token made while the account was a guest now counts as the account it has become. Public pages no longer answer with a JSON error when a silent sign-in failed.
- 3fbcf44: Links in the body of the Scoreboard's pages were the colour of the text around them and hard to spot; they are now blue, a lighter blue on the dark scheme. Buttons, badges, cards, menu items and navigation keep their look.
- 758122c: Show the footer's build time in the viewer's time zone instead of UTC.
- 14fb052: Fit the header on phones and narrow tablets, so its buttons do not make the page scroll sideways. Below 768 px the ruleset choice joins Help, Sign up and the language in the header's menu, the site name wraps onto two lines on screens under 420 px, and the Beta badge and the words on the Play and ruleset buttons show from 1024 px.
- 1cf55b8: Two plays of one chart sent at the same time, or two runs of one course, could leave the lower one as the best and count one play fewer. Each submission now merges into the stored best where it is written, so the order they land in does not matter, and the returned rank and update follow what was stored.
  
  A guest's plays could stay out of the bests of the account they were linked to when a request failed partway through the merge. The next request now finishes it.
  
  The return path of the ruleset and language switches goes to the front page when a browser would read it as another site's address.
- 43e350a: An account could not sign in to the Scoreboard when it had taken a handle that a merged or deleted account still held here. The Scoreboard now follows Accounts: the new owner gets the handle, and the earlier player's profile shows a generated one.
- 02eca52: Record possible replay reuse when different accounts submit the same sequence of inputs and intervals for a chart or course. These internal records leave rankings, personal bests, and API responses unchanged.
- 798e3e1: Answer the same play or course run sent twice at once with the stored result. The request that finished last returned 500 and left an unused replay in storage.
  
  - Answer a course run sent again with `notSimulated` as the first time. The answer left out which rulesets cannot judge the run, so Be-Music Play dropped its note about them.
  - Rank a player among the others only when they send an older, lower play again. It came back one place below their own better play.
  - Ask again before a cached course replay is used, as for a play's replay. It was kept for a year, so a run its player hid later could still be read.
- e205fa4: Fix signing in or out on another Be-Music host not reaching this one: it now shares the sign-in state on the site's domain, so it signs in on its next page after a sign-in elsewhere, signs out with any other host, and signing out here signs every host out, Accounts included.
- f8cb685: Help shows a sample play alongside the explanations of clear lamps, misses, rank and EX-Score, and lists the lamps in the right order. It explains how the Scoreboard verifies replays, step by step from L0 to L5: every stored play has passed L0 to L3, so the level shown on a play is L3, L4 or L5.
- 3816663: Update @hono/standard-validator to 0.4.3, which no longer echoes the cookie header in nested parts of the default error for an invalid header.
- 1747b5d: Switch services from the Scoreboard header.
- 5d4d20c: Point header tooltips and help and play detail cards at their triggers, including when a card opens above its button.
- 6621a98: A player without an uploaded avatar now gets a turntable drawn from their account ID instead of a 5 by 5 grid.
- 5b5e441: Label plays on a KaleidBeat `.bmd` chart: a `.bmd` tag in the lists and a chart format row in the play's details. They stay ranked like any other play. The length of a play with KaleidBeat `#CONDITIONAL` branches comes from the notes of the branches taken and from where its long notes ended in them.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/player-engine@0.21.0`, `@be-music/registry-schema@0.1.0`, `@be-music/service-auth-client@0.3.0`, `@be-music/service-avatar@0.2.0`, `@be-music/service-web-theme@0.7.0`, `@be-music/shared-utils@0.9.0`

## 0.7.0

### Minor Changes

- 64bae41: The header's Play link and the footer use the origins the Worker configures (`AUTH_ISSUER` and the new `PLAY_ORIGIN` binding) instead of deriving them from the host. `cloudflare.config.ts` reads the domain or the workers.dev subdomain and the placement region from `SITE_DOMAIN`, `WORKERS_DEV_SUBDOMAIN` and `WORKER_PLACEMENT_REGION`, so another operator can deploy it without a domain of their own.

### Patch Changes

- a22150a: The Leaderboard is now the Scoreboard: the package is `@be-music/app-scoreboard`, the site moves to `scoreboard.be-music.app` (preview `scoreboard.preview.be-music.app`), the Worker, D1 database, R2 bucket and OIDC client are named `scoreboard`, and the ranking endpoints move from `/api/v0/charts/:chartFingerprint/leaderboard` and `/api/v0/courses/:courseFingerprint/leaderboard` to `.../scoreboard`.
- 17a5d5b: Update better-auth to 1.7.29, which fixes verification hooks, OTP resends and the OAuth provider's resource endpoints.
- 1b52663: Update hono to 4.13.23, which fixes three security issues in its routers, `except()` and request path parsing (GHSA-656w-x92q-369m, GHSA-586x-c76g-h528, GHSA-mhwf-w6q6-q58w).
- Updated dependencies: `@be-music/service-web-theme@0.6.0`, `@be-music/player-engine@0.20.0`, `@be-music/service-auth-client@0.2.1`

## 0.6.1

### Patch Changes

- Updated dependencies: `@be-music/service-avatar@0.1.0`, `@be-music/player-engine@0.19.1`, `@be-music/shared-utils@0.8.1`, `@be-music/chart-model@0.13.0`

## 0.6.0

### Minor Changes

- ff63f41: Scores and course stages of LRX charts are accepted and their format is stored and shown as LRX.
- 4f52262: Every chart and course play is also re-simulated and ranked under the `plugout` ruleset, which the pages and API name as plugout.

### Patch Changes

- f76ec33: A submitted replay must name exactly the nanasigroove options the player added (`play.playerChartPlayOptions`), so a player's NOTES COPY, which is stored unranked, cannot pass for the chart's own.
- Updated dependencies: `@be-music/player-engine@0.19.0`, `@be-music/chart-model@0.12.0`, `@be-music/shared-utils@0.8.0`

## 0.5.6

### Patch Changes

- 5f343fc: Show DEATH corrected, and explain the HAZARD clear lamps.
  
  - Document the FULL COMBO lamp awarded by the beatoraja HAZARD gauge for new score submissions.
  - Show DEATH corrected in play results and explain the clear lamps for LR2 DEATH and beatoraja HAZARD.
- Updated dependencies: `@be-music/chart-model@0.11.0`, `@be-music/player-engine@0.18.0`

## 0.5.5

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.10.0`, `@be-music/player-engine@0.17.0`

## 0.5.4

### Patch Changes

- e7926a5: Store each play's input sources, and name every way to keep a guest account.
  
  - Submissions now need the replay's input-source table (#605): a replay recorded before input sources, an input naming a source the table does not hold, a label that is not a normalised name, or a turntable source without a direction is refused with `invalid-replay`. The table is stored with the play as submitted and is part of the play's identity.
  - The settings page tells a guest that a passkey, Google or Discord keeps the account, not a passkey alone.
- Updated dependencies: `@be-music/service-web-theme@0.5.0`, `@be-music/player-engine@0.16.0`

## 0.5.3

### Patch Changes

- 1b42f04: Sign in with Accounts on the Dashboard host, and call guests guests.
  
  - The Scoreboard signs in with the Accounts issuer on the Dashboard host (`https://be-music.app/api/auth`) and reads profiles through the Dashboard Worker, where Accounts now runs.
  - Pages and help call guest accounts guests, and say that a passkey, Google or Discord keeps one.
- Updated dependencies: `@be-music/player-engine@0.15.1`, `@be-music/service-web-theme@0.4.1`

## 0.5.2

### Patch Changes

- Updated dependencies: `@be-music/player-engine@0.15.0`, `@be-music/service-web-theme@0.4.0`

## 0.5.1

### Patch Changes

- 5f49b3f: The Scoreboard spells the product name Be-Music everywhere: page descriptions, the about and help copy (EN and JA), `og:site_name`, the PWA manifest name, the score card image and the API reference title ("Be-Music Scoreboard API"). The passkey prompt also shows "Be-Music".
- Updated dependencies: `@be-music/player-engine@0.14.0`

## 0.5.0

### Minor Changes

- 6fb3a7e: A play or course run that one ruleset cannot judge (a gauge it does not define, or CUSTOM JUDGE outside beatoraja) is no longer refused or judged with the option dropped: that ruleset stores no figures, and the submission answers it in `notSimulated` with the reason. A play that used gauge auto-shift is judged under every ruleset along that ruleset's own gauge ladder. A run that ended where its gauge emptied is judged under another ruleset only up to that point; when that ruleset's gauge would have survived, its figures are stored as `outcome: 'truncated'`, move no personal best and stay out of the rankings and lists (ADR 0019, migration `0019`).

### Patch Changes

- 919da90: The About page described anonymous auto-submit, Google and Discord as coming soon, ESC plays as unrecorded, report-based moderation, and every play ranking. It now says:
  
  - Submitting a play requires sign-in. A guest without a passkey stays anonymous in that browser, and rankings include anonymous plays only when anonymous players are turned on. Accounts can be created with a passkey, Google, or Discord.
  - Only plays that rank appear on all three rule rankings. A separate tempo, a single course stage, a bmson TOTAL 0 play with no recovery, and an unpublished course are stored but not ranked.
  - Auto play is not recorded. A failed play and an ESC quit are recorded, and an ESC quit ranks as a failed play. The scoreboard does not check for mechanical input.
- f2de2f7: Assisted plays are now classified by their options' sources rather than by AUTO SCRATCH and the judge-window override alone, and each ruleset's lamp follows that ruleset's assist rule. A `no-save` play (BATTLE under That-Which-Must-Not-Be-Named rules) is stored unranked as `no-save`, and a course run with an assisted stage is stored unranked as `assist`. LIGHT ASSIST EASY is stored as lamp rank 10 and shown between ASSIST EASY and EASY in bests, previous bests and lamp spreads. Results stored before this change are not recomputed.
- 924461a: Submissions check a replay's chart-authored gameplay options:
  
  - A replay's `chart.chartPlayOptions` must match the gameplay options in the chart's play document, narrowed to the play (a course stage without NOTES COPY, none in a NONSTOP run); a mismatch is rejected with `chart-play-options-mismatch`, so a replay can no longer strip or add the chart's program.
  - A grade course run no longer fails its lane-lock check when a stage's chart forced its own arrangement, since the chart's option wins over the course lock.
- 694e532: Google and Discord on the Scoreboard were disabled and labelled coming soon, so those buttons now start Accounts sign-in, and signing up with either provider returns to Settings.
- 60bd043: The Scoreboard header shows a Beta badge beside Be-Music Scoreboard, and the footer and About page say Public Beta and that data may be deleted without notice, in English and Japanese.
- b852363: Chart documents stored in R2 are gzip-compressed, the same way replays already are, and score cards gunzip them before reading the excerpt, still accepting plain JSON written earlier.
- Updated dependencies: `@be-music/chart-model@0.9.0`, `@be-music/player-engine@0.13.0`, `@be-music/service-auth-client@0.2.0`, `@be-music/service-web-theme@0.3.1`

## 0.4.0

### Minor Changes

- 719e7a1: Update pages in place instead of loading a new page: the filter switches, the chart page's file choice and the ruleset menu now fetch the page with htmx 4 and morph only the page body and the header, so the scroll position and focus stay, the switch slides over and the body dims only while a slow answer loads. Filter URLs still go into the history, and Back restores them in place. Signing out, hiding or showing a play and saving the profile or icon update the page the same way instead of reloading it. Without the client script the links work as before.

### Patch Changes

- Updated dependencies: `@be-music/chart-model@0.8.0`, `@be-music/player-engine@0.12.0`, `@be-music/shared-utils@0.7.0`

## 0.3.0

### Minor Changes

- b5d1a46: Give course runs a share card: the run's own player's browser draws it (course name and kind, stages reached and trophy, DJ Rank, EX-Score, lamp, gauge, counts and the stage list with each stage's rate) and uploads it through `PUT /api/v0/course-scores/{id}/card`; the course run page links it as its `og:image` and Twitter card and offers the same share buttons as a play's page.
- b0d7d5b: Plays at another tempo, course stages sent on their own, course runs with a stage at another tempo and runs of unreleased courses are now stored instead of refused with 422: they are simulated and answered with `unranked` (rank and players 0), but move no personal best and stay out of the rankings, the figures and every list, and their page says why (#788). Migration `0017` adds the nullable `unranked` column to `score` and `course_score`.

### Patch Changes

- 7e0797c: Rename the That-Which-Must-Not-Be-Named ruleset, and use its new id in API values, rankings and score-card excerpt data.
- 3f39d5d: Rebuild and verify intended-placement NONSTOP submissions containing bmson stages with the shared stitching pipeline, including mixed BMS/bmson courses and their stage-specific judge ranks.
- 15c8321: A play's BP now counts the notes it never judged because it failed or was given up mid-way, under every ruleset, so a play that dies early no longer lowers a player's fewest BP. A single play given up with ESC is accepted and ranked as a failed play instead of being refused as `aborted`. BP stored before this change is left as it was.
- c8c795f: Use the shared service footer on the Scoreboard, and keep About, Help, the API, GitHub and the beta notice in this site's own row.
- b986ef2: Correct stored LR2 full-combo lamps and recompute best-lamp references from visible scores, preserving other rulesets, gauge measurements, EX scores and BP.
- Updated dependencies: `@be-music/player-engine@0.11.0`, `@be-music/chart-model@0.7.0`, `@be-music/service-web-theme@0.3.0`, `@be-music/shared-utils@0.6.0`, `@be-music/service-auth-client@0.1.2`

## 0.2.0

### Minor Changes

- bae00ea: Use replay terminology for submission payloads, download endpoints, recording helpers, and stored references. Apply migration 0015 to rename the chart/course recording reference columns to `replay_key`; the previous payload fields and endpoint names are removed.
  
  Use judgment terminology consistently in ranking explanations and help text.
  
  Rename the package from `@be-music/leaderboard-api` to `@be-music/app-leaderboard` to identify its role consistently. Update imports and package filters to the new name.

### Patch Changes

- 567d9fc: Automatically reuse an existing Accounts login when opening Scoreboard pages, without requiring a separate sign-in click.
- 04ac1ff: Display the fixed build timestamp and source revision in the service footer.
- Updated dependencies: `@be-music/service-auth-client@0.1.1`, `@be-music/chart-model@0.6.0`, `@be-music/player-engine@0.10.0`, `@be-music/service-web-theme@0.2.0`

## 0.1.0

### Minor Changes

- dfc7a17: Provide the Scoreboard service with score verification, rankings and Japanese/English pages on its own production and preview hosts.
  
  - Verify chart and play fingerprints and re-simulate submitted play logs under the LR2, beatoraja and That-Which-Must-Not-Be-Named rulesets. Store replays, chart aliases, chartset associations and per-ruleset personal bests.
  - Rank complete course runs with stage validation, gauge carry-over and course fingerprints; keep course runs separate from single-chart scores.
  - Offer chart, player, score and course pages, score visibility controls, rivals, share cards and a generated OpenAPI reference.
  - Authenticate through Accounts OIDC with issuer-scoped identity mappings. Keep profiles as read projections retrieved from Accounts through a Service Binding or HTTPS, and direct profile/avatar editing to Accounts.
  - Keep the service's score data in its own D1 and R2 resources, independently for production and preview.
  
  Pages are served at the host root, the API at `/api/v0` and its reference at `/api-reference`. Profile projections refresh on the owner's authenticated requests. Existing player IDs and scores survive the Accounts migration; legacy authentication records are cleared after migration.

### Patch Changes

- Updated dependencies: `@be-music/service-auth-client@0.1.0`, `@be-music/chart-model@0.5.0`, `@be-music/player-engine@0.9.0`
