# @be-music/app-registry

## 0.10.0

### Minor Changes

- d866d2d: Tracks, Packages, Courses, difficulty tables, Artists and Teams now have their own picture in link previews, where every page used to show the same one. It gives the title, the publisher with their avatar and a few figures, and for a track the `#STAGEFILE` and `#BANNER` of its charts, for works already published too.
  
  A search of several words now finds the tracks, Packages, Courses and difficulty tables that hold every word, in any order, in the public lists, the API and the search in Studio: `roop colorbar` finds the title `colorbar` by the artist `roop`. The words used to have to follow each other as typed, with the title before the artist.
  
  The track search also reads the charts' `#SUBTITLE`, and the handle and display name of the publisher, so `roop another` finds the ANOTHER chart of a track roop publishes. Subtitles with full-width letters on tracks published before are found in every width once the track is published again.
  
  `GET /v0/discover/new` returns the genre of each release that has one in `genres`, by release ID, so that Be-Music Play can group releases by genre.
  
  `GET /v0/discover/new` now gives the year each release's chart files last changed (`filesModifiedYears`), so players can group new releases by the year they were made.

### Patch Changes

- Updated dependencies: `@be-music/registry-schema@0.4.0`, `@be-music/service-link-preview@0.1.0`

## 0.9.0

### Minor Changes

- 629091a: Authors can now put the tracks selected in their track list into a package together, either a new one or one they already have. The page shows the tracks and says which ones a package cannot hold and why. The tracks go into the package's draft, where they can be reordered before it is published.
  
  The bar for selected tracks is easier to read: visibility, package and transfer are three equal buttons, the visibilities open in a menu, and a button clears the selection.
  
  **Manage tracks** no longer stops at 50 selected tracks: changing the visibility and offering a transfer now take every track on the page, up to 200, as does adding to a package. Up to 200 transfer offers can be answered together as well.
  
  Show an author's links to about 100 social, video, music, art, game, writing and support services as their logos, above the links to other sites.
  
  Packages, Courses and difficulty tables that were taken down no longer stay in Studio's lists, totals and overview, as was already so for tracks. A link under each list shows them.
  
  Keep the profile in view on the Artist and Team pages: on wide screens the left column now stays below the header while the list of works scrolls, and scrolls on its own when it is taller than the window.
  
  Show MD5, SHA-256, and the chart fingerprint together in track file details and scan report technical information.
  
  Remove the gap left by unpublished lists on the Registry home page and explain when submissions are paused. Explain why editing a creator profile requires signing in. Hide inactive sorting controls when there are fewer than two tracks.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.12.0`, `@be-music/service-notifications@0.2.1`

## 0.8.0

### Minor Changes

- 4584121: Tracks can now be listed by when they were made, newest or oldest first, so works made years ago line up in the order they were made even when they are all uploaded on one day. The track list and the pages of Artists and Teams offer these orders, and a track's page shows the date beside its publication date.
  
  The date is when the chart files were last changed, as the upload recorded it. It is filled in for tracks already published, and a track without one is listed by its publication date. The API returns it as `filesModifiedAt` and takes `sort=modified` or `sort=modified-asc` on `GET /v0/tracks`.

## 0.7.0

### Minor Changes

- 0032754: You can now publish charts that miss sounds. When the check finds missing audio files, the registration offers to ignore them: the charts are then distributed too, and the missing sounds stay silent. Adding or replacing files checks the sounds again.
- d286d12: Accept MacBeat `.mbm` charts in uploads, difficulty tables and courses. They are read as BMS, and left out of the Bemuse export because Bemuse does not index the extension.
- bdba9ff: The notifications page is now the page of the push settings. The list under the header bell loads older notifications as you scroll it, and opens on that page too.
  
  A notification about several revisions of one track counts them as one track. Notifications about registrations, moderation and invitations are worded more clearly.
- baa2ab3: You can now transfer tracks and packages to another Artist or Team. Choose tracks in your track list, or open a track or a package, and name the recipient; the transfer completes once they accept. Until then, its sender can cancel it.
  
  Studio lists the transfers waiting for your answer, where you can select several and accept or decline them together. The track list and the package list link them under the heading, and the count includes the transfers you offered that wait for the recipient.
  
  Old links keep working: a track's page under its former creator redirects to its page under the new one. Public tracks stay in the packages that list them.
- 00b56b7: An upload leaves out the sounds, images and videos that no chart uses, and names them, so a track no longer stores and distributes files nobody plays. Texts such as a README, and sounds whose names start with `preview`, are always uploaded with their track.
  
  An upload also leaves out the metadata Windows writes, such as `Thumbs.db` and `desktop.ini`, as it does that of macOS.
- a62d244: Invite someone who has no Be-Music account yet to a team. Leave “Who to invite” blank to get an invitation link for anyone: the page it opens leads to making an account and back, and the first person to accept the link joins. `POST /v0/teams/:id/invitations` takes the same invitation without `artistId`.
  
  Revoke a pending invitation from the team's page or with `DELETE /v0/teams/:id/invitations/:invitationId`. When a member leaves, is removed or is demoted, the open links they could no longer make stop working.
- 49dc986: Moderators can read any Artist's or Team's Studio, drafts and private works included, from the moderators' page, a report or the public page of the Artist or Team. The pages are read-only, and everyone else gets a 404.

### Patch Changes

- 8f0dbc8: A chart file of 8 to 32 MiB can be registered. The scan refused it as too large to read, because parsing it could take more memory than a Worker has; the conversion Container analyzes it now. Bemuse Server does not get such a chart, and the draft page says so.
- 985399f: A chart is no longer reported as missing sounds, and left out of the distribution, over sound definitions it never plays. Authors often leave such definitions behind when they remove notes. Only the sounds that an object of the chart plays, in any `#RANDOM` or `#SWITCH` branch, have to be among the files.
  
  A chart no longer plays without the sounds and images it names only inside a `#RANDOM` or `#SWITCH` branch. The release and the Bemuse export lacked these files, and a missing one was not reported. The Bemuse export also no longer leaves out a chart over a missing sound that it never plays.
- a0b9908: Open the front page without counting every public track, Package, Course, difficulty table and Artist. The counts are now stored and refreshed after the page is shown, so a new publication may take a few minutes to appear in them.
- 72df26c: Keep chart lookups, the track list, Studio's lists and the scheduled jobs fast as the Registry grows. They read every published release, track or draft; they now find their rows through new indexes, and the database's query statistics are refreshed every hour.
- 663c84a: While any track is selected in Manage tracks, a click anywhere on a row now toggles its selection. Before, a click beside the checkbox opened the track's page and lost the selection.
- Updated dependencies: `@be-music/registry-schema@0.3.0`, `@be-music/service-notifications@0.2.0`, `@be-music/service-web-theme@0.11.0`

## 0.6.0

### Minor Changes

