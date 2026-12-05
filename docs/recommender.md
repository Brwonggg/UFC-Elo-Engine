# How the matchup recommender works, and why

Code: `recommender.py`. Report: `python3 evaluate_recommender.py`. Tests: `test_recommender.py`.

## The pipeline
1. You like or dislike a watched fight; it is saved in `data/feedback.csv`.
2. Every eligible, never-fought matchup is turned into 14 numbers describing its clash of styles.
3. Each is scored on closeness to your liked fights, plus three smaller terms.
4. The best 3 with no repeated fighter are shown.

## Design choices

| Choice | Why | Alternative and its cost |
|---|---|---|
| **Content-based** | One user, so there is nothing to collaborate with. Works from the first like. | Collaborative filtering needs many users' ratings. |
| **Pair features: mean and gap of 7 sliders** | Swapping the fighters gives the same vector. Mean says what kind of fight; gap says clash or mirror. | Concatenating A and B depends on order. Mean alone can't tell two 0.5s from a 0 and a 1. |
| **Percentile sliders** (from `styles.py`) | All on the same 0..1 scale, so no one stat dominates distance. | Raw rates need scaling and are skewed by outliers. |
| **Similarity = 1 − Euclidean distance / √14** | Level matters: low-volume and high-volume pairs are different fights. | Cosine similarity compares direction only, so a quiet and a busy fight with the same shape look identical. |
| **Taste = mean of the 2 nearest likes** | Liking both brawls and grappling keeps two separate tastes. | One averaged profile (Rocchio) lands between them, matching neither. |
| **Dislikes penalise only above 0.7 similarity** | A dislike should rule out near-copies, not half the space. | Subtracting all dislike similarity punishes almost everything. |
| **Weights 0.7 / 0.1 / 0.1 / 0.1** | Style is what was asked for; the others break ties towards watchable fights. | Equal weights drift to popular, close fights regardless of style. |
| **Eligibility: 3+ fights, active in 2 years of the newest data** | Fewer fights gives noisy sliders; retired fighters can't be matched. | Including everyone adds one-fight styles. |
| **Same division, never fought** | Believable bookings, not reruns. | Cross-division pairs are fantasy fights the win model never trained on. |
| **Run the win model on the best 200 only** | The other terms are cheap; the model is the slow part. A fight outside the top 200 could in theory be lifted by close odds; this is the trade-off. | Scoring all ~19,000 pairs on every rating. |
| **No fighter on two cards** | Otherwise one well-matched fighter fills all three. | Maximal marginal relevance also penalises similar *styles*; more complex. |

## The thresholds are judgement calls
2 neighbours, 0.7, 0.5, the four weights, 3 fights, 2 years and 200 were chosen by reasoning, not
fitted. With no outcome data there is nothing to fit them against. Change the constants at the top
of `recommender.py` and rerun the report to see the effect.

## Evaluation and its limits
Over 200 sampled likes (3 picks each), at the time of writing:

| | recommended | random |
|---|---|---|
| style similarity to the liked fight | 0.878 | 0.733 |
| closeness of odds (1 = 50/50) | 0.916 | 0.722 |
| star percentile | 0.828 | 0.502 |
| unique fighters shown | 245 | 514 |

- The first three are **expected**: the ranking optimises them. They show the code does what it
  was designed to do, not that the picks are good.
- **Fewer unique fighters** is the cost: highly rated fighters keep appearing (popularity bias from
  the star term). Lower `W_STARS` to reduce it.
- A real test needs users: the share of recommended fights that get liked, compared with random picks.
- Style sliders are themselves estimates from strike and grappling stats.

## Likely interview questions
- **Why not collaborative filtering?** No user-item matrix. With many users, matrix factorisation
  over `feedback.csv` plus a user id could be blended in.
- **What is the cold-start behaviour?** Nothing is shown until one like.
- **How would you learn the weights?** With enough ratings, logistic regression predicting like or
  dislike from the four terms.
- **What's wrong with this evaluation?** It is circular for the optimised metrics and has no ground truth.
- **Filter bubble?** Nearest-neighbour taste keeps showing more of the same; an occasional
  exploratory pick would help.
