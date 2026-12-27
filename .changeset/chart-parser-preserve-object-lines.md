---
'@be-music/chart-parser': minor
---

Add the `preserveObjectLines` option to `parseBMS` and `parseBMSBytes`. `false` leaves the object data lines outside control flow out of `preservation.bms`, which only writing the chart back reads, so a listing or a play makes each object once instead of twice. Reading the lines of a BMS file and detecting its encoding also take less time.
