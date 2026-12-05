# Localhost page for the fight simulator

## Plan
The project is a command-line tool today (`simulate.py`): enter two fighters, get a
weight class and the top 5 simulated outcomes. This puts the same thing in a web page.

- [x] Add `web.py`: a small server using only Python's standard library (no new installs),
      listening on `127.0.0.1:8000`. It reuses `simulate()` and `load_model()` unchanged.
- [x] One page: two fighter inputs with name autocomplete, a Simulate button, and a results
      table (probability, winner, method, round). Unknown names show an error message.
- [x] Add `.claude/launch.json` so the page can be started in the built-in browser.
- [x] Open it, run a sample matchup, and check the results and the error case.
- [x] Add a review section here.

Existing files (`elo.py`, `model.py`, `simulate.py`, `scraper.py`) are not modified.
Note: the first run may retrain the model and rewrite `data/model.pkl` (normal existing behaviour).

## Review
- Added `web.py` (standard library only) serving the simulator at http://127.0.0.1:8000.
- Added `.claude/launch.json`. The desktop app could not read it (macOS EPERM), so the
  server was started with `python3 web.py` instead.
- Checked in the browser: Makhachev vs Topuria returns a results table; an unknown name
  shows "Fighter not found".
- Existing Python files were not modified.

---

# 3D fight animation

Full spec: `.plans/fight-animation-spec.md`

## Plan
- [x] Add `timeline.py`: build a seeded fight script (events + finish) from fighter stats.
- [x] Add `test_timeline.py`: check the outcome, timings and seed reproducibility.
- [x] Vendor pinned three.js and cannon-es into `static/`.
- [x] Extend `web.py`: a `/timeline` JSON endpoint, `/static/` files, and a Play button per row.
- [x] Add `static/fight.js`: octagon, stick figures with joint spheres, keyframed poses.
- [x] Add the KO ragdoll (recorded once, then replayed).
- [x] Add controls (play/pause, speed presets, scrub, jump) and the HUD (clock, counters, ticker).
- [x] Check a KO, a submission and a decision in the browser; add a review section.

Existing files `elo.py`, `model.py`, `simulate.py` and `scraper.py` are not modified.
Downloading the two libraries needs your OK (from npm, pinned versions).

## Review
- `timeline.py`: makes a seeded list of events for each round from each fighter's per-second
  rates (landed strikes, takedowns, knockdowns, sub attempts) in `fights.csv`, plus about one
  miss per landed strike. A landed takedown keeps the fight on the ground for up to 30 s. The
  last event is always the requested finish, and KO/sub finish times are sampled from real fights.
- `test_timeline.py` (unittest, 4 tests, all passing): checks the outcome, the event timings,
  that ground spells close before the finish, and that the same seed gives the same fight.
- `web.py`: adds a Play button on each row, `GET /timeline` (JSON) and `/static/` file serving
  (limited to the static folder).
- `static/fight.js`: draws the three.js octagon and stick figures (14 joints, red/blue corners),
  blends between hand-made poses and runs the cannon-es KO ragdoll, recorded once and then
  replayed. Also adds the playback controls and the HUD.
- `static/vendor/`: three.js 0.160.0 (module and OrbitControls) and cannon-es 0.20.0 with their
  licenses. They come from the npm registry.
- Change from the spec: instead of inverse kinematics, the fighters step closer while a strike
  is out, so it lands. This is simpler and looks the same at this scale.
- Browser check: the KO plays with the ragdoll collapse and the winner's hand raised. The
  submission plays with a takedown, a submission attempt and the tap. The five-round decision
  plays with corners between rounds and the winner's hand raised. The jump buttons and scrubbing
  work, and the console shows no errors.
- Known limit: ground positions are readable but tangled from some camera angles; orbit the
  camera to see them clearly.

---

# Realistic movement and pacing

Full spec: `.plans/fight-movement-spec.md`

## Plan
- [x] Scraper: parse fight-detail pages (attempts, target, position, td attempts, control time)
      and fighter pages (height, reach, stance); resumable full re-scrape. Parsing tests use saved HTML.
