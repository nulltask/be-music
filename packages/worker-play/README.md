[Japanese version](./README.ja.md)

# @be-music/worker-play

The Player delivery Worker on Cloudflare Workers: Static Assets for the built player ([`@be-music/app-play`](../app-play/README.md)), OIDC sessions, player settings, Scoreboard forwarding, and URL/media proxies. It also streams the ffmpeg core and the default SoundFont of KaleidBeat `.bmd` charts from R2.

See [Services and environments](../../docs/services.md).

## Deployment

Pushes to `main` and `devel` deploy every service to production and the preview (`.github/workflows/deploy.yml`). To deploy the Player by hand:

```bash
pnpm --filter @be-music/app-play run cf:r2:push # when the pinned @ffmpeg/core changes: upload the core to R2
pnpm --filter @be-music/app-play run cf:r2:push:soundfont # when the default SoundFont's recipe changes: build it and upload it to R2
pnpm --filter @be-music/worker-play run deploy                # production, play.be-music.app
pnpm --filter @be-music/worker-play run deploy:preview        # preview, play.preview.be-music.app
```

`deploy` builds the player and runs `cf deploy`. The ffmpeg core (`ffmpeg-core.wasm` / `ffmpeg-core.js`) exceeds the Static Assets per-file limit, so it lives in R2 and is served through the Worker. The default SoundFont (`/soundfont/`) is in the same bucket; the deploy workflow builds and uploads it when the bucket lacks the current build, and `cf:r2:push:soundfont` does so by hand (it needs `ffmpeg`). [ADR 0057](../../docs/adr/0057-bmd-synthesis.md) says why.