- 9c33537: Rights reports no longer pause distribution automatically. Moderators can hold a release for any report with `hold` on `POST /v0/admin/reports/:id/decision`, take it down or dismiss the report. Dismissal lifts the hold. Existing holds remain until a moderator decides. Admin forms and API routes return 404 for anyone without moderator access.

  Download all eligible tracks in a package as one resumable ZIP from the package page or list. Choose original or compact files. Each track has its own folder.

  The header bell shows registration results, Team invitations and moderation decisions for 90 days. Invitees can accept invitations directly, and moderators receive new reports. Choose which notifications to receive by Web Push.

  Track updates inherit the current revision’s visibility and public package permissions. Studio centers the creation buttons in empty lists and stays highlighted on the upload terms page.

  A progress bar shows page loads, searches and form submissions. On phones, dialogs open as half-height sheets. The close and action buttons stay visible as the body scrolls, with a fade where more content follows in supported browsers.

### Patch Changes

- Updated dependencies: `@be-music/service-notifications@0.1.0`, `@be-music/service-web-theme@0.10.0`

## 0.5.0

### Minor Changes

- 8b2cffd: Moderators can give a user their own daily registration limit, or none, on the Moderation page or with `/v0/admin/draft-quotas`, so that someone who registers the tracks of several artists in bulk is not stopped partway with "You’ve reached the daily registration limit". Everyone else keeps the standard limit of 100.

## 0.4.0

### Minor Changes

- d028234: Make **Manage tracks** work for many tracks by different artists: select several tracks and change their visibility together, see each track's artist and genre, and search by title, artist or genre. Tracks that were taken down are hidden until you ask for them.

### Patch Changes

- 55e503e: Link to the author guide and upload terms from the footer on every Registry page.
- 9456079: Stop registering the files macOS writes beside real ones as tracks of their own. A folder or ZIP from a Mac can hold `._name.bms`, `._name.wav` or a `__MACOSX` folder, and each `._name.bms` passed for a chart. The upload now leaves these files out, in folders, ZIPs and ZIPs inside them, and the check no longer reads one sent through the API as a chart.
- Updated dependencies: `@be-music/service-web-theme@0.9.0`

## 0.3.0

### Minor Changes

- 986fa15: Register each ZIP of a folder, or of several ZIPs picked together, as its own track. A folder of ZIPs was sent as a single track and failed the file check with no charts found. ZIPs that are over 512 MiB, damaged or without a chart are named in the review and no longer stop the other tracks, and a file over the limit is named before anything is sent.
- bfa22b4: Answer more of an author's questions in the guide: what taking a track down does to its files, how to find add-on charts waiting for approval, what distribution through Bemuse means, that an upload agrees to the terms, and how to submit an add-on chart, make a package or make a team. The header now links the guide, and its pictures of the screens are smaller and framed so they are not mistaken for working controls.

### Patch Changes

- Updated dependencies: `@be-music/service-web-theme@0.8.2`

## 0.2.1

### Patch Changes

- 938f977: The footer and the publishing guide say that unavoidable circumstances during the Public Beta may lead us to delete registered data, instead of saying that we may do so without notice. The guide still asks publishers to keep their original files.
- 69cbaab: Errors and `5xx` responses are now grouped in Workers Issues. Failures that were hidden are logged: a job that fails for good, an unreadable intake setting, and a page header that could not be read. Expected failures, such as Accounts not answering or a job attempt that runs again, are logged as one line of text.
  
  A job whose draft could not be read because of a fault now answers `500` instead of `404`.
- Updated dependencies: `@be-music/service-web-theme@0.8.1`, `@be-music/player-engine@0.22.1`, `@be-music/service-auth-client@0.5.0`

## 0.2.0

### Minor Changes

- a16cc5a: A guide for authors at `/guide` explains how to publish a BMS and what its author decides: who can access it, downloads, inclusion in other packages, add-on charts and distribution through Bemuse, with what each starts as. It also covers updating and taking down a track, answers common questions about rights, and shows the screens an author goes through. The front page, the terms and an empty list of tracks in Studio link to it, and it stays readable while new registrations are paused.
- 66788f3: Compute the new fingerprint of a bmson chart, which tells it from a BMS chart judged with other windows, when a release is scanned or a chart file is identified. Stored Releases and Courses keep the old one, and looking up a bmson chart by the new one does not find them, until a moderator computes them again with the new `POST /v0/admin/fingerprints/recompute`. It reads the stored chart files, defaults to a dry run and leaves the published manifests as they are. A bmson chart file identified only for a Course or a table has to be chosen again, since the Registry does not keep it.
- bdb2415: A registration page says at its top which files keep charts from being distributed, and adds or replaces them from there. A track none of whose charts has all of its sounds used to be registered, fail to prepare with a "Try again" that could not succeed, and leave no way to add the files. The file check now refuses it before the registration. When only some charts miss sounds, the registration and the published track name the charts left out, and details typed before adding the files are kept. A registration that waits for its author says so instead of showing the preparation as in progress.
- 9929491: Search engines can now list the Registry's public pages, which all asked to be left out until now: the front page, the public lists, and the pages of public tracks, packages, courses, difficulty tables and creators. Sharing a link to one shows its title, a description and a picture. An unlisted work is previewed too but stays out of search engines, as do searches, Studio and a creator who has published nothing.
- a145750: A publisher can change whether a published track may be downloaded and delivered through Bemuse, without publishing a new revision. Ending a use stops new downloads or delivery at once. Adding one prepares the ZIP or the Bemuse export first, and the track stays available as it was until that is done. The page says why web playback and conversion cannot change this way, and every change is recorded with the version of the terms it was made under. `GET /v0/releases/:id/manifest` now returns the manifest the release is served with today, where it used to return the one it was published with.
- 568c3c4: The report form shows which track the report is about. A rights report no longer requires the contact, the rights holder's name, the work and the basis of the right, in the form or in `POST /v0/reports`; the form keeps the last three in a folded section. Each field says what is wrong with it, and what was typed stays. A rights report says before sending that it stops the track's distribution. After sending, the page links back to the track, or to the track list when the report stopped the track.
  
  A report page for a track that does not exist, or that the reader may not see, now says so instead of showing a form.
- 41b10d5: An update of a track now starts with the files of its published revision, so a creator who fixed one chart picks that chart alone. Before, an update started empty, and a track updated with the fixed chart alone lost its other charts and sounds.
  
  A picked file replaces the one of the same name, also when it is picked without its folder or from a folder of another name. When a whole folder or ZIP leaves out files the draft has, the page names them and asks whether to keep them or to replace everything.
  
  The draft page shows what the update changes: the number of charts before and after, and the replaced, added and removed files. Charts that would leave the track are named there and at the top of the registration.
- 50c9a44: The versions of manifests, scan reports, ZIP indexes and conversions are now 0, and data of another version is not read. **Drafts scanned or prepared earlier have to be scanned and prepared again, and the ZIP downloads of releases published earlier stop until their indexes are written again.** Playing those releases is not affected.
  
  The jobs that filled in note counts and ZIPs of older releases, and the redirects from `/compilations`, are removed.

### Patch Changes

