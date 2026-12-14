---
'@be-music/app-registry': patch
---

Fix the files in a track's downloadable ZIPs all dated 1980-01-01: uploads now send each file's last-modified time (a picked file's own, a ZIP entry's recorded one) with its UTC offset, and the original and compact ZIPs date each entry with it, in the DOS fields and an extended timestamp. Files uploaded before this keep the 1980 date.
