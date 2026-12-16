---
'@be-music/chart-model': minor
---

Read a KaleidBeat `.bmd` chart's mine damage in base 62, as KaleidBeat reads it, and add `resolveLandmineDamageBase`, which gives that base (`36` for every other chart, `#BASE 62` included). A `.bmd` chart's mines, and so its fingerprint, take the new damage.
