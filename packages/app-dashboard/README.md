[Japanese version](./README.ja.md)

# @be-music/app-dashboard

The private Be-Music service dashboard and the Accounts service: the OIDC provider for sign-in, passkeys, and linked providers. It runs as one Cloudflare Worker with its own D1, and every other service signs in through it with [`@be-music/service-auth-client`](../service-auth-client/README.md).

The top page (`/`) introduces Be-Music and its services to everyone, signed in or not. `src/introduction.ts` renders it, `src/introduction-copy.ts` holds its text in Japanese and English, and it runs no script. Search engines may index it on `be-music.app` only.

The Worker has no static assets: `build:client` writes the images of `assets/` and the app icon into `src/images.generated.ts`, and the Worker serves each at a path named after its content hash. The screenshot of Play is its Synesthesia skin with a demo chart on auto play. To replace it, write `play-1920.webp` (1920 × 1080) and `play-960.webp` (960 × 540). The three smaller ones under it are 960 × 540: the select screen and the practice picker in each language (`play-select-ja.webp`), and the result screen, which reads the same in both (`play-result.webp`). A click enlarges them, so each also has a 1600 × 900 file with `-large` in its name. The top page's script (`/assets/introduction.js`) moves between the enlarged screenshots of a service; they open and close without it.

The pictures of the Scoreboard and the Registry are their own pages with demo data, captured at twice the resolution. Each has a file for every language and colour scheme, such as `scoreboard-ja-dark.webp`, and another set for screens under 640 pixels wide, such as `scoreboard-mobile-ja-dark.webp`. The main pictures are 730 pixels wide, and 390 for narrow screens. The three smaller ones under each are 16:9 at 1600 × 900 (`scoreboard-plays-ja-dark.webp`) and 3:4 at 780 × 1040 for narrow screens (`scoreboard-plays-mobile-ja-dark.webp`). The preview on the Registry's pages is playing with its playback controls showing; they hide three seconds after the last input. `build:client` reads each size from the file, and accepts lossy WebP only.

The Dashboard page (`/dashboard`) links each service. Its Scoreboard and Registry cards show the signed-in account's summary of each, which the page's script (`/assets/dashboard.js`) reads from the service in the browser; the page works without them ([ADR 0047](../../docs/adr/0047-dashboard-reads-registry-summary.md)).

See [Services and environments](../../docs/services.md) and [ADR 0039](../../docs/adr/0039-accounts-in-dashboard.md).

## Scripts

Run these with `pnpm --filter @be-music/app-dashboard run <script>`:

| Script                                         | Purpose                                                 |
| ---------------------------------------------- | ------------------------------------------------------- |
| `deploy` / `deploy:preview`                    | Build the client and deploy the Worker                  |
| `db:migrate:production` / `db:migrate:preview` | Apply the D1 migrations                                 |
| `secrets:production` / `secrets:preview`       | Put the Worker secrets                                  |
| `build:client`                                 | Build the browser client and images (also on `prepare`) |
