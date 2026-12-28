---
'@be-music/service-web-theme': patch
---

Links in the body of the Dashboard and Accounts pages were the colour of the text around them and hard to spot; body links are now blue, a lighter blue on the dark scheme. Buttons, badges, cards, menu items and navigation keep their look, and so do the links in the Registry's compact lists, whose rows read as entries rather than as a column of links. The rule lives in `link.css`, which the Scoreboard imports too.

A link the body rule leaves out, such as a card's own link or text links grouped in a `<nav>`, can take the link colour with `data-link`.
