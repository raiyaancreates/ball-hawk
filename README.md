# Ball Hawk

**Play it:** https://raiyaanlikesbread.tech/ball-hawk/

An arcade football game where you play a defensive back. A pass play runs on a top-down field. Tap to snap, then drag your red defender to where the ball is going. Get there first and it's a pick, get close and you break it up, and if you're late it's caught.

## Levels

1. **Read the QB**: go where his shoulders point.
2. **Guard the deep zone**: nobody gets behind you.
3. **Stop the short pass**: jump the first man into your zone.
4. **Read the inside man**: if he goes deep, go with him; if he stays short, help on the outside man.
5. **Don't get fooled**: the quarterback looks you off. Ignore his eyes and follow his shoulders.
6. **Game day**: everything mixed, at full speed.

Stop 5 of 8 passes to clear a level. Picks score more than breakups, and stops in a row build a combo up to x4. After each play, **Coach talk** gives the real football read: Cover 3, Cover 2, quarters, receiver numbering. Controls: drag or tap to move, arrow keys also work, and Space snaps the ball.

## How it works

Plays aren't scripted. Each one picks a formation, hash and routes at random, then works out where the ball should go from the route geometry. For example, in the deep-zone level it projects every receiver on your side ahead and finds the deepest one inside your zone. A play is thrown out and rerolled if the answer is ambiguous, or if a defender who reads it in time couldn't reach the ball.

Playtesting with a simulated player: moving on the read (about 1 second in) picks off every pass, reacting just before the throw stops most of them, and reacting after the throw gives up most catches.

`?embed` shows a compact view for iframes. That's the version on raiyaanlikesbread.tech/stuff. The game pauses while it's scrolled out of sight.

It's one HTML file with no dependencies and no build step. Open `index.html` in a browser to run it.
