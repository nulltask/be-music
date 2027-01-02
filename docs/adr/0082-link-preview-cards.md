[Japanese version](./0082-link-preview-cards.ja.md)

# 0082: The Workers draw the pictures of link previews

## Context

Every page of the Registry, and every page of the Scoreboard but those of plays and course runs, showed the same site picture in a link preview. Be-Music Play showed none. A shared track, player or event looked like any other link.

The pictures of plays are drawn by the player's browser and uploaded with the score ([Scoreboard](../scoreboard.md) section 11). That works because a play has one moment and one owner who is there. A track or a player's page changes later, and often nobody opens it before its link is shared.

## Decision

**The Worker draws a card when a preview asks for it.** `@be-music/service-link-preview` lays the card out as SVG and draws it with resvg, compiled to WebAssembly. Each service decides what its cards say, and reads the data as a visitor without an account does, so a work that is private or taken down has no picture.

**Nothing is stored but a cache.** The data centre's cache keeps a drawn picture under what the card says and shows. The answer itself is `no-cache`, so a page that is renamed or taken down changes its picture at the next request. What a social network already copied is out of reach.

**The typefaces come with the Worker.** Titles are often Japanese, sometimes Korean, and resvg has no system fonts.

**The stage file is read from the chart.** A Release Manifest names the banner but not the stage file, and published manifests are immutable. Reading `#STAGEFILE` and `#BACKBMP` from the chart file covers the Releases already published.

The alternatives were:

- **Draw in the author's browser and upload**, as plays do. Existing pages would have no picture until their owner came back, and the server would have to trust a picture that claims to be about someone's work.
- **Cloudflare Browser Rendering.** It draws the real page, but every picture starts a browser, and the service would depend on it for self-hosting too.
- **Draw at publication and store the file.** A rename, a new avatar or a transfer would each have to find and redraw the pictures they affect.

## Consequences

- The Registry and Scoreboard Workers each grow by about 11 MB, of the 64 MiB a Worker may have. They load it only for a request for a card.
- Characters outside Latin, Japanese and Korean are not drawn.
- The address of a card changes with its title and not with its figures, so a social network may show older figures.
