# Gridiron Lab

**Open it:** https://raiyaanlikesbread.tech/gridiron-lab/

Build American football playbooks, borrow from famous college schemes, scout real college teams, and simulate plays against defenses, game situations and hundreds of reps. Everything runs in the browser; there is no server and no build step.

First visit? A short guided tour opens on its own and walks through each section. Reopen it any time from **? Guide** at the top.

## Playbook

- **Templates:** start a playbook from Air Raid, Spread RPO, Pro-style, Flexbone option, a 4-2-5 defense, a 3-4 pressure defense or a blank page, or combine several.
- **Editor:** pick a formation or front, drag players (their routes move with them; offense stays behind the line of scrimmage and defense in front of it), give receivers a route from the route tree (go, slant, out, curl, post, corner, dig, mesh, wheel and more) or draw a custom one point by point. Set route ends (keep running, sit down, block), the ball carrier, and the QB's read order. Defenders get a zone, a man assignment, a rush or a spy, or a whole coverage preset at once. Flip, undo and redo.
- **Keeping it:** playbooks are saved in your browser. Export and Import move them as JSON files.

## Scheme library

27 well-known concepts and coverages, each with a diagram, what it does, what it beats, what beats it, and the programs and coaches that made it famous (Leach's mesh, Malzahn's power read, Paul Johnson's midline, Saban's match quarters, Iowa State's 3-3-5 drop 8, and so on). These are generic diagrams of public concepts, not any team's actual playbook. Add any of them to your playbook or send them straight to the Lab.

## Lab

Pick an offensive play and a defensive call and watch them run against each other: separation rings on every receiver, the QB's progression, pressure, the throw, the catch, and the run after it until someone makes the tackle. The field fills the view with real yard numbers and follows the ball, and a dashed ring marks where a thrown ball will come down. **Whole field** turns the field on its side to show end zone to end zone; **Side by side** runs the same snap against 2 to 4 defenses at once, on one clock. Then:

- **Run 500 reps:** success rate, yards per play, completion, explosive, sack and interception rates and a yards histogram.
- **Game-plan card:** compare 2 to 4 defensive calls against one play (or 2 to 4 plays against one call), 500 reps each, on what coaches ask about: success rate, explosive plays (20+ yards), pressure, sacks, interceptions, busts (a 10+ yard catch with nobody within 4 yards, or a 15+ yard run), yards per play and the top 10% of outcomes. Each call lists its worst reps; click one to watch that exact rep, paused just before the throw.

## Game situation

Set down, distance, field position, quarter, clock and score, and say whether you have the ball or are defending. Gridiron Lab weights the calls the other side is likely to use (an adjustable assumption, or real run/pass rates from scouting), simulates every call in your playbook against that mix, and ranks them by success rate, conversion rate and risk.

## Scouting

Every FBS team's last three seasons are built in, no key needed: run/pass split, yards per pass and run, success rate and explosive rate by down and distance, in the red zone, on goal to go and in the last two minutes of a half, on offense and on defense. Scouted teams can be picked as the opponent in Game situation.

The data comes from [CollegeFootballData.com](https://collegefootballdata.com) play-by-play. A GitHub Action (`.github/workflows/pages.yml`) runs `tools/build-scout.mjs` on every deploy and every Monday, using the API key from the `CFBD_KEY` repository secret, and publishes only the aggregated tendencies with the site. The key never reaches the browser or the repository. Finished seasons are cached, so a run costs about 20 API calls.

For other seasons or fresher data, the Scouting tab also takes your own free key from [collegefootballdata.com/key](https://collegefootballdata.com/key); it stays in your browser and is sent only to api.collegefootballdata.com.

## Completion model

The catch odds are trained on real data, not hand-tuned. `tools/train/completion.py` fits a LightGBM model on 56,589 NFL pass attempts (2022 to 2024, [nflverse](https://github.com/nflverse/nflverse-data) play-by-play, CC-BY-4.0). It predicts P(complete) from what the simulator knows at the throw: air yards, inside or outside the numbers, and pressure. Depth and pressure are constrained to only lower the odds. Every number below is on the 2025 season (18,270 throws), which no model saw.

| Model | Brier | Log loss | AUC | Calibration error (ECE) |
|---|---|---|---|---|
| League average (no features) | 0.2296 | 0.6518 | 0.500 | 0.0065 |
| Hand-tuned simulator rules | 0.2334 | 0.6646 | 0.533 | 0.1224 |
| Data-calibrated simulator | 0.2117 | 0.6142 | 0.673 | 0.0642 |
| Logistic regression (depth spline, side, hit) | 0.2048 | 0.5980 | 0.688 | 0.0243 |
| LightGBM, simulator features (shipped) | 0.2036 | 0.5952 | 0.691 | 0.0158 |
| LightGBM, all pre-throw features | 0.1994 | 0.5856 | 0.710 | 0.0111 |

![Calibration on the held-out season](data/model/calibration.svg)

The simulator rows score each simulator's completion rate by depth and pressure as a prediction. The hand-tuned rules were worse than guessing the league average. They completed 20+ yard throws about 74% of the time, where the NFL completes about 31 to 37%. They also made short throws too hard.

**How the simulator uses it.** At the catch point, the model's probability for that depth, side and pressure becomes the baseline. The rep's own separation (+0.6 log-odds per yard) and throw accuracy (-1.0 per yard off target) move it up or down. `tools/train/fit-sim.mjs` then fits one offset per depth band and pressure, so that across every library matchup the simulator completes passes at the rates the model predicts:

| Depth (air yards) | Pressured | Simulated throws | Model | Data-fitted sim | Hand-tuned sim |
|---|---|---|---|---|---|
| behind LOS | no | 476 | 80% | 80% | 86% |
| 0-4 | no | 2968 | 76% | 76% | 60% |
| 0-4 | yes | 816 | 66% | 66% | 84% |
| 5-9 | no | 2116 | 71% | 71% | 83% |
| 5-9 | yes | 188 | 58% | 53% | 96% |
| 10-14 | no | 572 | 62% | 59% | 52% |
| 10-14 | yes | 104 | 52% | 50% | 54% |
| 15-19 | no | 520 | 55% | 56% | 70% |
| 15-19 | yes | 44 | 49% | 46% | 64% |
| 20-29 | no | 1384 | 41% | 42% | 83% |
| 20-29 | yes | 40 | 30% | 30% | 70% |
| 30+ | no | 1820 | 31% | 31% | 76% |
| 30+ | yes | 452 | 25% | 25% | 57% |

Across all library matchups, completion went from 72.5% (hand-tuned) to 58.4% (data-fitted).

**Limits, stated plainly.**
- The data is NFL, and the site is about college. CollegeFootballData has no air yards, so it can't train this model.
- Play-by-play has no tracking. The model never sees separation, so separation's effect comes from the simulator, not from data. [Big Data Bowl](https://www.kaggle.com/c/nfl-big-data-bowl-2025) tracking data could fit that too, but its competition rules limit publishing a model.
- "Pressure" in the data is a QB hit. In the simulator it's any hurry, which is broader, so a hurried throw counts as half a hit.
- Only catch odds are fitted. Route timing, coverage behaviour, sacks and interceptions are still rules.

Retrain: download `play_by_play_<season>.parquet` from nflverse into a folder as `pbp_<season>.parquet`. Then run:

```
node tools/train/sim-throws.mjs hand.csv
python tools/train/completion.py <folder> hand.csv data/model
node tools/train/fit-sim.mjs
node tools/train/sim-throws.mjs fitted.csv --model data/model/completion.json
python tools/train/completion.py <folder> hand.csv data/model fitted.csv
```

## How the simulation works

Apart from the catch odds above, it is a rule-based model that steps every player 20 times a second:

- **Movement.** Every player has a top speed and an acceleration limit by position, so nobody changes direction instantly. Receivers slow into sharp breaks and can be picked by traffic. Bodies can't overlap.
- **Blocking.** Blockers engage defenders, and an engaged defender can only push slowly toward the ball until he sheds the block. In pass protection each lineman takes a rusher and holds him for a random time. On runs each lineman takes the defender in his playside gap; anyone left over climbs to a linebacker. Now and then a defender wins at once and penetrates.
- **Reading the play.** Defenders don't know it's a run at the snap. Linemen react in about 0.35 s, linebackers in 0.3 s (0.55 s on a run, held by the mesh fake), defensive backs in 0.6 s; until then they play their pass responsibility.
- **Coverage.** Zone defenders drop to landmarks; deep defenders keep a cushion over the deepest threat (outside-third corners stay over the outside receiver, middle and half-field safeties split two verticals); underneath defenders carry a seam route to their depth. Man defenders mirror their receiver's movement a reaction time late.
- **The throw.** The QB reads his progression in order, looking at each route as it reaches its break and throwing with anticipation, and moves on when a route isn't there in time. He throws when the projected window at the catch point is open enough (allowing for how fast each defender can accelerate and close). With a rusher in his face he sometimes drops the progression for any open man, the back's checkdown included, or throws it away, leads the receiver, and misses by more under pressure and on longer throws. Catches use the trained model; breakups and interceptions depend on how close the nearest defender is at the catch point. Every defender within 15 yards of the landing spot breaks on the ball, and a receiver loses speed securing the catch, more on a deep ball or with a defender on him.
- **Pursuit and tackling.** After the catch or handoff, free defenders take an angle to where the carrier will be, not where he is. The carrier follows his blocking, then cuts away from free defenders. A defender in reach tries a tackle: about 85% are made, fewer from behind, more with a second tackler. A miss leaves the defender on the ground for a moment and slows the carrier. Plays end on a tackle, out of bounds or a touchdown.

Across every library matchup on 1st and 10 it averages about 53% completions, 9 air yards and 6 yards after the catch per completion, 6% sacks, 1.4% interceptions, and 4.6 yards a carry with about 9% of runs going 10+. The QB gets the ball out in about 2 seconds on average.

Use it to compare plays and calls with each other. Known gaps: coverages play zone landmarks rather than true pattern-matching (so match quarters is softer against smash than it should be), and only the catch odds are fitted to real data.

`?embed` shows a compact Lab that cycles through demo matchups; that's the version on raiyaanlikesbread.tech/stuff.
