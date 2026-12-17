# Ball Hawk

**Open it:** https://raiyaanlikesbread.tech/ball-hawk/

A playbook simulator for American football. Bring in your team's Hudl playbook and every play card animates on a field: pre-snap motion first, then the snap, routes, blocks and defensive movement.

## Getting your playbook in

Hudl's "Save page as" doesn't work for this: the saved page lists the installs and play IDs, but Hudl loads the play drawings separately after the page opens. Ball Hawk reads them straight from Hudl instead:

1. In Ball Hawk, click **Import from Hudl** and drag the **Send to Ball Hawk** button to your bookmarks bar.
2. On hudl.com, open **Playbook** (the page that lists your installs).
3. Click the bookmark.

The bookmark reads every install you can see, using your own Hudl login, and opens Ball Hawk in a new tab with the plays. If the tab can't be reached, it saves `hudl-playbook.json` instead; open that with **Open file**. The data goes from the Hudl tab to the Ball Hawk tab in your browser and is never sent to a server.

**Save as HTML** writes one file with the simulator and your playbook inside. Open it in any browser, attach it, or drop it back into Ball Hawk. It holds your plays, so share it only with your team.

Ball Hawk remembers the last playbook in your browser. **Show samples** removes it.

## What it simulates

Hudl stores each play card as players (x/y position, label, symbol, color, offense or defense) and routes made of segments. Ball Hawk turns those into an animation:

| Hudl drawing | Simulated as |
|---|---|
| Squiggly segments at the start of a route | Pre-snap motion. All motion finishes exactly at the snap. |
| Solid and dashed segments | Movement after the snap. Dashed lines are drawn dashed. |
| Curved segments | Smooth curves through the drawn points. |
| Block end cap (T) | A block. Linemen move at 2.8 yd/s, other blockers at 4.8 yd/s. |
| Arrow or no end cap | A route. Skill players move at 6.8 yd/s, defenders at 6 yd/s. |
| Zones and card notes | Shaded zones and numbered note pins on the field. |

Hudl's field is 532 px wide, so 10 px is about one yard.

## Viewer

- **Play list:** your plays grouped by install and group, with a filter box.
- **Transport:** play/pause, 0.1 s frame steps, a scrubber marked with motion, snap and end, and 0.25× to 2× speed.
- **Overlays:** routes, zones, notes and loop can each be turned on or off.
- **Player focus:** click a player to highlight his path and his assignment.
- **Side panel:** the play's tags (formation, play, front, coverage), the per-position assignments and the coach notes.

Keys: Space to play or pause, ← and → to step frames, Home and End to jump, ↑ and ↓ for the previous or next play.

`?embed` shows a compact view with the sample plays only; that's the version on raiyaanlikesbread.tech/stuff.

It's one HTML file with no dependencies and no build step.
