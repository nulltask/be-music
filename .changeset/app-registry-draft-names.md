---
'@be-music/app-registry': patch
---

Keep a track's name in the breadcrumb trail in step with its page. The trail still read “Untitled” after the scan had found the title, until the page was reloaded. A registration whose charts are not read yet is now called “New track”, and one without a title “Title not set”, so several uploads in a row no longer look like tracks named “Untitled”.
