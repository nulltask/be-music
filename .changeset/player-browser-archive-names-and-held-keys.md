---
'@be-music/player-browser': patch
---

Find the Japanese-named sounds and images of a ZIP made without UTF-8 names: a name without the UTF-8 flag was read as Latin-1, so the files a chart names were reported missing. Such a name is now read as UTF-8 when its bytes are valid UTF-8, and as Shift_JIS otherwise. Skin archives follow the same rule.

Leave a play once. A second Escape during the fade-out moves on at once, but the first exit still followed when its fade-out would have ended, so the player could be sent on twice.

Quit on START + SELECT only when both are held for a whole second. Letting go and pressing them again within the second quit too early, and holding them as the play left could act after it.

Let the last sounds of a play ring out:

- A keep-pitch play above normal speed cut them short.
- A NONSTOP play lost its background sound as the result appeared, and cut its last sound off when FIT slowed its stage down with the pitch following the tempo.
