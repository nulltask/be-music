---
'@be-music/player-ui': minor
---

`be-music-playback-controls` and `be-music-preview-hud` have a playlist. Set `playlist` (`BeMusicPlaylist`: the heading, the charts or courses, and the one playing) in the controls' `data` or on the HUD, and a button left of the gear opens the list over the play. A row requests its chart or course (`activate-request`), and Back to list requests leaving the play (`quit-request`). Without `playlist` there is no button. `playlistOpen`, `menuOpen` and `closeMenu()` on the controls let a host that takes Escape first close whichever menu is open.

The options menu is translucent and blurs the play behind it, as the playlist does, and its labels take the text's full colour. It now takes the focus when it opens, so Escape closes it without a click inside it first.

`be-music-preview-select` shows more of each chart: the difficulty it names, the keys, the BPM, the notes, the length and whether it has long notes, STOPs or mines. A course's row sums up its stages. The playlist's rows show the same.
