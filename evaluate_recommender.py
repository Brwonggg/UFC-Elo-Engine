"""Offline sanity report: recommendations vs random eligible matchups, for sampled single likes.

This shows the recommender behaves as designed. It can't show that a person will enjoy the picks.
"""
import random

from model import load_model
from recommender import CARDS, Recommender, similarity
from simulate import load_fights
from styles import build_styles

TRIALS = 200

def main(seed=0):
    rng = random.Random(seed)
    fights = load_fights()
    styles = build_styles(fights)
    model, state = load_model()
    engine = Recommender(fights, styles, model, state)
    # liked fights are sampled from real bouts between eligible fighters
    pool = [f for f in fights if f["fighter_a"] in engine.division and f["fighter_b"] in engine.division]

    results = {name: {"similarity": [], "closeness": [], "stars": [], "fighters": set(), "divisions": set()}
               for name in ("recommended", "random")}
    for fight in rng.sample(pool, TRIALS):
        liked = engine.features(fight["fighter_a"], fight["fighter_b"])
        feedback = [{"fighter_a": fight["fighter_a"], "fighter_b": fight["fighter_b"],
                     "method": "Decision", "round": 3, "rating": 1}]
        groups = {"recommended": [(p["fighter_a"], p["fighter_b"]) for p in engine.recommend(feedback)],
                  "random": [c[:2] for c in rng.sample(engine.candidates, CARDS)]}
        for name, pairs in groups.items():
            r = results[name]
            for (a, b), p in zip(pairs, engine.win_probabilities(pairs)):
                r["similarity"].append(similarity(liked, engine.features(a, b)))
                r["closeness"].append(1 - 2 * abs(p - 0.5))
                r["stars"].append(engine.stars(a, b))
                r["fighters"] |= {a, b}
                r["divisions"].add(engine.division[a])

    mean = lambda v: sum(v) / len(v)
    print(f"{TRIALS} sampled likes, {CARDS} picks each; {len(engine.division)} eligible fighters, "
          f"{len(engine.candidates)} candidate matchups\n")
    print(f"{'':<34}{'recommended':>12}{'random':>10}")
    for label, key in (("style similarity to liked fight", "similarity"),
                       ("closeness of odds (1 = 50/50)", "closeness"), ("star percentile", "stars")):
        print(f"{label:<34}{mean(results['recommended'][key]):>12.3f}{mean(results['random'][key]):>10.3f}")
    for label, key in (("unique fighters shown", "fighters"), ("divisions shown", "divisions")):
        print(f"{label:<34}{len(results['recommended'][key]):>12}{len(results['random'][key]):>10}")

if __name__ == "__main__":
    main()
