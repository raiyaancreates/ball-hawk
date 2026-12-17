# Ball Hawk

**Open it:** https://raiyaanlikesbread.tech/ball-hawk/

A film-room trainer for defensive backs. Pass plays are generated on an all-22 style top-down field. You play one position in a defined coverage, key the right player and commit to the target. Each commit is timed against the quarterback's release and graded.

## Modules

| Module | Position | Coverage | Key | Rule |
|---|---|---|---|---|
| QB key: shoulder line | FS | Cover 3, MOF closed | QB shoulders and front foot | Break on the shoulder line as he opens |
| Cover 3: deep 1/3 corner | LC | Cover 3, spot drop | #1 → #2 | Carry #1 vertical; if he breaks short, sink to the deepest threat in the third |
| Cover 2: flat corner | LC | Cover 2, hard flat | #2 → #1 | First threat to the flat; with no flat threat, sink under #1 |
| Quarters: #2 read | LS | Cover 4, pattern match | #2 | #2 vertical past 7 yd: man him; out or under: cap #1 |
| QB look-off | FS | Cover 3, MOF closed | Shoulders, not eyes | The look-off moves the eyes, not the platform |
| Mixed: game tempo | – | All of the above | – | – |

## Grading

Your commit time is compared with the release (Δt):

- **Anticipated:** right target, committed at or before the release.
- **On time:** right target, up to 0.35 s after the release.
- **Late:** right target, more than 0.35 s after the release.
- **Wrong key:** committed to the wrong receiver.

After the commit your defender drives on the target at 7.6 yd/s. Separation at the catch decides the result: INT within 1.3 yd, PBU within 2.6 yd, otherwise complete. Every play is generated so that a defender who commits at the key can reach the ball.

Calibration, from 120 simulated reps per module per strategy:

- Commit at the key: picked off every time.
- Commit at the release: mostly INT or PBU. The QB and look-off modules give up more catches.
- Commit 0.45 s late: the share of catches rises in every module.
- Wrong key: about 98% complete.

## Interface

- **Cut-up list** of the session's 10 reps, with personnel, formation, target, grade, Δt and result. Click a rep to review it.
- **Transport:** play/pause, frame step (0.1 s), jump to start or end, and a scrubber marked with snap, key, release, catch and your commit.
- **Telestration** after the rep: full route stems with names, the throw line, and your commit point and break.
- **Breakdown:** target vs. your read, commit time, release time, Δt, separation at the catch, the coaching point and the route tree.
- **Profile:** read accuracy, anticipation rate and median Δt per module, saved in the browser.
- **Options:** playback speed (0.5×, 0.75×, 1×) and **Freeze at key**, which pauses on the key frame for untimed teaching reps.

Keys: Space to snap or play, 1 to 9 to commit to a receiver (numbered left to right), ← and → to step frames, Home and End to jump, R to replay, N for the next rep.

`?embed` shows a compact layout for iframes; that's the version on raiyaanlikesbread.tech/stuff.

It's one HTML file with no dependencies and no build step.
