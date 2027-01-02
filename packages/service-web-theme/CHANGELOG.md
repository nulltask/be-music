# @be-music/service-web-theme

## 0.12.0

### Minor Changes

- 524cde0: Add `@be-music/service-web-theme/social-links`, which splits profile links into those to known social services, each with its logo and label, and the others.

## 0.11.0

### Minor Changes

- bdba9ff: The header bell links to the push settings and opens its popover on every page. `NotificationBell` no longer takes `current`.

## 0.10.0

### Minor Changes

- fcf364a: The theme includes `dialog.css`, which turns dialogs into half-height sheets below 640 px. Use `dialogCloseTemplate` on the server or client for the same close button as the sign-in and sign-up panels. Dialog bodies and lists with `scroll-fade` fade at overflowing edges in browsers with scroll-driven animations.

  Pass `notifications` to the header or use `notificationBellTemplate` to show an unread count and a popover of recent notifications. Use `brandNameTemplate` to shorten service names on small screens. The Registry header shows “Registry” at widths up to 430 px.

  The client exports `showActivity`, `watchPageLoads` and `startAction` for page progress bars and button spinners. The theme includes their styles in `activity.css`.

## 0.9.0

### Minor Changes

- 55e503e: The shared footer now accepts related links and a localized beta notice. It groups navigation, notices and build details in separate rows and highlights the current service.

## 0.8.2

### Patch Changes

- f64262e: Stop a button's tooltip from staying over the page after a tap on a touch screen. The name of the service switcher used to cover the row below the header once its menu closed.

## 0.8.1

### Patch Changes

- 938f977: The Public Beta notice says that, because Be-Music is in Public Beta, unavoidable circumstances may require us to delete scores and account data. It used to say that we may delete them without notice, which read as if we deleted data freely.

## 0.8.0

### Minor Changes

- 39b0807: Add `watchInPlaceUpdates()` and `holdControls()` to the client entry. The first follows each htmx update by itself and refuses an answer of a failing server or one without the page's part, which htmx would put into the page as nothing; the second turns controls off during an action and leaves those the server keeps off alone.
- ad0c110: Clarify that one account works across Be-Music services and separate the sign-up action from its prompt in the Japanese and English sign-in panels.
  
  Explain the benefits of registration and email-free passkey sign-up, and let players switch back to sign-in.
  
  Status messages (`be-music-status`) can show a success or error icon and folded technical details through the new `state` and `detail` properties.

### Patch Changes

- 5f848a8: Separate service links from account settings and sign-out actions in the shared menu. Update the service switcher descriptions in English and Japanese.
- dd8cf08: Update the shared stylesheet to Basecoat 1.5.2. Selects on narrow screens now use 16px text, the size the text fields there already had, and large panels have slightly rounder corners (18px instead of 16px).
- 16998da: Show a triangle before the label of every folded section, turned down while it is open. Basecoat's collapsible hides the browser's own, so most folds looked like plain text.
- d56eefc: The account menu takes a `moderation` link, with a shield icon, for a service's moderators.

## 0.7.0

### Minor Changes

- 3e3dd3f: The service header shows only the avatar of the signed-in account, or a user icon for an account without one, with the handle in a tooltip on it, and opens a menu from it instead of going straight to Account settings. The menu shows who is signed in, the service's own links (`accountMenu.links`, whose `kind` is `dashboard`, `player`, `registrations`, `settings` or `teams` and picks the icon), Account settings (`accountHref`) and, when the service gives one, Sign out as a form (`accountMenu.signOut.formAction`) or as a button the page handles (`data-service-header="sign-out"`). `accountNewTab` now opens only Account settings in another tab.
- 361b689: Link the Registry from the service footer instead of Accounts, which the Dashboard already leads to: `SERVICE_NAMES` is now Dashboard, Play, Scoreboard and Registry, `serviceOrigins` returns the Registry's origin, and `configuredServiceOrigins` takes a configured `registry` and no longer adds `accounts`. `serviceSite` resolves a Registry host to its site, so the links of the Registry preview stay in the preview environment.
  
  The Dashboard link opens `/dashboard`, because the top page of its host now introduces Be-Music.
- 758122c: Add `localTimeTemplate` and the `<be-music-local-time>` element, which `defineServiceUI()` now registers, so a service page shows a time in the viewer's time zone over its server-rendered UTC text. The footer's build time uses it, and `localTimePresentation` moves here from the Scoreboard with three new precisions: `date`, `datetime`, and `recent`, which reads as relative within a week (`3 days ago`) and as a date in the page language's medium style after that (`13 Oct 2026`).
- 23c3350: Add `percentDecoded`, which decodes a part of an address or a cookie and answers `undefined` for a malformed escape. `localeFromCookie` uses it, so a malformed language cookie falls back to the browser's language instead of failing the page.
- 6169c34: Let `popoverTemplate` render its button as an outlined icon button (`buttonSize: 'icon'`, `buttonVariant: 'outline'`), so a menu can sit beside the other icon buttons of a list row.
- 1b319c0: Add `progressTemplate` and `resolveProgress`, Basecoat's progress bar (`.progress`) for the services: a muted track with a filled span that follows the theme, instead of a native `<progress>` that each browser draws its own way. It is a `progressbar` with its value and maximum for assistive technology. A determinate bar eases to its new value unless reduced motion is requested.
- 083a35f: Drop the handle and name fields from the sign-up panel, whose values Accounts never received: it now offers a passkey (`data-auth-action="sign-up"`), Google and Discord. The account dialogs explain, in English and Japanese, how a guest can add a sign-in method and join the rankings.
- 0fb594c: Add `SERVICE_STYLESHEET_PATH` and `SERVICE_STYLESHEET_HEADERS`, so a service serves `SERVICE_CSS` as a file named after its content hash, which browsers can keep for a year, instead of inlining it into every page.
  
  The stylesheet also takes only the Basecoat components the pages use, listed in `scripts/build-css.ts`, instead of all of Basecoat: it shrinks from about 240 KB to 138 KB (26 KB to 17 KB gzipped).