- [x] Run the re-scrape (about 7,600 pages, roughly an hour or more, in the background).
- [x] `timeline.py`: style sliders plus missing-data fallbacks; tests.
- [x] `timeline.py`: 20-second window state machine (circle, probe, pressure, circle off,
      feint, trap, exchange, clinch) with movement keyframes; window tests.
- [x] `static/fight.js`: real-time 1x, planted steps with bounce, cage limits, height/stance,
      style tags; remove the ticker, round jumps and corners; add a Replay button.
- [x] `model.py`: new difference features; compare log-loss on the same split, keep only if better.
- [x] Check a KO, a submission and a decision in the browser; add a review section.

Untouched: `elo.py`, `simulate.py`.

## Review
- **Data source changed.** ufcstats changed its anti-bot check, and working around it is off-limits,
  so the richer stats now come from the public Greco1899/scrape_ufc_stats CSVs (GPL-3.0). They are
  downloaded into `data/`, listed in `.gitignore`, and the download command is in the README.
  `scraper.py` is unchanged. Instead of adding columns to fights.csv, a new `styles.py` reads those
  CSVs directly. Every fight in fights.csv matches, and 1,866 of 1,879 fighters have a profile.
- `styles.py`: 7 style sliders (percentile ranks from 0 to 1), per-second rates, height, reach,
  stance and up to 3 style tags. Missing data falls back to weight-class averages or 0.5.
- `timeline.py`: simulates only the final 20 s, beat by beat (0.4 s ticks), using a per-fighter
  state machine (circle, probe, pressure, circle off, feint, trap, clinch). Strike and takedown
  attempts follow real rates. KO: the winner closes the distance in the last 3.5 s. Submission:
  the window starts standing, then a takedown at 5 s, a submission attempt and the tap.
- `static/fight.js`: plays in real time at 1x (speeds 0.25x, 0.5x, 1x). Feet are planted and step
  one at a time, knees use two-bone IK, fighters bounce at 2.2 Hz, and there's a clinch pose. Height
  scales each figure and southpaws are mirrored. Style tags show in the HUD. The ticker, round jumps
  and corners are removed, and a Replay button is added. The KO ragdoll is softer and now stays
  inside the cage.
- `model.py`: adds 8 features (output, accuracy, takedown attempts, control share, clinch and
  ground share, reach and height differences). On the same chronological split, log-loss improved
  from 0.718 to 0.701 and accuracy from 0.543 to 0.558, so they are kept. The model cache also
  refreshes now when `model.py` changes.
- Tests: 10 pass across `test_timeline.py` (window shape) and `test_styles.py` (parsing, sliders,
  fallbacks). The scraper-parsing tests became CSV-parsing tests because the scraper no longer
  supplies this data.
- Bug fixed on the way: the viewer could freeze on first load, because the browser's frame
  timestamp can be earlier than the start time, giving a negative time step.
- Browser check: KO (ragdoll stays in the cage, hand raised), submission (takedown, ground,
  tap) and decision (bell, hand raised) all work, with no console errors.

---

# Matchup recommender

Full spec: `.plans/matchup-recommender-spec.md`

## Plan
- [x] `recommender.py`: pair features, similarity, eligible candidates, ranking, "why" text, feedback CSV.
- [x] `test_recommender.py`: unit tests.
- [x] `web.py`: `POST /feedback` and `GET /recommend`.
- [x] `static/fight.js`: thumbs, reset button, 3 cards, click to simulate and autoplay.
- [x] `evaluate_recommender.py`: compare recommendations with random picks.
- [x] `docs/recommender.md`: explain every design choice.
- [x] Add `data/feedback.csv` to `.gitignore`; check in the browser; add a review section.

## Review
- `recommender.py`: pair features (mean and gap of the 7 style sliders), nearest-likes taste with a
  near-copy dislike penalty, 644 eligible fighters and 19,038 unfought same-division matchups, ranking
  70% style plus 10% each odds closeness, star power and finish likelihood; feedback saved to
  `data/feedback.csv` (gitignored).
