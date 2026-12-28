---
'@be-music/app-registry': minor
---

Add Packages: a Publisher's members edit a Package's draft of ordered Releases and selected charts, and its owners publish fixed Editions, checked atomically against the draft generation and each entry's permission. Other Publishers' Releases need their distributor's permission, for one Package or every public one; a takedown or a revoked permission hides the entry without changing the Edition. Native and Bemuse catalogs of each Package list its latest Edition. `GET /v0/packages` lists the newest created first.

A Package's edit page starts with the BMS upload, for a work whose author does not use the Registry: dropping a BMS there (or `packageId` in `POST /v0/drafts`) starts a registration under the Package's owner, which follows the usual scan and preparation, and its Release joins the end of the Package's draft when published, unless the Package may not list it. Releases that are already registered are added below the entries, in a field that suggests public releases as you type a title or an artist. Entries are reordered by dragging a handle or with the up and down buttons, the edit page's forms are sent in place, and creating a Package from the pages does not ask for a slug, which is optional in the API: its ID stands in for it in the URL.

Fields that suggest releases, courses or artists work as a combobox for screen readers. Focus stays in the field while ↑ and ↓ move through the suggestions, Enter takes the current one, and Escape closes the list before the dialog around it.

Add subscriptions: Accounts keep the Artists, Teams, Tracks, Packages and single charts they follow under `/v0/me/subscriptions` (`PUT` / `DELETE /v0/me/subscriptions/:type/:id`). `/v0/catalogs/chart/:id` lists the latest public Release of a chart's Distribution narrowed to that chart, and `GET /v0/me/library/contains?type=&id=` lists the subscriptions that bring a target into the Account's library, so a page can say why a chart is there.