- 1747b5d: Add a shared service switcher with localized descriptions to the header. Its Dashboard link opens `/dashboard`.
- 7605812: Add a `shape: 'squircle'` option to `avatarTemplate`, for a group's avatar such as a Registry Team's.
- c4b6616: Auth buttons accept a disabled option so services can show the status of a sign-in method without offering an action.

### Patch Changes

- 59f0427: Show a badge's tooltip: Basecoat clips a badge's overflow, which hid a `data-tooltip` on a `.badge` whole, and keeps a tooltip on one line. A badge's tooltip now shows outside the badge, wraps within the screen and reads from the start.
- d3fa8e2: Draw shared components with Basecoat's own markup so they follow the theme like the rest of the page:
  
  - `avatarTemplate` wraps the image in Basecoat's `.avatar`, whose hairline border follows the circle.
  - The sign-in panel's "or" divider is Basecoat's `.field-separator`, its rule centred on the label.
- f4ae7d1: Place service links and the beta notice on the left and copyright and build details on the right on wide screens. Stack the groups on narrow screens.
- 5e898bf: Links in the body of the Dashboard and Accounts pages were the colour of the text around them and hard to spot; body links are now blue, a lighter blue on the dark scheme. Buttons, badges, cards, menu items and navigation keep their look, and so do the links in the Registry's compact lists, whose rows read as entries rather than as a column of links. The rule lives in `link.css`, which the Scoreboard imports too.
  
  A link the body rule leaves out, such as a card's own link or text links grouped in a `<nav>`, can take the link colour with `data-link`.
- 57a2902: The stylesheet opts pages in to cross-document view transitions, unless reduced motion is requested, and animates only the Registry header's current-link underlines (`data-nav-underline`). The rest of the page still changes at once.
- 5d4d20c: Add arrows to tooltips, below or above their controls, so they point to the corresponding controls: Basecoat draws none.

## 0.6.0

### Minor Changes

- 64bae41: Add `configuredServiceOrigins`, which turns the origins a deployment configures into the service footer's links, with Accounts under the Dashboard, so a deployment whose hosts share no parent domain (workers.dev) still links its own services.

## 0.5.0

### Minor Changes

- 90d93a4: Add a shared loading placeholder: `skeletonTemplate` draws a shimmering line, circle or block in the box of the content it stands in for, `skeletonGroupTemplate` marks the region busy for assistive technology, and `src/skeleton.css` styles both for light and dark themes and stops the shimmer under `prefers-reduced-motion`. The header takes `accountLoading`, which shows a placeholder in the signed-in control's box instead of "Sign in" while a page reads the account.

## 0.4.1

### Patch Changes

- 1b42f04: Round avatars and the Accounts link on the Dashboard host.
  
  - Avatars are always round: `avatarTemplate` drops its `shape` option and renders one shared style, a square cropped with `object-cover` so a non-square image is never stretched.
  - The service footer's Accounts link opens the account page on the Dashboard host (`https://be-music.app/account`), where Accounts now runs.

## 0.4.0

### Minor Changes

- b8c1b0e: Share Lit service templates through explicit browser and server entries.

  - Add `/client` exports for status components and shared authentication, account identity, avatar, header, footer, language, and popover templates. Register status elements explicitly with `defineServiceUI`.
  - Add `/server` exports for synchronous HTML rendering and server versions of the shared templates. Import rendering functions such as `renderServiceHeader`, `renderServiceFooter`, and `renderBuildInfo` from `/server` rather than the package root; keep this entry out of browser bundles.
  - Keep locale helpers, service models, and compiled styles available from the root entry.

## 0.3.1

### Patch Changes

- 0d3167e: The shared header can show a Settings button in place of the Play link, and a fullscreen button beside it. The Settings button reports whether its menu is open. Play asks for both, and its header spans the viewport instead of the centered column the other services keep. The other services still link to Play.
- 60bd043: The shared header shows a Beta badge beside the site title, and the shared footer labels each service Public Beta and says that data may be deleted without notice, in English and Japanese.

## 0.3.0

### Minor Changes

- b1f5aed: Share one header for the service pages, with the signed-in person, a link to Play, and English or Japanese. Its account, Play and language controls follow the Scoreboard's trailing order.

### Patch Changes

- c8c795f: Share one service footer that links Dashboard, Accounts, Play and Scoreboard, leaves the current service as text, then renders that site's own content, the copyright line, and the build timestamp and source revision.
- 54fc29c: Accounts and Dashboard compile Basecoat on Tailwind CSS v4, the same components as the Scoreboard, instead of a hand-written stylesheet. Dark colors follow the system color scheme.

## 0.2.0

### Minor Changes

- 04ac1ff: Provide a shared, escaped build-information footer renderer with UTC timestamps and short revisions.
  
  Rename the package from `@be-music/web-theme` to `@be-music/service-web-theme` to identify its role consistently. Update imports and package filters to the new name.

## 0.1.0

### Minor Changes

- dfc7a17: Provide the shared neutral service-page styles used by Accounts and Dashboard, including responsive layout, typography, controls, focus states and light/dark colors matching Scoreboard.
