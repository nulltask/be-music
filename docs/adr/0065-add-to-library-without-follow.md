[日本語版](./0065-add-to-library-without-follow.ja.md)

# Offer only "Add to library", with no separate Follow

## Context

The Registry's pages once had a Follow button, and Be-Music Play an "Add to library" one, for the same subscription. Players could not tell whether following a creator would put their charts on the select screen. A Follow of its own, which only tells the player about new releases, would be a second kind of subscription with its own list, removal and wording.

## Decision

- A subscription has one meaning: its target's charts are in the player's library, now and as it publishes more. (Since then, Be-Music Play can also keep a subscription only in its source folder, outside Library and Level. The Registry still shows it as in the library.)
- The Registry and Be-Music Play call it "Add to library" and "Remove from library" (「ライブラリに追加」「ライブラリから外す」) and do not use "Follow".
- There is no subscription that only tracks activity. If one is needed, it gets its own specification.

## Consequences

- A player who wants to watch a creator without listing their charts has no way to do so; the Registry's newest releases are the nearest thing.
- Playing needs no subscription: Play links only try a release or a Course.
- Internal names and API paths keep `subscription`.

## Considered options

- **Follow and Add to library side by side.** Serves the player who only wants news, but every page would need two buttons and an explanation of how they differ.
- **Follow alone.** Short and familiar from social services, where it does not add anything to a collection, so it hides what the button does here.
