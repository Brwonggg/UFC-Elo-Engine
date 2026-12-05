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
