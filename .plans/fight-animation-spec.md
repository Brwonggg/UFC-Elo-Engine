# Fight Animation Spec

An animated 3D replay of one simulated fight, shown on the existing simulator page
(`web.py`, http://127.0.0.1:8000). Fighters are stick figures whose joints are marked
with coloured spheres, like pose-tracking overlays used to analyse tennis form.

## 1. User flow
1. Enter two fighters and click **Simulate** (unchanged).
2. Each row in the results table gets a **Play** button.
3. Clicking Play asks the server for a fight timeline that ends with that row's
   winner, method and round, then opens the 3D viewer **below the results table**.
4. The fight plays with the controls in section 6.

## 2. Which fight is shown
- The fight matches the row the user clicks (winner, method, round).
- Each timeline has a **seed**. The same seed and row always give the identical fight.
  The seed is shown in the viewer and included in the JSON request, so a fight can be replayed.

## 3. Timeline generation (Python)
New module `timeline.py`, served by a new JSON endpoint in `web.py`:

`GET /timeline?f1=&f2=&winner=&method=&round=&seed=` → JSON

Python generates the whole script; the browser only plays it.

### Inputs
- The requested winner, method and round.
- Per-fighter averages from `fights.csv`, using the same replay `model.py` uses for its stats:
  strikes (`str`), takedowns (`td`), knockdowns (`kd`) and submission attempts (`sub`) per fight.

### Rules
- **Round length:** 5:00 of fight time per round.
- **Finish time:** for KO/TKO and Submission, take a real finish time from `fights.csv`,
  sampled from bouts with the same method and round in either fighter's history (the same
  pool `simulate.py` uses). If there is none, use any time from that method and round.
  Decisions go the full distance.
- **Event rates:** each fighter's actions in a round are drawn from their per-fight
  averages, scaled to round length, so wrestlers shoot more and strikers throw more.
- **Misses:** about one missed strike per landed strike. The HUD counts landed strikes only,
  matching the data.
- **Forced ending:** the last event is always the requested finish:
  - KO/TKO: the winner lands the finishing strike, which triggers the ragdoll.
  - Submission: takedown → ground control → submission pose → tap.
  - Decision: full rounds, then the bell and the winner's hand raised.
- **Between rounds:** the bell, both fighters walk to their corners, a short pause, then the next round.

### Output (shape)
```json
{
  "seed": 1234,
  "fighters": {"red": "Islam Makhachev", "blue": "Ilia Topuria"},
  "winner": "Islam Makhachev", "method": "KO/TKO", "round": 1,
  "finish_time": 211,
  "events": [
    {"t": 12.4, "round": 1, "actor": "red", "type": "jab", "landed": true},
    {"t": 40.0, "round": 1, "actor": "blue", "type": "takedown", "landed": false},
    {"t": 211.0, "round": 1, "actor": "red", "type": "finish_ko"}
  ]
}
```
`t` is fight time in seconds from the start of the round.
Event types: jab, cross, hook, kick, knee, takedown, sprawl, ground_strike, sub_attempt,
knockdown, finish_ko, finish_sub, bell, corner, decision.

## 4. Rendering (browser)
- **three.js**, 3D, with an orbit camera.
- **Octagon only:** an eight-sided mat and fence, with no arena or crowd. The background is plain.
- **Stick figures:** both the same size (there is no height or reach data). Lines for the bones,
  and spheres at the head, neck/chest, shoulders, elbows, fists, hips, knees and feet.
- **Colours:** Fighter 1 is the red corner (all joints red) and Fighter 2 is the blue corner (all joints blue).
- **Camera:** follows the midpoint between the fighters by default. Dragging orbits the camera,
  and double-clicking returns to follow mode.

## 5. Motion
- **During the fight:** keyframed poses (stance, jab, cross, hook, kick, knee, sprawl,
  takedown, top control, guard, generic choke/armbar, tap, corner walk, hand raised),
  blended over time, with simple IK so strikes reach the opponent.
- **Grappling:** a few simple ground positions only: takedown, top control, guard and a generic submission.
- **KO finish:** at the knockout, the loser becomes a **cannon-es ragdoll** and collapses
  onto the mat.
- **Recording:** the ragdoll runs once when the fight loads. Each frame's joint positions are
  recorded, and playback and scrubbing read the recording, so it is identical every time.

## 6. Playback controls
- Play / pause.
- Speed presets: **0.25x, 0.5x, 1x, 2x, 4x**.
- At 1x a 5-minute round plays in about **30 seconds** (compressed time).
- A scrub bar for jumping to any moment.
- Buttons to jump to each round and to the finish.

## 7. HUD
- The round number and round clock (in fight time).
- Live counters for each fighter: landed strikes, takedowns, knockdowns and sub attempts.
- An event ticker, for example "R2 1:14 — Topuria lands a left hook".

## 8. Libraries
- three.js and cannon-es, pinned versions **vendored in `static/`**, so the page works offline.
- `web.py` serves files from `static/` in addition to the page and the JSON endpoint.

## 9. Testing
- Python unit tests for `timeline.py`. For many seeds and outcomes, each timeline:
  - ends with the requested winner, method and round
  - keeps every event inside its round (0–300 s) and in time order
  - gives the same output for the same seed
- The browser check: play a KO, a submission and a decision; try every speed preset,
  scrubbing (including back past a KO) and the jump buttons.

## 10. Out of scope
- Real height and reach (this would need scraper changes).
- Detailed grappling (mount, back control, specific submissions).
- Outcomes that come out of a physics simulation. The result always matches the Monte Carlo row clicked.