- 5f848a8: Separate the public profile from profile editing and add a Dashboard link to the account menu.
- 9fa6089: Answer an API request with an access token `503` `accounts-unavailable`, not `401`, while Accounts cannot be asked whether the token is valid, so a client does not take its user for signed out. Reading an Account's profile gives up after five seconds, and an answer from Accounts that is not a profile is a `503` too, where it was a `500`.
- fede172: Say before the upload that RAR, 7z and LZH files have to be extracted, and no longer refuse a whole folder because it holds one. Archives beside a chart, such as an older version of the track, are left out and named, and the rest is uploaded.
- ae4136c: A catalog is built again when it is next read after an update of the Registry changed what catalogs list or say. Until now it kept what the earlier version had stored until a Release in it changed, so a correction, such as leaving out the Releases of a suspended Publisher, did not reach every catalog.
- 8fe4c1a: List a track's charts by key mode and level. They followed their file names, so ANOTHER often came before NORMAL and 7-key and 14-key charts were mixed. A registration's page and the public track page now go from the fewest keys and the lowest level.
- 319f346: Convert in new Containers under Cloudflare's Durable Object scheduling policy, since Cloudflare has deprecated the policy of the previous ones. A deployment now leaves a running Container alone unless it changes a conversion tool. A Container that does not start is waited for and tried again, like one the platform could not provide.
- f190986: The files section takes files as soon as it comes back on a draft page. When a scan asked for fixes while the page was open, the page showed the section again without its script: choosing or dropping files did nothing until the author reloaded. Every way new controls reach a page (loading it, moving to it, updating it in place) now sets them up by the same function, and a Team's avatar is shrunk on all of them too.
- 16998da: Mark every folded section with the same triangle, including the take-down button and the technical details, so it reads as something that opens.
- 961fc7a: Keep a track's name in the breadcrumb trail in step with its page. The trail still read “Untitled” after the scan had found the title, until the page was reloaded. A registration whose charts are not read yet is now called “New track”, and one without a title “Title not set”, so several uploads in a row no longer look like tracks named “Untitled”.
- fda9f53: A registration no longer loses its files while it waits on somebody else. The hourly cleanup deleted the files of every draft untouched for 7 days and sent it back to the start, so an add-on that its main BMS's publisher approved after a week had nothing left to publish. The cleanup now keeps a draft that waits for an approval, a free preparation slot, an automatic publication, an owner or admin of its team, or a paused intake, and gives its author 7 days from when that wait ends.
- 0954c0d: A release held by a rights report could be published again before a moderator decided, as the next revision of its distribution or as a new registration with the same files. While the report is open, its distribution now takes no new revision, no publisher publishes a registration with one of its chart files, and no other release with them gets a wider visibility; the page says why, and the API answers `409 release-held`. A registration already sent to be published waits, is published by itself once the report is dismissed, and has to be sent again after a takedown.
- 5c3357f: Update hono to 5.0.6, which includes security fixes: a `HEAD` request now cancels the streaming body of the `GET` route that answers it, and the request validator no longer takes quadratic time on a crafted `Content-Type` header.
- 9e2dfba: Keep the page and what was typed when an update in place fails. An error of the server or of a proxy emptied the page, both on the poll of a running job and on a sent form. A form that was not sent now says so, also a registration sent during an upload, and a form is sent once however often its button is pressed. A poll no longer closes the dialog whose form is on its way, Back gives up a page that is still loading, a draft opens on its own after an upload whose registration was saved meanwhile, and a copy button pressed twice reads as before again.
- 42cec33: Keep the registration details you typed when you reload the page or open another one. They were lost without a warning, and a closed dialog gave no sign that it still held them. The tab now keeps what you changed and the step you were at, and the draft page offers to continue or discard it.
- 46b25e3: List a suspended Publisher's Releases nowhere. The track search and track of the API, the chart lookup by hash and the charts a difficulty table links left the Publisher's status out of their condition, while the pages asked for it. Every list now takes the whole condition from one place.
- 288347e: Update lucide-static to 1.96.0, which redraws the restore, paste and send icons.
- b0a111f: The moderators' page asks before it takes a track down, dismisses a report, or pauses or resumes uploads, and says what the action does, so a single stray click no longer changes what is public. Each report names its kind in words and links the track page and the creator, with the IDs folded under "Technical details". The reason given for a pause now appears in the explanation an author reads when an upload or a preparation is refused. A moderator reaches the page from the account menu.
- fcdef67: When two moderators decide the same report at once, the first decision stands and the other gets a 409. The second one used to be recorded too, and a takedown went through although the report had just been dismissed. A guarded change and what is recorded of it (the audit event, the outbox event, the job it starts) are now one unit that no other statement can come between.
- 9b73ac6: Lead a registered track's page with labelled buttons that open the track page and Be-Music Play. They were icons beside the links to share, which explained themselves only under a mouse pointer; the links now have a labelled copy button.
- ae66e06: Keep an outbox event of a type the Registry does not know, or one that names nothing to build again, and set it aside as failed after the last attempt; it was marked as done without any catalog being built. The events and the catalogs each has built again are now one table, which both the writers and the reader use.
- d680fbb: The preview made for a published chart no longer sounds the chart's invisible notes, and an invisible note placed far past the last sound no longer makes the song count as too long to render.
- a9994d3: The sign-in and error pages say what to do next with a button. A guest gets a link to the account settings, where the page had only told them to add a passkey or link an account. An error leads back to the page a form was sent from, to Studio or to the top page, and a page that failed to load offers a reload. The API's English detail, the error code and the request ID are folded under "Technical details".
- 24a2ecb: Pages on other origins, Be-Music Play among them, can now tell why the Registry refused a public read. The errors and rate limits of Discover, Courses, difficulty tables, Packages, previews, Bemuse catalogs and release files came without CORS headers, so a browser reported a network failure for a release taken down, a list that had changed or a preview that had expired. Every read that needs no sign-in now carries the headers whatever it answers, `/v0/artists`, `/v0/teams`, `/v0/packages/:id` and `/v0/distributions/:id` included, and an answer meant for a signed-in author alone never does.
- 75e9a72: Say on the button that registering a track publishes it. The button read the same for public, unlisted and private tracks, so creators could publish one without noticing. It now follows the chosen visibility and says what happens next, and a bulk upload shows how many tracks become public, unlisted or private.
- 9e893b3: Play links on the Registry's pages open the chart they stand beside. A track's page, a course and a difficulty table no longer offer Play for a chart its release does not deliver, such as one with missing sounds, and a Package that lists only some of a release's charts links to the first of those instead of the release's own first chart.
- d6830a8: A new Artist whose handle another Artist still showed was refused with 409, and an existing one kept its old handle, until the other account opened the Registry again. The handle now goes to the account that holds it in Accounts, and the other Artist moves to its account's present handle, or to its own ID when it has none to take.
- a901148: Show a renamed Team or Artist under its new name in the catalogs. The catalogs copy the name of a Release's Publisher, and a rename did not have them built again, so the Publisher's own catalog and those of its tracks, its charts and the Packages that list them kept the old name until something else in them changed.
- 9a4707d: The registration no longer starts with “I created this track” chosen. A creator who went on without reading declared themself the author of a track they only had permission to distribute. The role now starts without a choice, each choice says what to check, and **Next** asks for a role beside the choices when none is chosen.
  
  An update shows the role chosen for the published revision and asks again. A bulk upload asks for a role in the shared settings or for each track, and goes to the first track that has none.
