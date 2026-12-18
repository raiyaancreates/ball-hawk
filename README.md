# Gridiron Lab

**Open it:** https://raiyaanlikesbread.tech/gridiron-lab/

Build American football playbooks, borrow from famous college schemes, scout real college teams, and simulate plays against defenses, game situations and hundreds of reps. Everything runs in the browser; there is no server and no build step.

## Playbook

- **Templates:** start a playbook from Air Raid, Spread RPO, Pro-style, Flexbone option, a 4-2-5 defense, a 3-4 pressure defense or a blank page, or combine several.
- **Editor:** pick a formation or front, drag players (their routes move with them), give receivers a route from the route tree (go, slant, out, curl, post, corner, dig, mesh, wheel and more) or draw a custom one point by point. Set route ends (keep running, sit down, block), the ball carrier, and the QB's read order. Defenders get a zone, a man assignment, a rush or a spy, or a whole coverage preset at once. Flip, undo and redo.
- **Keeping it:** playbooks are saved in your browser. Export and Import move them as JSON files.

## Scheme library

27 well-known concepts and coverages, each with a diagram, what it does, what it beats, what beats it, and the programs and coaches that made it famous (Leach's mesh, Malzahn's power read, Paul Johnson's midline, Saban's match quarters, Iowa State's 3-3-5 drop 8, and so on). These are generic diagrams of public concepts, not any team's actual playbook. Add any of them to your playbook or send them straight to the Lab.

## Lab

Pick an offensive play and a defensive call and watch them run against each other: live separation on every receiver, the QB's progression, pressure, the throw, the catch point and yards after the catch. Then:

- **Run 500 reps:** success rate, yards per play, completion, explosive, sack and interception rates, a yards histogram and where the ball went.
- **Matchup table:** the play against every defensive call, best matchup first.

## Game situation

Set down, distance, field position, quarter, clock and score, and say whether you have the ball or are defending. Gridiron Lab weights the calls the other side is likely to use (an adjustable assumption, or real run/pass rates from scouting), simulates every call in your playbook against that mix, and ranks them by success rate, conversion rate and risk.

## Scouting

With a free [CollegeFootballData.com](https://collegefootballdata.com/key) API key, scout any FBS team's season from play-by-play data: run/pass split, yards per pass and run, success rate and explosive rate by down and distance, in the red zone, on goal to go and in the last two minutes of a half, on offense and on defense. The key stays in your browser and is sent only to api.collegefootballdata.com. Scouted teams can be picked as the opponent in Game situation.

## How the simulation works

It is a rule-based model, not a prediction trained on game data:

- Players run their routes at position speeds, lose speed at sharp cuts and can be picked by traffic.
- Zone defenders drop to landmarks and squeeze the nearest threat; man defenders trail their receiver a reaction time behind; rushers beat blocks after a random time, and unblocked rushers force hot throws.
- The QB reads his progression in order, throws when the projected window at the catch point is open enough, leads the receiver along his route, and misses by more under pressure and on longer throws.
- Catches, breakups and interceptions depend on how close the nearest defender is at the catch point; runs depend on blockers against run defenders in the box, with chances of a loss or a breakaway.

Use it to compare plays and calls with each other.

`?embed` shows a compact Lab that cycles through demo matchups; that's the version on raiyaanlikesbread.tech/stuff.
