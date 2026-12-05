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