- 214287b: The copy buttons of a registered track's share links stay when the page updates in place. Saving a setting, such as the visibility, used to remove them until the page was loaded again.
- 1b5c352: Start Studio with the tracks that need attention, then the last updated tracks and packages in one column with their totals. The overview counted unlisted and private tracks as published, and left out tracks past the first 200; its lists and totals now cover all of a creator's work, and an older track that changed shows up again. Drop the count cards, the repeated creator name and the links the navigation already has, and show a new creator how to register a first track.
- e1d498c: A Team without an uploaded avatar now gets a crest drawn from its ID instead of a turntable. Artists get a flag, so the two read apart in a list.
- e5da4d2: Show what an invitation to a Team offers before joining. The page behind an invitation link now names the Team, who invites, the role with what it allows, and the expiry; before, it showed a button alone. A link that expired, was used or was replaced by a newer one says so at once, and a wrong link or another Account reads what to check. Joining switches to the Team and opens its page, and the sign-in page mentions the invitation.
- ac855c0: Put a Team's members first on its page, with the invitations below them and its information after. Inviting opens a dialog that explains the chosen role, starts at Editor, keeps what was typed when the invitation cannot be made, and copies the link. Removing a member and leaving a Team ask first, and the only owner reads why neither leaving nor another role is possible. Correct the label of the invitation's role, which read as your own role, and drop the repeated list of Teams above the page.
- a05c8b8: The upload terms say that the rights to a work stay with its rights holders, how far Be-Music uses the files, and that files already downloaded cannot be recalled. They now match what the Registry does: a report of infringed rights always stops the distribution until the review ends. Their version is a date, shown as one on the page and in a draft's rights declaration, so a draft asks for agreement to the new terms.
- 2624cc4: A track no longer keeps its first title, artist and genre when an update is published with other ones. The track page, the search, Discover, download file names and the catalogs of every Artist, Team, Package and chart that lists the track now follow the latest release of its main BMS. An add-on never renames the track, and a private update renames it only once it is unlisted or public. A track whose names are already out of date takes the right ones at its next update.
- b346d96: Update valibot to 1.6.0, which checks object schemas faster and fixes several string validations.
- 4a5d534: Deliver the video a chart names with `#VIDEOFILE` or `#MOVIE`. The scan left it out of the chart's files, so a release did not include it; it now counts as a BGA, and a missing one is reported with the missing images.
- 0547ed0: Clarify on the Registry home page that players can open supported tracks directly in Be-Music Play. The search field now lists all three categories, and count cards point to their public lists. Hide the publishing invitation while uploads are paused. Use the Studio name consistently in Japanese and distinguish Explore and Studio with new icons. Show the total number of matches in each search category and suggest how to refine an empty search. Group track credits, key modes and levels so players can compare charts. Let players clear an empty search and move between track pages without losing their filters. Show chart counts, key modes, levels and tempo ranges alongside the release date on track pages. Group available ZIP formats in a download menu and explain how to play without adding a track to the library. Collapse embed code by default and let visitors copy it or select it for manual copying. Place add-on submissions after the chart list and hide upload controls when intake is paused. Group chart metadata and let visitors copy release IDs from expandable release details. Show package totals and explain how collections update in Be-Music Play. Show track counts beside package titles and distinguish publication dates from updates. Distinguish adding a whole package from downloading individual tracks. Preserve package searches while paging and offer a way to clear an empty search. Show the track count, revision and publication or update date on package pages. Explain automatic library updates and how to play individual tracks on package pages. Let players copy Be-Music and Bemuse catalog URLs from a collapsible section. Explain how visitors can choose and preview tracks in the embedded package player. Number package tracks and show key modes and levels without repeating matching credits. Mark package tracks already in the library and clarify which actions apply to a single track. Show the total number of matching artists and teams and explain how new tracks reach the library. Distinguish teams with a badge and member count, and align creator avatars and track counts. Keep creator searches when paging and suggest partial names when no results match. Show track and package totals above creator bios and label external links with icons. Explain how adding a creator’s tracks keeps the library up to date. Separate Scoreboard stats from the copyable catalog URLs on creator pages. Group file and folder pickers in the drop zone and explain what creators can review after uploading a BMS. Keep uploads in a dialog with overall and per-track progress. Highlight the drop zone and explain how to upload ZIP files one at a time. Show which parent folder to select when registering several tracks together. Review detected tracks and choose shared or per-track rights and visibility before uploading. Explain what each permission allows and keep required playback enabled for new registrations. Split bulk registration into three steps and show who can play each track before publication. Offer package inclusion only for public tracks. Clarify that this permission lets other creators include the track in their public packages. Explain the selected add-on chart policy for public tracks and flag automatic publication. Keep the upload dialog and its navigation buttons steady as the selected options change. Link to the terms beside the upload action and explain why public-only options are disabled for other visibility settings. Keep overall upload progress visible and show a separate progress bar only for the track currently uploading. Guide creators through single-track registration and show file checks, preparation progress and who can confirm visibility. Let creators save visibility, package permissions and add-on settings together in the registration dialog and copy separate track and play links where available. Resume an existing update draft instead of creating a duplicate. Show the track and revision before a permanent takedown and offer a shortcut to private visibility. Hide the registration archive in the web interface by default. Confirm draft deletion by track name and explain that deleting an update draft leaves the current release intact. Show file check results and any issues above the chart list, with technical details available on demand. List other public tracks from the same work and ask creators to check for duplicates before publishing. Show how many tracks a creator has in Studio, page through long lists and open the upload dialog from a clearly labeled button. Keep each track in one Studio row with its visibility, latest revision and any update in progress, and link earlier revisions from its registration page. Show the track count, revision and visibility of each package in Studio, and page through long package lists. Start the package edit page with its tracks, add registered or new tracks from dialogs, and explain which tracks a package can include. Open the package preview in a dialog, name the revision that publishing creates, and explain when a package cannot be published. Change a published package's visibility in one place and keep the take-down control separate. Say where the profile appears and which parts come from the Be-Music account, and explain what its links are for. Open a team's settings from its row in the team list, create teams from one dialog, and go straight to a new team's settings to invite members. Refresh the page after a bulk upload so it lists the new registrations.
- Updated dependencies: `@be-music/chart-model@0.15.0`, `@be-music/chart-parser@0.10.0`, `@be-music/chart-source@0.11.0`, `@be-music/chart-writer@0.9.0`, `@be-music/player-engine@0.22.0`, `@be-music/registry-schema@0.2.0`, `@be-music/service-auth-client@0.4.0`, `@be-music/service-avatar@0.3.0`, `@be-music/service-web-theme@0.8.0`, `@be-music/shared-utils@0.10.0`

## 0.1.0

### Minor Changes

