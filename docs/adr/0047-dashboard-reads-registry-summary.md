[日本語版](./0047-dashboard-reads-registry-summary.ja.md)

# Read the Registry summary from the Dashboard page in the browser

The Dashboard lists a summary (glance) of each service. For the Registry it shows the signed-in account's drafts in progress, failed jobs, numbers published, open reports and followed catalogs, and links to the Registry pages ([Registry specification](../registry-spec.md) §3.1). The Registry already has a Service Binding to Accounts, which runs in the Dashboard Worker ([ADR 0039](./0039-accounts-in-dashboard.md)). A binding from the Dashboard to the Registry would make the two Workers depend on each other, the cycle [ADR 0009](./0009-accounts-profiles.md) avoided.

The Dashboard page reads the summary from the browser:

- **The Registry's own session**: the page's script calls `GET /v0/me/summary` on the Registry with `credentials: 'include'`. The Registry's session cookie is host-only and `SameSite=Lax`, and `be-music.app` and `registry.be-music.app` are the same site, so the browser sends it. The Registry answers the Accounts issuer's origin, and only that origin, with `Access-Control-Allow-Origin` and `Access-Control-Allow-Credentials`; a 401 carries the same headers, so the page can tell a signed-out Registry from one that does not answer.
- **Only the same account**: the summary names its account (`accountId`, the OIDC `sub`). The page shows it only when it matches the account signed in to the Dashboard, and otherwise asks to sign in to the Registry.
- **No dependency at render time**: the Dashboard Worker renders the card with a link to the Registry and an empty root. The script fills it, waits at most five seconds, and leaves the link when the Registry does not answer. The page's CSP allows `connect-src` to the Registry only. (Since then also to the Scoreboard, whose summary the page reads the same way.)

```mermaid
sequenceDiagram
  participant B as Browser
  participant D as Dashboard
  participant R as Registry
  B->>D: GET /
  D-->>B: page with empty Registry card
  B->>R: GET /v0/me/summary (cookie)
  R-->>B: summary or 401 (CORS)
  B->>B: render if accountId matches
```

An account that has never signed in to the Registry sees the link and a line asking it to sign in there; the Dashboard does not sign in to the Registry on its behalf.

## Considered options

- **A Service Binding from the Dashboard to the Registry**: one request on the server and no CORS, but a cycle between the Workers, and the Dashboard's render would wait on the Registry.
- **The Dashboard mints an access token for the Registry**: the Dashboard is the issuer, so it could call the Registry's API over the network with a token for its audience. It avoids the binding, but puts token minting for another service into the page render and still waits on the Registry.
- **The Registry pushes totals to the Dashboard**: keeps both independent at read time, but adds a store and a write path to the Dashboard for figures the Registry already has.
