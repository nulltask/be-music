---
'@be-music/skin-beatoraja': patch
---

A skin's Lua functions take much less memory per call and run somewhat faster: the interpreter hands the registers of a finished call to the next one instead of making new ones.

- `composeBeatorajaValueShift` and `composeBeatorajaFloatValueShift` take the cells already composed for the value as an optional last argument.
- `combineBeatorajaOffsets`, `beatorajaOffsetShift` and `imageFrameRect` take an optional object to write into.
