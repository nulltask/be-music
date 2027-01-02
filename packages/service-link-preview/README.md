[Japanese version](./README.ja.md)

# @be-music/service-link-preview

Draws the pictures that link previews (`og:image`) show for pages of Registry, Scoreboard and Play: 1200 × 630 PNG cards with what the page is, its title, who made it, a few figures, and the avatar, `#STAGEFILE` or `#BANNER` that belongs to it. [ADR 0082](../../docs/adr/0082-link-preview-cards.md) says why a Worker draws them.

- `.` lays a card out (`linkCardSVG`) and answers a request for one (`linkCardResponse`). Each service decides what its cards say and who may see them.
- `./worker` draws in a Worker. It bundles the typefaces and resvg, about 11 MB, so load it with a dynamic `import()`.
- `./node` draws in Node, for tests and for pictures a build makes.

A card takes PNG, JPEG, GIF, WebP, uncompressed BMP and SVG files. It leaves out a file it cannot read, or one that is too large, and is still drawn.

`pnpm install` packs the typefaces (`scripts/build-fonts.ts`): Inter Tight, Noto Sans JP and Noto Sans KR. Characters outside them are not drawn.

`linkCardResponse` keeps a drawn picture in the data centre's cache under what the card says and shows. After changing the layout, raise `LINK_CARD_REVISION`, or the cache goes on answering with the old drawing for up to a week.