- 9974e13: Authors can archive a registration, such as one made by mistake, from its page, to take it out of Studio's track list, a Package's drafts in progress and the Dashboard's totals. Nothing is deleted and a published release stays public. The list offers to undo it at once, and **Archived registrations** (`/studio/archived`) restores it later. The API has `PUT` / `DELETE /v0/drafts/:id/archive` and `GET /v0/drafts?archived=true`.
- d7fe246: Add the pages that register a BMS, from its upload to its release. The list of registrations opens the upload in a dialog, and each registration has a page (`/drafts/{id}`) that follows it.
  
  - **Upload**: the dialog takes files, a folder or a ZIP by picking or dropping them, and the scan starts as soon as the last file arrives. An author who comes back finds the button to finish an upload whose files all arrived, or is told which files to pick again; a file that changed after its upload is sent again. The files section shows until the files are uploaded, and again when a scan sends them back to fix. The progress bar counts bytes as each request's body goes out and names the file being read or sent. The browser asks before leaving a page while it reads or uploads files or submits a registration, and once the server takes over the page can be closed. Uploading agrees to the terms of use at `/terms`.
  - **Registration details**: once the scan has read the title, artist and genre the charts agree on, a dialog on the registration's page starts from them and collects the track information, the uploader's role (the author or a licensed distributor), the uses allowed, the visibility, whether Packages may include the release, and the add-on chart policy. Public visibility and BMS downloads are selected by default. The dialog opens on its own when the next step waits for it, and "Edit registration details" opens it otherwise. Sending it records a rights declaration with the role, the uses granted, the terms version, the Account, the Publisher and the time. The files are then prepared in the background, and the selected visibility is applied when the uploader has publishing permission.
  - **Progress**: a running scan or preparation shows its stage as a step with a bar of the items done. The page updates in place every two seconds, so a Be-Music Play preview on it keeps playing, and its forms are sent in place and disabled while a job runs. Without the client script the page reloads and posts instead.
  - **Charts**: the scan's chart list shows each chart's title, keys, BPM range, notes, length, MD5 and a link to its Scoreboard page.
  - **Refused forms**: a form the Registry refuses, or that did not arrive, keeps what the author entered and says what to fix. Problems are explained in the page's language, with the API's English detail below.
  - **After publishing**: the page shows the release ID and where others reach the release: the public track page and a Be-Music Play link to copy for a public release, and only the Be-Music Play link for an unlisted one. It offers to register an update, which starts a draft of the same track. Taking a release down asks the author to confirm first, since a taken-down release cannot come back; Packages, Courses and difficulty tables ask too.
  - **Corrections**: an author removes uploaded files from a draft that was never published, or deletes the draft, from its page.
  - **Sessions**: opening an author page after the ten-minute session ends signs the author in again through Accounts without a prompt and returns to that page. An upload or a form on an ending session renews it in a hidden frame and goes on; when that fails, the upload pauses, the form keeps its input, and the page asks the author to sign in again in another tab.
  - **Times**: pages show dates and times in the viewer's time zone. The server writes UTC, which pages show without script and keep in the tooltip.
- 59b3e2d: Serve catalogs of public Releases: native catalogs of each Artist, Team and Track and Bemuse music server indexes list the latest public Releases, rebuilt through the outbox whenever a Release is published, taken down, held or restored, or its visibility changes.
  
  - Each native entry summarizes its playable charts, with note counts, durations, BPM and difficulty, so a client lists them without opening every release manifest. A chart's summary also gives the capabilities its playback requires and direct links to its authored audio preview and banner.
  - Cursors are bound to one generation of a catalog. A reader who is paging through one has an hour from when a newer generation replaced it, and then gets `catalog-changed`.
  
  Moderate Releases: each release on a track page links a report form, and `POST /v0/reports` takes the same reports, about rights, abuse, impersonation, malware or a broken Release. A rights report needs the name of the rights holder or their agent, a contact, the work and the basis of the right, and holds the Release until a moderator, listed in `MODERATOR_SUBS`, takes it down or dismisses the report from the API or the `/admin` page.
  
  An hourly collection removes release manifests, catalog snapshots and preparations that nothing references.
- ceea60e: Add the Registry's public pages. They list only what is public, the same works to a visitor and a signed-in Account.
  
  - `/artists`, `/tracks` and `/packages` list and search what is published, newest created first. `/artists` lists Teams beside Artists, each with its members' avatars.
  - An Artist's page (`/artists/:slug`, also `/users/:slug`) and a Team's page (`/teams/:slug`) put the profile, with its avatar, links and Teams or members, beside the public works on wide screens and above them on phones. The tracks come first, then the Packages. Pending invitations stay private.
  - A Package's page lists its latest Edition in order.
  - A track's page under its Publisher (`/artists/:slug/tracks/:trackId`, which `/tracks/:id` leads to) lists its charts with their key modes and levels.
  - The pages link the native catalog, and an Artist's, Team's or Package's page also its Bemuse music server.
  - Rows read the same way in every list: who, then what, then when, with a count, a state and the actions at the end. A track's row names its charts' key modes and level span (`7KEY / 14KEY`, `Level 3–12`), a Package's row counts its tracks, and dates are relative within a week. On a narrow screen the details are one line cut at its end, with the key modes and level right after the artist.
  - A click anywhere on a row opens its detail, while the row's own buttons and links keep their actions.
  - Artists, Teams, tracks and Packages each carry their own icon and colour wherever the Registry names or links one. The icons are decorative, so screen readers read the names alone.
  - Detail and edit pages show a breadcrumb trail: a public work sits under its list and its Publisher, and an author's page under Studio.
  - An address with a malformed percent-escape, such as `/artists/%`, answers 404.
- d429980: Add Packages: a Publisher's members edit a Package's draft of ordered Releases and selected charts, and its owners publish fixed Editions, checked atomically against the draft generation and each entry's permission. Other Publishers' Releases need their distributor's permission, for one Package or every public one; a takedown or a revoked permission hides the entry without changing the Edition. Native and Bemuse catalogs of each Package list its latest Edition. `GET /v0/packages` lists the newest created first.
  
  A Package's edit page starts with the BMS upload, for a work whose author does not use the Registry: dropping a BMS there (or `packageId` in `POST /v0/drafts`) starts a registration under the Package's owner, which follows the usual scan and preparation, and its Release joins the end of the Package's draft when published, unless the Package may not list it. Releases that are already registered are added below the entries, in a field that suggests public releases as you type a title or an artist. Entries are reordered by dragging a handle or with the up and down buttons, the edit page's forms are sent in place, and creating a Package from the pages does not ask for a slug, which is optional in the API: its ID stands in for it in the URL.
  
  Fields that suggest releases, courses or artists work as a combobox for screen readers. Focus stays in the field while ↑ and ↓ move through the suggestions, Enter takes the current one, and Escape closes the list before the dialog around it.
  
  Add subscriptions: Accounts keep the Artists, Teams, Tracks, Packages and single charts they follow under `/v0/me/subscriptions` (`PUT` / `DELETE /v0/me/subscriptions/:type/:id`). `/v0/catalogs/chart/:id` lists the latest public Release of a chart's Distribution narrowed to that chart, and `GET /v0/me/library/contains?type=&id=` lists the subscriptions that bring a target into the Account's library, so a page can say why a chart is there.
- 6158064: Export prepared drafts for Bemuse. When the rights allow Bemuse delivery, the preparation writes the BMS charts in 5K or 7K, their sounds as Ogg Vorbis packed into `.bemuse` chunks, `assets/metadata.json` and `bemuse-song.json`, and lists the export as `distributions.bemuse`. The export packs the download profile's Vorbis where there is one instead of converting each sound again. A registration's page lists the charts left out of its export by reason, before and after publishing, or says why there is no export at all.
  
  Files are converted by FFmpeg in a Container with no network, driven by a Durable Object, and each conversion is stored so a rerun converts only what is left. The Container is built on Chainguard's wolfi-base, pulled from cgr.dev, so a deploy does not depend on Docker Hub's limit on anonymous pulls. Jobs run as Workflow instances where the Workflow is bound and renew their lease while they work.
