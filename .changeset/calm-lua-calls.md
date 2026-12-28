---
'@be-music/skin-beatoraja': patch
---

A skin's Lua functions run with about a quarter of the memory per call they used to take, and somewhat faster: the interpreter hands the registers of a finished call to the next one instead of making new ones. The numbers and texts of the select screen also stop copying their input for each element.

- `composeBeatorajaValueShift` and `composeBeatorajaFloatValueShift` take the cells already composed for the value as an optional last argument.
- `combineBeatorajaOffsets`, `beatorajaOffsetShift` and `imageFrameRect` take an optional object to write into.
