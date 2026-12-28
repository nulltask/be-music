---
'@be-music/skin-beatoraja': patch
---

beatoraja skins load faster: a JSON play skin takes about a third less time, as the passes over includes, conditions and property names skip plain numbers. The destinations of a skin now share one object shape, which the renderer reads faster each frame.