- f35a91c: Add Courses and dan certifications: authors create a Course, list its stages by MD5 or SHA-256, set constraints and trophies, and publish immutable revisions through `/v0/courses` or its pages. Publishing finds each stage's chart fingerprint in the Registry or the Scoreboard and keeps the Scoreboard's course fingerprint. A published Course is searchable by that fingerprint and exports as LR2 `.lr2crs` or beatoraja course JSON. `GET /v0/courses` lists the newest created first, and `GET /v0/courses/:id` answers with CORS `*`, so the player reads a published Course from its own origin.
  
  The pages and forms of Courses, and their place in browsing, search and Studio, are hidden until `SHOW_COURSES_AND_TABLES` is set to `true`; the API works either way. With them shown, authors manage their Courses at `/studio/courses`:
  
  - A Course's page (`/courses/{slug}`, or its ID in place of the slug) lists the stages, links each chart the Registry hosts to its track and to a test play in Be-Music Play, and has a Play button, which opens the course on Be-Music Play's select screen without adding it, and an "Add the course" button. Rows in `/courses` have the same buttons and offer both exports in a Download menu.
  - On the edit page the lane options (grade, grade_mirror, grade_random) follow the chosen kind: saving another kind drops them, and saving a dan certification without one adds `grade`. Stages and trophies have a field each, are reordered by dragging a handle or with the up and down buttons, and can also be edited in bulk as text.
  
  A stage can also name a chart the Registry does not host by its file: `POST /v0/chart-identities` and the edit page read the uploaded chart file and keep only its hashes and chart fingerprint, which publishing looks up beside the Registry's charts. The slug is optional, and the ID stands in for it in the URL.
- 75b92b1: Add `GET /v0/discover/new`, the newest public releases as catalog entries with their chart summaries and publication years, and `GET /v0/discover/packages`, the public Packages with their catalogs, for a player's Discover the Registry folder. Packages whose IDs `DISCOVERY_EVENT_PACKAGES` lists are flagged as events. Both list the newest first, are paged by cursor, and do not count against the search rate limit.
  
  Every page carries a `snapshotId`, which a client sends back with the cursor. A cursor is bound to the list's generation, and one from an older generation answers HTTP 409.
- bef6550: Add drafts and resumable uploads to the Registry. A draft belongs to a Publisher the Account may author for, and its settings are edited against its generation with `If-Match` (the weak form a compressing proxy leaves is accepted). An inventory commit fixes a generation's files and queues its scan. `POST /v0/drafts` starts a draft, as does `POST /v0/registrations`, which the upload page uses, `GET /v0/drafts` lists the drafts, and `DELETE /v0/drafts/{id}` deletes one that was never published. Each draft has upload quotas.
  
  - A file uploads to R2 in fixed 16 MiB parts, three at once, and resumes from the parts already sent. Completing an upload can be tried again when it fails.
  - A bundle carries many small files as one stored ZIP and completes each of them at once.
  - The browser hashes each file and claims the ones the Registry already holds with `POST /v0/drafts/:id/upload-claims`, proving it has the bytes, so an updated BMS sends only what changed.
  - The Registry computes the SHA-256 of bundled files and single-part uploads as they arrive, so the scan reads only the charts among them.
  - Filenames may have decomposed characters, such as Japanese names with a separate voicing mark on macOS. The upload page checks each track for conflicting names before it sends files and shows both paths when there is a conflict.
  - The upload page opens a ZIP in a worker and reads its file names as the player does, including Japanese names made without UTF-8, as macOS and older Windows archivers make them.
  - Uploads send each file's last-modified time (a picked file's own, a ZIP entry's recorded one) with its UTC offset, which dates the files in the release's downloadable ZIPs.
- 31424a9: A track page previews its newest release in Be-Music Play's embed, in an iframe, above the add-on section, and shows the iframe code to paste into another page. A prepared draft's page plays its preview in the same embed: the frame loads `/drafts/{id}/preview-embed`, which redirects to the embed with a fresh preview link each time, so a page left open never frames an expired one, and a published registration's page previews the release when Be-Music Play can open it. A Package's page embeds all its entries in one Be-Music Play embed (`?catalog=`), with the iframe code to copy, and its edit page plays the draft's entries before they are published, through `/packages/{id}/preview-embed` and an hour's link to `/preview/packages/{token}/catalog.json`, which stops once the draft changes. `GET /v0/releases/{releaseId}/manifest` serves a release's manifest by its ID alone, as the embed's `?release=<release ID>` shortcut reads it; it answers as the manifest's own URL does, 404 for a private or unknown release and 410 for one taken down.
- f83ebd2: The front page opens with one search over every public list and how many works of each kind the Registry holds, then shows the newest of each list in the same rows as the lists. `/search` shows the first matches of each list and links each list's full results. Searches of three or more characters, in the lists, the front page and the Package editor's release suggestions, use full-text indexes and match any part of the text, Japanese included.
- a7518bb: A BMS uploaded without `#PREVIEW` gets a preview. When no chart of a release names a preview file and its rights allow derivatives, the preparation renders the chart with the most notes and delivers its loudest 30 seconds, from a measure line, as Ogg Vorbis. When only some charts name one, the others use it.
- 9c4369f: Accept KaleidBeat's `.bmc` and `.bmd` charts. A `.bmd` is read with its object IDs in base 62, as the player reads it, and its synthesizer sounds need no file. A chart's note count, length, BPM range, mode and `long-notes` feature count the `#DEFAULT` branches of its `#CONDITIONAL` blocks. Bemuse exports leave these charts out.
  
  The SoundFont a chart's `#SOUNDFONT` names is delivered with the chart, with a warning when the upload lacks it. With the derivatives right, the video Container compresses it the way the default font is built, into an SFe bank of Ogg Vorbis samples at quality 5, keeping only the instruments, notes and velocities the charts that name it play (`soundfont-sfe-vorbis-2`), and the browser profile delivers it under the path the chart names; the download profile keeps the upload.
  
  The MIDI file a chart names with `#MIDIFILE` is delivered too, with the chart's `#SOUNDFONT` kept whole for it and a warning when the draft lacks the file. The previews the Registry generates leave the MIDI file out.
- 59e50f0: Add the `RegistryLibrary` entrypoint, a service binding for the Scoreboard. It lists, adds and removes an Account's subscriptions, so the Scoreboard can serve the player's Library for the Account it has signed in, and says which subscriptions bring a target into the library. Each subscription keeps a revision after it is removed, so a delayed request with an older revision cannot restore it.
  
  The binding also answers what the Registry's public pages show:
  
  - where a chart or a course is published, and the published charts of an Artist, Team or track, each chart fingerprint counted once
  - the newest public Release that delivers each chart, as a catalog entry of that chart alone, so the web player can list and play a chart from a Scoreboard list (`chartEntries`)
  - which chart a file hash names, for the chart files the Registry has read itself (`chartFiles`)
  - the published difficulty tables and their files
