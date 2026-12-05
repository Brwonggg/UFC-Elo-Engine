# Matchup Recommender Spec

After watching a simulated fight, the user rates it. A thumbs up recommends other matchups with
a similar **stylistic matchup**. It is content-based: there is only one user, so there is no
data for collaborative filtering.

**Authorship:** Claude builds all of it, including the core logic, and explains each design
choice in writing (section 9) so it can be defended or rewritten. This is a deliberate change from
the README note that the recommendation core should be self-written.

## 1. User flow
1. Play a fight from the results table (existing).
2. Thumbs up / thumbs down buttons sit under the replay. Clicking the active thumb again removes
   the rating.
3. With at least one like, **3 recommendation cards** show under the replay.
4. Clicking a card fills the fighter boxes, runs the simulation and autoplays its most likely outcome.
5. **Reset my taste** clears all ratings.

With no likes yet, no cards are shown.

## 2. What is stored
`data/feedback.csv` (gitignored): `timestamp, fighter_a, fighter_b, method, round, seed, rating`
(`+1` / `-1`). One row per matchup and watched outcome; re-rating replaces it, un-rating deletes it.

## 3. Matchup features
From the 7 sliders in `styles.py` (volume, accuracy, pressure, counter, clinch, kicking, wrestling),
for a pair (A, B):
- the **mean** of each slider: (a + b) / 2
- the **gap** of each slider: |a − b|

14 numbers in 0..1. Order of the fighters doesn't matter. The mean says what kind of fight it is;
the gap says whether it's a clash of styles or a mirror match.

Similarity = 1 − (Euclidean distance / √14), so 1 is identical and 0 is as far apart as possible.

## 4. Taste: nearest liked fights
For a candidate c:
- `like` = mean similarity to its 2 closest liked matchups (1 if only one like)
- `dislike` = similarity to its closest disliked matchup
- `style = like − 0.5 × max(0, dislike − 0.7)`, clipped to 0..1 (only near-copies of a disliked
  fight are penalised)

## 5. Candidates
- Pairs **within one weight class** that have **never fought** in `fights.csv`.
- Both fighters have **3+ fights** and fought within **2 years of the newest date in `fights.csv`**.
- A fighter's division is that of their latest bout. Catch-weight and open-weight are skipped.
- Fighters need detailed stats (no all-0.5 placeholder styles).
- Suggestions can come from **any division**, whatever division the liked fight was in.
- Matchups already rated are excluded.

## 6. Ranking
`score = 0.7 × style + 0.1 × competitiveness + 0.1 × stars + 0.1 × finish`

| Term | Definition (0..1) |
|---|---|
| competitiveness | 1 − 2 × \|p − 0.5\|, with p from `model.predict` |
| stars | percentile of the pair's average peak Elo among eligible fighters |
| finish | share of the two fighters' past bouts ending by the method of the liked fight closest to c |

The weights are constants in one place.

**Speed:** rank all candidates on style, stars and finish (cheap), then run the model only on the
best 200 to add competitiveness and re-rank.

**Variety:** pick the 3 greedily; no fighter appears twice across the cards.

## 7. Card contents
Both names, division, win probability, style tags, and a one-line "why" naming the closest liked
fight and the two sliders that match best, for example:
"Like Makhachev vs Topuria: similar pressure and wrestling."

## 8. Code
- New `recommender.py`: features, similarity, candidates, ranking, "why" text, feedback read/write.
- `web.py`: `POST /feedback` (rate, un-rate, reset) and `GET /recommend`. Inputs are validated
  against known fighters and methods. The server stays on 127.0.0.1.
- `static/fight.js`: thumbs, reset, cards, card click.
- `.gitignore`: add `data/feedback.csv`.
- No new dependencies.

## 9. Explanation document
`docs/recommender.md`: each choice (content-based, mean/gap features, distance, nearest likes,
dislike threshold, weights, eligibility, variety), why it was made, the alternative, and likely
interview questions.

## 10. Evaluation
- **Unit tests** (`test_recommender.py`): feature symmetry and range; self-similarity is 1; liking a
  wrestler-heavy matchup yields suggestions with higher wrestling than average; dislikes push
  near-copies down; no rematches, ineligible fighters or repeated fighters; feedback toggle and reset.
- **Offline report** (`evaluate_recommender.py`): over sampled single likes, compare the 3
  recommendations with 3 random eligible matchups on similarity, win-probability closeness, and
  variety (unique fighters and divisions across all runs).
- These are sanity checks. They can't show that a person will enjoy the suggestions.

## 11. Out of scope
Collaborative filtering, user accounts, implicit signals (replays, watch time), cross-division
matchups, live weight sliders.
