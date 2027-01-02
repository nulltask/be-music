[Japanese version](./README.ja.md)

# @be-music/worker-play

The Player delivery Worker on Cloudflare Workers: Static Assets for the built player ([`@be-music/app-play`](../app-play/README.md)), OIDC sessions, player settings, Scoreboard forwarding, and URL/media proxies. It also streams the ffmpeg core and the default SoundFont of KaleidBeat `.bmd` charts from R2.

See [Services and environments](../../docs/services.md).

## Link previews

The Worker adds Open Graph tags to the player's page (`src/link-preview.ts`). A link that opens a Release, a Course or a replay by its ID (`?release=`, `?course=`, `?replay=`) shows the picture the Registry or the Scoreboard draws for it. Every other link shows the player's own, `link-preview.png`, which `pnpm --filter @be-music/app-play run build:link-preview` draws. The embed has no tags.

## Library preferences

`GET /api/library-preferences` reads the signed-in account's revision and its `folders` and `excluded` arrays or an empty snapshot at revision zero. The `revision` field is a number. `PUT` sends the current revision and both arrays as JSON, up to 1 MiB. Both calls require the matching `be-music-library-owner` header. Writes require the same origin. The session determines the account. A successful write increments the revision even when clearing both arrays. On HTTP 409, read the current snapshot again and check the account before applying it.

Roll out in preview first. Compare old subscription targets with the migrated rows by account, target and timestamp. Verify that a chart hidden on one browser can be restored on another. Keep the local copy and the separate R2 object during rollback. Set `LIBRARY_PREFERENCES_SYNC=off` for the affected deployment to pause reads and writes with HTTP 503. Older clients can still save Options. After restoring the previous Worker or re-enabling sync, refresh the library and check the revision. Play retries independent changes once against the latest revision. For signed-in Options writes, the optional `be-music-settings-base` header carries the last acknowledged timestamp. A stale timestamp returns HTTP 409 so Play can reapply favorite edits.

## Deployment

Pushes to `main` and `devel` deploy every service to production and the preview (`.github/workflows/deploy.yml`). To deploy the Player by hand:

```bash
pnpm --filter @be-music/app-play run cf:r2:push # upload the ffmpeg core to R2 by hand
pnpm --filter @be-music/app-play run cf:r2:push:soundfont # when the default SoundFont's recipe changes: build it and upload it to R2
pnpm --filter @be-music/worker-play run deploy                # production, play.be-music.app
pnpm --filter @be-music/worker-play run deploy:preview        # preview, play.preview.be-music.app
```

`deploy` builds the player and runs `cf deploy`. The ffmpeg core (`ffmpeg-core.wasm` / `ffmpeg-core.js`) exceeds the Static Assets per-file limit, so it lives in R2, one folder per `@ffmpeg/core` version, and is served through the Worker; the deploy workflow uploads a version the bucket lacks. The default SoundFont (`/soundfont/`) is in the same bucket; the deploy workflow builds and uploads it when the bucket lacks the current build, and `cf:r2:push:soundfont` does so by hand (it needs `ffmpeg`). [ADR 0057](../../docs/adr/0057-bmd-synthesis.md) says why.
