---
'@be-music/app-play': minor
---

Add **Options → Audio → Loudness normalization (next play)**, off by default, to even out loudness between charts. A chart that has not been measured yet is analyzed as it loads, and the result is kept in IndexedDB (`be-music-loudness`), so each chart is analyzed only once. During the analysis the play shows a card with **Play without analysis**, which starts the play at the usual volume. **Loudness offset (dB)**, shown while normalization is on, moves the target from −12 to +12 dB, since most charts are louder than −18 LUFS and normalization usually turns them down.
