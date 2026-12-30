---
'@be-music/app-play': patch
---

Settings changed on one device no longer undo the ones changed on another. The player kept the whole newer copy of an account's settings, so choosing HARD on one device and hi-speed 3 on the next lost one of the two. Devices now merge option by option, as tabs already did, and when both changed the same option, the change that reaches the server last stays.

One account's settings no longer reach the next account on the same browser. The hi-speed, tempo, skin, skin settings, compressor tuning and several others also had a copy shared by every account, which the next account started from and saved as its own. Each account now has only its own copy. Without a connection to the account service, the player still starts with this device's volumes, silent mode, renderer, render resolution, skin effects, play layout and CPU workers, and the other settings start from their defaults.

The render resolution saved in an account is now fitted to the display of each device.