- 986b014: Add `GET /v0/me/summary`, the signed-in Account's drafts, failed jobs, publications, open reports and subscriptions, which only the Dashboard's origin may read from the browser with credentials.
- ccdab5d: A Release that allows downloading the original files offers them as one ZIP (`distributions.originalArchive`), which is downloaded under the track's name and which the track page links with its size. Where derivatives are allowed too, the track page also offers a compact version (`distributions.compactArchive`): the same files, with the sounds and BMP images the download profile converted replaced by its Ogg Vorbis and PNG files, which LR2 and beatoraja find under the names the charts give. The public release details (`GET /v0/releases/:id`) list both downloads.
  
  The preparation stores a small index of each ZIP instead of a second copy of the files, and the ZIP is made from the files' blobs as it is downloaded, with byte ranges and a fixed SHA-256. Each entry carries its file's last-modified time, in the DOS fields and an extended timestamp.
- 1053cdf: Play, download and collect tracks from the public pages.
  
  - **Play** opens the chart on Be-Music Play's select screen (`?release=<ID>&chart=<ID>&from=…`) in the folder of the page it came from, without adding it to the library. A track's page has it as a primary button and beside each chart.
  - **Download** gives a track's ZIP with its size: the original files where offered, otherwise the compact version. A track's page has a button for each, and a Package's row offers each entry's ZIP in a menu.
  - **Add to library** opens Be-Music Play's confirmation. For a signed-in Account that has the subject already, the button on its page reads "In your library (Artist “…”)", naming each subscription that brings it there. On an Artist's or Team's page it sits under the avatar, with a tooltip that says new releases arrive in Be-Music Play.
  
  Rows in the track lists, on the search page and on Artist, Team and Package pages end with the same actions as icon buttons, in one order: download, add to library, play.
- 7e4741f: Prepare scanned drafts and try them privately: the preparation stores every file as a content-addressed blob, gathers the small assets (1 MiB or less each) into bundles of up to 8 MiB so a play fetches a few bundles instead of a file per keysound, writes a manifest v0 with a `native-original` or pass-through `native-web` profile, and moves the draft to READY. A bundled file is kept only in its bundle, and individual downloads, repeat uploads and ZIPs read its byte range. The staged copies of the uploaded files are deleted as soon as the preparation has stored them.
  
  When the rights allow derivatives, the preparation also converts the files in Containers for two profiles, and leaves a file FFmpeg cannot read, or whose result is no smaller, as it is:
  
  - `native-web-opus`, for browsers: lossless sounds (WAV, FLAC) of 50 ms or longer as Ogg Opus and BMP images as lossless WebP. A stereo sound gets 96 kbit/s and a mono sound 48 kbit/s (`web-opus-2`); 96 kbit/s is the lower end of Xiph's recommendation for stored music. BGA videos no browser plays (MPEG-1/2, AVI, WMV) become VP9 in WebM, so a play does not transcode them in the browser; where a video was uploaded in several formats (`bga.mpg` beside `bga.mp4`), the one of the largest frame is converted. A separate video Container streams the videos from and to storage, and they are delivered under the paths the charts resolve to.
  - `native-web`, a smaller download that LR2, beatoraja and browsers read: the same sounds as Ogg Vorbis, the images as PNG and the videos as uploaded.
  
  `POST /v0/drafts/:id/previews` returns a signed preview link that expires after an hour or once the draft changes. It serves the manifest and its files to Be-Music Play, which the "Try in Be-Music Play" button on the draft page opens, and it names no other site: Bemuse opens a release once it is published.
  
  MPEG videos, `.m1v` and `.m2v` included, are delivered as `video/mpeg`.
- 4efc143: Add production limits to the Registry.
  
  - Uploads, publications, reports, searches, new drafts and job retries are rate-limited per Account (or address when signed out) and answer 429 `rate-limited` with `Retry-After`. A report sent from the report page and a draft started in any way count toward them too.
  - An Account starts at most 100 drafts a day (429 `draft-quota`), updates of published registrations and drafts deleted since included.
  - The Registry prepares four drafts at a time, two of them for one Publisher, retries included; `PREPARES_IN_TOTAL` and `PREPARES_PER_PUBLISHER` change the numbers. A registration sent from its page waits for a free slot, and a preparation asked for directly over the limit answers 429 `too-many-jobs`.
  - Uploads left unfinished for 24 hours are aborted hourly.
  - A moderator can pause the intake from the admin page or `PUT /v0/admin/intake`, which refuses new uploads, scans and preparations and starts no queued job.
- 5f1d6ca: Badge a release that a distributor licensed by the rights holder uploaded ("Proxy upload" / 「代理アップロード」) in the track list, on Artist, Team and Package pages, and on the track page, so readers can tell the publisher is not the work's author. A hint above the badge explains it, and on a narrow screen a row leads its details with a short form of the badge.
- d56a185: Publish prepared drafts as Releases and serve them: `POST /v0/drafts/:id/publish` makes a READY draft a public, unlisted or private Release in one guarded D1 batch after checking that its files are in R2, and `POST /v0/releases/:id/yank` takes a Release down. An update publishes the next revision of its Distribution with the chart IDs kept: a chart that keeps its path keeps its ID, and the other charts are matched by their bytes.
  
  New API routes serve the Distribution and its immutable manifest (with its digest as the ETag), chart resolution by SHA-256, MD5 or fingerprint, and public track search, which lists the newest published first.
  
  Published files are served with ranges, HEAD and revalidation, only for the blobs the manifest lists, on a registrable domain of their own when `USER_CONTENT_DOMAIN` is set. Every answer of that host and of a draft's preview, errors, redirects and preflights included, carries `X-Content-Type-Options: nosniff` and the `sandbox` Content-Security-Policy.
- 66461e6: Add Studio, where an author manages their work apart from the public pages, under the Artist or Team they act as.
  
  - `/studio` gives an overview: how many works of each kind the Artist or Team has and how many are published or in progress, a button to make each, the registrations that need fixes, and its latest work. `/studio/tracks` and `/studio/packages` list its tracks and Packages, newest created first, with when each last changed, a track's state and a Package's visibility.
  - A switcher chooses who the Account acts as. New drafts and Packages start under the Publisher it shows, and the lists show what that Publisher owns. The choice is remembered across visits, and every operation still checks the Account's role under the Publisher it names. Its last item makes a Team in a dialog, and the new Team becomes who you act as on the page you were on.
  - A New menu creates a track, by uploading its files in a dialog, or a Package, whose edit page opens after its dialog is sent. A link beside it opens the public page of the Artist or Team.
  - Explore and Studio in the header switch between browsing and managing and keep the category you are in. Choosing Studio inside Studio opens the overview.
- 9879cc0: Add the Be-Music Registry, a Cloudflare Worker where authors publish their BMS, with the API for who publishes: one Artist per Account, projected from its Accounts profile, and Teams with owner, admin and editor roles, invitations and search. Creating requests take an `Idempotency-Key`, errors are `application/problem+json`, and every update is audited. The package README lists the D1 databases, R2 buckets and secrets a first deployment needs.
  
  - The Profile page (`/settings`, also `/me`) edits the Artist's bio and links, which are reordered by dragging a handle or with the up and down buttons. The Teams page (`/teams`) says what a Team is for, lists the Account's Teams and starts one, and each Team's management page renames it, changes members' roles, removes members and invites an Artist by handle, with suggestions as you type and a link shown once.
  - A Team's slug is optional: its ID stands in for it in the URL. The form that creates a Team does not ask for one, its settings set one later, and clearing it goes back to the ID. Searches do not match an ID used as a slug.
  - Owners and admins upload an avatar for a Team (shrunk to a 256 px WebP in the browser, at most 128 KB), and without one the Registry draws a turntable from the Team's ID. Every page that names a Team shows it, clipped to a squircle so a Team reads apart from an Artist's circle.
  - `GET /v0/artists` and `GET /v0/teams` list the newest created first, and a search of any accepted length finds the names that contain it.
  - The pages call Artists and Teams Creators, so one word names whoever publishes there; code and the API keep `publisher`.