- `web.py`: `GET /recommend` and `POST /feedback` (JSON only, inputs validated).
- `static/fight.js`: like/dislike toggle, reset, 3 cards; a card click simulates and autoplays.
- `docs/recommender.md`: each design choice, alternatives, limits and interview questions.
- `evaluate_recommender.py` (200 sampled likes), recommended vs random: style similarity 0.878 vs
  0.733, odds closeness 0.916 vs 0.722, star percentile 0.828 vs 0.502. Cost: 245 vs 514 unique
  fighters shown, so highly rated fighters recur. These metrics are what the ranking optimises, so
  they don't show a person will enjoy the picks.
- Tests: 18 pass across the three test files.
- Browser check: like, un-like, dislike, reset, card click with autoplay, and rejection of bad
  requests all work. The test ratings were deleted afterwards.

---

# Realistic fighters, fluid movement, page redesign

Full spec: `.plans/realistic-fighters-spec.md`

## Plan
- [x] Find CC0 character and fight animations; list sources, licences and sizes; get OK to download.
- [x] Prototype: one rigged fighter doing walk, jab and kick. Screenshots, then wait for approval.
- [x] Replace the stick figures: corner gear, height, bulk, mirroring, name labels.
- [x] Drive clips from the timeline with time-warping, crossfades and IK; hand-key missing moves.
- [x] Ragdoll on the skeleton for KOs.
- [x] Octagon, lighting and camera finish moment.
- [x] Page redesign (broadcast style) with UI motion and reduced-motion support.
- [x] Browser checks, tests, review section.

### Prototype checkpoint (waiting for approval)
- Assets: Mesh2Motion (CC0, commit 342da14) model and 33 clips in `static/assets/human/`; Barlow fonts
  in `static/assets/fonts/`; GLTFLoader, BufferGeometryUtils and meshopt_decoder from three.js 0.160.0.
- `static/prototype.html` + `prototype.js` (temporary): two fighters in the new octagon doing walk, jab,
  cross and roundhouse with hit reactions. `web.py` now serves .html, .glb and .ttf files.
- Not confirmed to be motion capture. Rough so far: soft trunk edges, featureless face.

## Review
- `static/fighter.js`: loads the CC0 rigged model, paints trunks and gloves in corner colours, samples
  clips, bends the skeleton to the hand-authored joint poses, and does two-bone IK on arms and legs.
- `static/octagon.js`: canvas mat, chain-link fence, padded rails and corner posts, soft shadows.
- `static/fight.js`: stick figures replaced. Spline movement between timeline frames, planted stepping
  feet, step-in on strikes, IK onto the target at the event time, crossfades, ragdoll driving the body,
  contact flash, name labels, slow motion and push-in at the finish.
- Page: `static/page.css`, tale of the tape, odds bars, Barlow fonts, short UI transitions with a
  reduced-motion fallback. `web.py` adds each fighter's weight class to the timeline (body width).
- `timeline.py` unchanged. 20 tests pass (new `test_web.py`).
- Prototype files and unused clips removed; 9 clips are used.

### Different from the spec
- Footwork uses planted stepping feet under the guard stance, not walk/strafe clips (those slide and
  drop the guard).
- Only some movement comes from clips: guard, jab, cross, hook (lead-hand clip swung wide with IK),
  roundhouse (also used for leg and head kicks), defend, hit reactions, victory, idle. The pack's
  `melee-hook` and `punch-*` clips were dropped (sword-like lunge; different stance).
- Knee, takedown, sprawl, clinch, ground work, submission and tap are the earlier hand-authored poses
  applied to the new body, so they look stiffer than the striking.
- The clips are not confirmed to be motion capture.

### Checked / not checked
- Checked in the browser: KO (hook, ragdoll), submission (takedown, ground, tap), decision, like and
  un-like, autoplay, 375px width, no console errors. The user's saved rating was left unchanged.
- Not verified: 60 fps in live playback (the preview pane throttles frames; posing and drawing a frame
  took about 0.5 ms of script time), and the reduced-motion setting.
