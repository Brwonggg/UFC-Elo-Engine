# Realistic Fighters, Fluid Movement and Page Redesign

Replace the stick figures with rigged human fighters, drive them with motion capture so movement is
fluid, and redesign the whole page as a fight-night broadcast.

## 0. Checkpoint first
Before the full build: one fighter model in the existing octagon doing **walk, jab and kick**,
screenshots shown to the user, and work continues **only if approved**.

## 1. Assets
- **Public domain (CC0 or equivalent) only**, so they can be committed to the public repo: one rigged,
  skinned human character and fight-relevant animation clips (candidates: CC0 character/animation
  packs and the CMU motion capture library).
- **Not yet verified.** First task: find them, read each licence, and list file names, sources and
  sizes. **Nothing is downloaded without the user's approval.**
- Pinned copies go in `static/assets/` with licence texts. `GLTFLoader` (from the same three.js
  0.160.0 release) is vendored in `static/vendor/`.
- If no suitable set exists, stop and report before substituting anything.

## 2. Fighters
- One shared model. Told apart by **red/blue trunks and gloves**, **height** from the profile, **bulk**
  from weight class, **southpaw mirroring**, and a name label above each.
- No skin/hair randomisation and no likenesses of the real people.
- **Joint spheres and stick bones are removed** (no overlay toggle).
- Clean athletic presentation: no blood or injury detail; impact shown by body reaction and a small flash.

## 3. Motion
- **Mocap clips** for stance, bounce, steps, circling, strikes, reactions, walking and celebration
  wherever a clip exists.
- **Missing moves** (likely leg kick, sprawl, takedown, ground strikes, choke, tap) are hand-keyed
  on the rig.
- **The timeline wins.** `timeline.py` still decides positions, timing and outcome. Clips are
  time-warped so contact lands on the event time; **IK** puts fist or shin on the target and keeps
  planted feet locked.
- Fluidity: short crossfades between clips (about 0.15–0.25 s) with no pops, hips leading strikes,
  anticipation before and follow-through after, and weight shift on steps.
- **KO:** the physics ragdoll drives the model's bones from the exact pose at impact, still recorded
  once so scrubbing is exact.
- `timeline.py` should not need changes. If it does, existing tests must still pass.

## 4. Scene and camera
- Better octagon: chain-link fence, padded red/blue posts, canvas mat, overhead lights with soft
  shadows. Dark empty surround; **no crowd**.
- Camera: damped follow as now, plus a gentle push-in and brief slow motion at the finish. Skipped if
  the user has dragged the camera or prefers reduced motion. The clock stays truthful.

## 5. Page redesign: fight-night broadcast
### Tokens
| Name | Value | Use |
|---|---|---|
| arena | `#101828` | page background |
| apron | `#1B2538` | raised surfaces |
| canvas | `#D9D4C7` | mat |
| chalk | `#F4F6F8` | text |
| steel | `#98A2B3` | secondary text |
| red corner / blue corner | `#D72638` / `#1565D8` | fighters only: no other accent |

Text contrast is checked to 4.5:1; corner colours get lighter text variants where needed.

### Type
A condensed face for names and the clock, a plain sans for tables and body (open-licence fonts,
vendored, **download needs approval**; fallback is system condensed fonts). Tabular numbers for the
clock, odds and counters. Sentence case.

### Layout
```
 UFC fight simulator
 [ Red corner input ]   vs   [ Blue corner input ]   [Simulate]
 ┌ RED NAME            tale of the tape            BLUE NAME ┐
 │ height · reach · stance · style tags, mirrored per corner │
 └───────────────────────────────────────────────────────────┘
 Outcomes: one row each, probability as a bar in the winner's corner colour, Play
 ┌ 3D octagon (widest element) · clock top-left · counters bottom ┐
 └ scrub bar · play/pause · speeds · replay ─ like / dislike / reset ┘
 Recommended matchups (3)
```
The one memorable element is the **corner-split tale of the tape**, built from real profile data.
Everything else stays quiet. It collapses to one column on phones.

### UI motion (animate + better-ui)
- Buttons: press `scale(0.96)`, 150ms `ease-out`; never on disabled buttons.
- Viewer appearing: opacity and 8px rise, 200ms `cubic-bezier(0.23, 1, 0.32, 1)`.
- Recommendation cards (occasional): opacity + 12px rise, 300ms `ease-out`, 80ms stagger.
- Play/pause icon cross-fade 300ms `cubic-bezier(0.2, 0, 0, 1)`.
- Scrubbing, speed buttons and table hover: instant or ≤150ms colour only.
- Name only the animated properties; hover styles behind `(hover: hover)`; under reduced motion,
  fades only.
- Visible keyboard focus; like/dislike state shown by fill and label, not motion alone.

## 6. Performance and tests
- 60 fps on the user's Mac; phones usable but not tuned.
- Existing Python tests keep passing; the new profile fields shown on the page get a test.
- Browser check: KO, submission, decision, scrubbing back through each, ratings and cards, narrow
  width, reduced motion, console errors, frame rate.

## 7. Out of scope
Photoreal likenesses, crowd or arena, broadcast camera cuts, skin/hair variation, phone
optimisation, changes to the model or recommender logic.

## 8. Risks
- Free clips may have little MMA content, so grappling will look less natural than striking.
- Retargeting clips onto a different skeleton and correcting with IK is the hardest part; the
  checkpoint exists to catch a poor result early.
