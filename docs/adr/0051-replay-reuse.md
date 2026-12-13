[日本語版](./0051-replay-reuse.ja.md)

# Record matching replay inputs without changing rankings

## Context

Be-Music Scoreboard rejects an identical submission from another account. Shifting all input times changes the submission ID while preserving every interval. Two accounts can also belong to one person, and independent plays can coincide, especially on short charts. A match cannot establish who recorded a replay.

## Decision

Record one earlier matching score ID from another account for internal review only. Keep the existing duplicate check, API responses, verification levels, personal bests and rankings unchanged. Do not publish the link, which may point to a hidden score or a private replay.

For a new score with at least eight presses, hash the chart or course fingerprint and the ordered stages with SHA-256. Each stage contributes its play fingerprint and every input's time relative to the first input, action and ordered channels. Ignore device identifiers. Treat a NONSTOP run as one continuous stage.

## Trade-offs

Eight presses is a provisional cutoff to exclude very short sequences. We have no measured false-positive rate. Exact intervals preserve microsecond differences between independent plays but miss copies with individually retimed events.

D1 evaluates the lookup inside the score insert. The index on `(input_signature, user_id, id)` lets the query search below and above the submitting user ID, each with a limit of one. Even on a popular chart the lookup needs at most two index seeks and returns at most one ID. Deleting that score clears the link. We do not backfill older scores or search for a replacement after deletion.
