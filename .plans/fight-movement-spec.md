# Fight Movement & Pacing Spec

Make the 3D replay look like a real fight. Right now the fighters stand still and trade strikes
non-stop at 10x speed. After this change they circle, manage range, cut off the cage, feint and
set traps, in a slower real-time rhythm. Each fighter's habits are estimated from their scraped
ufcstats data.

**What the data can and can't tell us:** ufcstats has no positional or footwork data. Movement is
inferred from each fighter's style, computed from the richer per-fight stats added in section 1.
These are estimates, not recorded movement.

## 1. Data (scraper)
A full re-scrape that can be resumed. It fetches every fight's detail page (about 6,000) and every
fighter's profile page (about 1,600) through the existing proof-of-work `fetch()`. It saves
progress so an interrupted run continues where it stopped, and waits politely between requests.

### New columns in `data/fights.csv` (per fighter, `_a` / `_b`)
| Column | Meaning |
|---|---|
| `sig_att`, `sig_land` | significant strikes attempted / landed |
| `head_land`, `body_land`, `leg_land` | landed by target |
| `dist_land`, `clinch_land`, `ground_land` | landed by position |
| `td_att` | takedown attempts (`td` stays as landed) |
| `ctrl` | control time in seconds |

Existing columns are unchanged, so `elo.py`, `model.py` and `simulate.py` keep working.

### New `data/fighters.csv`
`fighter, height_cm, reach_cm, stance`

### Missing data
- Missing reach or height: use the weight-class average.
- Missing stance: orthodox.
- A fight with no detail page: leave its new columns blank. Style uses that fighter's other fights,
  or the division average if there are none.

## 2. Style sliders (`timeline.py`)
Each fighter gets values from 0 to 1. Most are percentiles across all fighters, computed over
their fights:

| Slider | From |
|---|---|
| volume | significant strikes attempted per minute |
| accuracy | `sig_land / sig_att` |
| pressure | the fighter's share of total strike + takedown attempts in their fights (the aggressor proxy) |
| counter | high accuracy with a low output share |
| clinch | the clinch share of landed strikes |
| kicking | the body + leg share of landed strikes |
| wrestling | takedown attempts per 15 min, plus control time share |

**Style tags in the HUD** (up to 3 per fighter, from the top sliders): for example
"Pressure · High volume · Kicker", or "Counter · Wrestler".

**Profiles:** height scales the stick figure, reach sets striking range, and southpaws are drawn
mirrored.

## 3. The window (`timeline.py`)
- Python simulates only the **last 20 seconds before the finish**: the KO, the tap, or the final
  bell for a decision. It is followed by about **8 s of aftermath** (ragdoll collapse, tap
  hold, or bell and hand raised).
- **1x is real time.** The speed presets are **0.25x, 0.5x and 1x**.
- **Density stays true to the data:** strike attempts and takedown attempts in the window follow
  each fighter's real per-second rates. Most of the window is movement, feints and probing.
- **Submission window:** always starts standing, then the winner's takedown, ground work and the tap.

### Behaviour model (seeded state machine, one beat at a time)
Each fighter cycles through phases whose length and choice depend on their sliders:

| Phase | What happens |
|---|---|
| `circle` | lateral steps around the opponent at range |
| `probe` | small step in, jab or feint, step out |
| `pressure` | walks forward, cutting off the cage toward the fence |
| `circle_off` | the fighter near the fence steps sideways along it |
| `feint` | hand, shoulder or level-change (fake takedown) feint; the opponent may flinch |
| `trap` | feint or step back to draw the opponent in, then counter as they commit |
| `exchange` | 1–3 strike combination, then both reset to range |
| `clinch` | tie-up against the fence (if clinch slider is high) |

- Feint and trap rates are estimated from style: higher for low-accuracy, high-attempt fighters
  (feints) and high-counter fighters (traps). They are documented as estimates.
- Output adds **movement keyframes** (position targets and step timing for each fighter) and
  **feint/trap events** next to the strikes. The browser only plays them.

## 4. Animation (`static/fight.js`)
- **Planted footwork:** each step is a discrete foot move with weight shift and a light rhythmic
  bounce. Feet don't slide.
- **Rhythm:** phases have beats. Fighters bounce in stance at a steady tempo, then burst in
  exchanges and reset to range. There's a visible lull between exchanges.
- **The cage matters:** positions are confined inside the octagon. Pressure drives the opponent
  toward the fence, and circling off follows the fence.
- Figures are scaled by height, and southpaws are mirrored.
- **Removed:** the event ticker, the round jump buttons, corners and between-round walks, and the intro.
- **Kept:** play/pause, the scrub bar over the window plus the aftermath, a **Replay** button that
  restarts the window, the orbit and follow camera, and the KO ragdoll (recorded and replayed).
- **HUD:** a clock showing round and time in the real fight (e.g. "R3 4:40"), counters for the
  20-second window only (strikes, takedowns, knockdowns, sub attempts), and style tags under each name.

## 5. Model (`model.py`)
- Add features from the new stats, as differences between the two fighters' pre-fight
  running averages: accuracy, output, position shares, takedown attempts and control time, and
  reach/height differences.
- Compare against the current features on the **same chronological 80/20 split**. Keep the new
  features **only if validation log-loss improves**, and report both results.

## 6. Tests (unittest, no network)
- **Window shape:** about 20 s plus aftermath; it ends in the requested winner, method and round;
  events are in time order and inside the window; the same seed gives the same window; a
  submission window starts standing.
- **Style sliders:** values stay within 0–1. Two known fighters with contrasting styles land on
  opposite ends of the relevant slider (e.g. a known wrestler scores high on wrestling). Missing
  data falls back to defaults without errors.
- **Scraper parsing:** saved sample HTML of one fight-detail page and one fighter page (fixtures
  in `tests/fixtures/`) parses into the expected fields.

## 7. Out of scope
- Real footwork from video (pose estimation).
- Round-by-round or whole-fight playback (only the final 20 seconds is shown).