- 966987a: Scan committed drafts: the server computes every file's SHA-256, parses each chart for its MD5, chart fingerprint, encoding, mode and features, and resolves its assets with the player's rules: the sounds the player loads (the file a valid `#EXWAV` names for its slot), the `#PREVIEW` file, the BGA and the header images. The scan writes a report and moves the draft to SCANNED or NEEDS_FIX. The report records its note count algorithm (`be-music-unconditional-v1`), and the release manifest repeats it.
  
  Scans start after the commit, are swept every minute with a lease, run again after a short wait when an attempt fails, and can be cancelled and retried. A running job reports its stage and count in `progress` (`{ stage, done, total }`), which `GET /v0/jobs/:id` returns.
- 331d3b8: Link the Registry's works to the Scoreboard.
  
  - Each chart on a track page links its Scoreboard ranking with its player count, and the page names the Scoreboard work the track's charts are filed under. An hourly sweep records each track's work.
  - Artist, Team and track pages link the Scoreboard's statistics of their published charts.
  - Course pages link the course ranking, the LR2-placement ranking of a NONSTOP course and each stage's chart.
  - A registration's page shows the work its charts belong to and the Registry's other tracks of it, as suggestions only.
  
  The links use the `SCOREBOARD_ORIGIN` binding, which a deployment on `workers.dev` needs. Without it they go to the sibling of the Registry's host.
- 4687078: Add difficulty tables: authors list charts by level, with their hashes, links and Registry Releases, plus published Courses, and publish revisions through `/v0/tables` or its pages. Each table is served at `/tables/{slug}/` in the format beatoraja and Be-Music Play read (an HTML page with `<meta name="bmstable">`, `header.json` and `data.json`), and a chart leaves it as soon as its Release is no longer listed. `GET /v0/tables` lists the newest created first, and `GET /v0/tables/:id` answers with CORS `*`, so the player reads a published table from its own origin. The slug is optional, and the ID stands in for it in the URL.
  
  The HTML pages and forms of difficulty tables, `/tables/{slug}/` included, and their place in browsing, search and Studio are hidden until `SHOW_COURSES_AND_TABLES` is set to `true`; the API and the published `header.json` and `data.json` work either way. With them shown, authors manage their tables at `/studio/tables`:
  
  - A table's page for readers (`/difficulty-tables/{slug}`, or its ID in place of the slug) lists the charts by level, links each chart the Registry hosts to its track and to a test play in Be-Music Play, and has a "Register the table" button. Rows in `/difficulty-tables` copy the table's URL to the clipboard.
  - The edit page has a field for each chart and Course, reordered by dragging a handle or with the up and down buttons and also editable in bulk as text. It also adds entries from chart files the Registry does not host, at one level, keeping only each file's hashes and chart fingerprint.
- 2c3e82b: A published Release, Package, Course or difficulty table can be made private, and public again, from its page or through `PUT /v0/{releases,packages,courses,tables}/:id/visibility`. The change takes effect at once and a private work leaves search, lists and catalogs; Packages, Courses and difficulty tables also keep the visibility for their next publication. Changing it counts as a change of the draft, so an edit form opened earlier is refused as out of date instead of putting the old visibility back.
- d6c04a5: Add moderator-only storage tools. `GET /v0/admin/gc/report` estimates the number and size of unreferenced blobs and ZIP indexes without deleting anything, following draft claims, undelivered originals, ZIP members and bundle references across revisions. `POST /v0/admin/storage/migrate` replaces ZIPs stored whole, and standalone copies of files that a bundle also holds, with an index or a reference to the bundle. It verifies the original and reconstructed bytes, defaults to a dry run and requires paused intake to apply changes.
- c4f9128: Drop a folder of tracks on the upload dialog in Studio or on a Package’s edit page to register them together. The Registry reads each track’s title, artist and genre from its charts and applies the same rights and publication settings to all tracks. The uploads wait and carry on when they reach the per-minute limit on new drafts, and the Registry prepares the tracks as preparation slots free up. The registrations list, and a Package’s list of registrations in progress, show a spinner while each track is processing. On a Package’s edit page, the settings offer only the release visibilities the Package can list, and each published track joins the Package’s draft.
- a904c91: Accept chart-only add-ons from a public track's page: an author uploads charts for the track, and they play with the main BMS's files. The track's publisher sets the policy in the registration, accepting add-ons after approval unless they choose to publish them automatically or to accept none, and changes it later from the same dialog. The publisher tries, approves or rejects an add-on from the track page. A track that does not accept add-ons shows no add-on section, and `GET /v0/tracks/{id}` leaves out the add-ons of a main BMS that was taken down.
- ae98e8b: Serve the public reading API's OpenAPI document (`/v0/openapi.json`) and versioned release and catalog schemas. Allow cross-origin conditional reads of public catalogs and manifests. `GET /v0/pages/resolve?path=` answers the type, ID and name of what a public Artist, Team, Package, Course or difficulty table page is about, so a client can add it from the page's address.
- edd09d2: Uploads keep running when you move between Registry pages. Links, searches and back/forward swap in the next page without reloading it, so an upload at work moves into a dock at the bottom right with its progress and controls, and returns to its upload section when you open its page again. A page whose stylesheet or script has changed since the tab was opened loads in full instead.

### Patch Changes

- 439427d: The Registry's pages, in English and Japanese, share the header and footer of the other Be-Music services.
  
  - The header switches services and languages, and the language picked there is kept for the following pages.
  - The header shows the signed-in Account's avatar from its Accounts profile, or a user icon without one, with the handle in a tooltip; a guest is named by its profile too. It opens a menu with Studio, the Account's public page, Profile, Teams, Account settings and Sign out.
  - The Registry shares the sign-in state with Accounts and the other services on the site's domain, so it signs in on its next page after a sign-in elsewhere, signs out with any other host, and signing out here signs every host out. When a silent sign-in fails, a public page shows signed out.
  - The current scope (Explore or Studio) and category are underlined, and the underline slides to the link you clicked when the page changes, through browser history too. It stays still when reduced motion is requested.
- cf595b6: Keep a preview deployment out of search engines: with `REGISTRY_ENVIRONMENT` set to `preview`, every response, including published files on the content host, carries `X-Robots-Tag: noindex`.
- Updated dependencies: `@be-music/chart-model@0.14.0`, `@be-music/chart-parser@0.9.0`, `@be-music/chart-source@0.10.0`, `@be-music/chart-writer@0.8.0`, `@be-music/player-engine@0.21.0`, `@be-music/registry-schema@0.1.0`, `@be-music/service-auth-client@0.3.0`, `@be-music/service-avatar@0.2.0`, `@be-music/service-web-theme@0.7.0`, `@be-music/shared-utils@0.9.0`
