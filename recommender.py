"""Content-based matchup recommender: liked fights -> unfought matchups with a similar clash of styles.

Every design choice here is explained in docs/recommender.md.
"""
import bisect, csv, math, os
from datetime import date, datetime
from itertools import combinations

from elo import compute_ratings
from model import features as model_features
from simulate import METHOD_BUCKETS
from styles import SLIDERS

FEEDBACK_CSV = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "feedback.csv")
FIELDS = ["timestamp", "fighter_a", "fighter_b", "method", "round", "seed", "rating"]

# ranking weights (add up to 1)
W_STYLE, W_COMPETITIVE, W_STARS, W_FINISH = 0.7, 0.1, 0.1, 0.1
NEAREST_LIKES = 2
DISLIKE_THRESHOLD, DISLIKE_PENALTY = 0.7, 0.5
MIN_FIGHTS, ACTIVE_YEARS = 3, 2
SHORTLIST = 200          # candidates the win model is run on
CARDS = 3

# ---------- features and similarity ----------

def pair_features(a, b):
    """Two fighters' sliders -> mean of each slider, then gap of each slider. Order doesn't matter."""
    return [(a[k] + b[k]) / 2 for k in SLIDERS] + [abs(a[k] - b[k]) for k in SLIDERS]

def similarity(x, y):
    """1 = identical, 0 = as far apart as two 0..1 vectors can be."""
    return 1 - math.dist(x, y) / math.sqrt(len(x))

def style_score(candidate, likes, dislikes):
    """Closeness to the nearest liked fights, minus a penalty for near-copies of disliked ones."""
    nearest = sorted((similarity(candidate, v) for v in likes), reverse=True)[:NEAREST_LIKES]
    score = sum(nearest) / len(nearest)
    worst = max((similarity(candidate, v) for v in dislikes), default=0.0)
    score -= DISLIKE_PENALTY * max(0.0, worst - DISLIKE_THRESHOLD)
    return min(1.0, max(0.0, score))

def best_matching_sliders(x, y, count=2):
    """The sliders on which two matchups' mean and gap differ least."""
    n = len(SLIDERS)
    diff = {k: abs(x[i] - y[i]) + abs(x[i + n] - y[i + n]) for i, k in enumerate(SLIDERS)}
    return sorted(SLIDERS, key=diff.get)[:count]

# ---------- feedback file ----------

def fight_key(row):
    return frozenset((row["fighter_a"], row["fighter_b"])), row["method"], int(row["round"])

def load_feedback(path=FEEDBACK_CSV):
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def save_feedback(rows, path=FEEDBACK_CSV):
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)

def rate(fighter_a, fighter_b, method, rnd, seed, rating, path=FEEDBACK_CSV):
    """rating 1 = like, -1 = dislike, 0 = remove. Re-rating the same fight and outcome replaces it."""
    new = {"timestamp": datetime.now().isoformat(timespec="seconds"), "fighter_a": fighter_a,
           "fighter_b": fighter_b, "method": method, "round": rnd, "seed": seed, "rating": rating}
    rows = [r for r in load_feedback(path) if fight_key(r) != fight_key(new)]
    save_feedback(rows + ([new] if rating else []), path)

def current_rating(fighter_a, fighter_b, method, rnd, path=FEEDBACK_CSV):
    key = fight_key({"fighter_a": fighter_a, "fighter_b": fighter_b, "method": method, "round": rnd})
    return next((int(r["rating"]) for r in load_feedback(path) if fight_key(r) == key), 0)

def reset(path=FEEDBACK_CSV):
    save_feedback([], path)

# ---------- recommender ----------

def years_before(day, years):
    return day.replace(year=day.year - years, day=min(day.day, 28))

class Recommender:
    def __init__(self, fights, styles, model, state):
        self.styles, self.model, self.state = styles, model, state
        self.fought = {frozenset((f["fighter_a"], f["fighter_b"])) for f in fights}

        count, latest, self.methods = {}, {}, {}
        for fight in sorted(fights, key=lambda f: f["date"]):
            weight = fight["weight_class"]
            for name in (fight["fighter_a"], fight["fighter_b"]):
                count[name] = count.get(name, 0) + 1
                if weight not in ("Catch Weight", "Open Weight"):
                    latest[name] = (weight, date.fromisoformat(fight["date"]))
                method = METHOD_BUCKETS.get(fight["method"])
                if method:
                    self.methods.setdefault(name, []).append(method)

        cutoff = years_before(max(date.fromisoformat(f["date"]) for f in fights), ACTIVE_YEARS)
        self.division = {n: weight for n, (weight, last) in latest.items()
                         if count[n] >= MIN_FIGHTS and last >= cutoff
                         and styles[n]["rates"] and n in state}

        self.peak = {n: r[2] for n, r in compute_ratings().items()}
        self.sorted_peaks = sorted(self.peak[n] for n in self.division)

        by_division = {}
        for name, weight in sorted(self.division.items()):
            by_division.setdefault(weight, []).append(name)
        self.candidates = [(a, b, self.features(a, b))
                           for names in by_division.values() for a, b in combinations(names, 2)
                           if frozenset((a, b)) not in self.fought]

    def features(self, a, b):
        return pair_features(self.styles[a]["sliders"], self.styles[b]["sliders"])

    def stars(self, a, b):
        """Where the pair's average peak Elo falls among eligible fighters (0..1)."""
        average = (self.peak[a] + self.peak[b]) / 2
        return bisect.bisect_left(self.sorted_peaks, average) / len(self.sorted_peaks)

    def finish(self, a, b, method):
        """Share of the two fighters' past bouts that ended by `method`."""
        past = self.methods.get(a, []) + self.methods.get(b, [])
        return past.count(method) / len(past) if past else 0.0

    def win_probabilities(self, pairs):
        """P(first fighter wins) for each pair, averaged over both orders like model.predict, in one batch."""
        rows = [model_features(self.state[a], self.state[b]) for a, b in pairs]
        rows += [model_features(self.state[b], self.state[a]) for a, b in pairs]
        probs = self.model.predict_proba(rows)[:, 1]
        return [float(0.5 * (probs[i] + 1 - probs[i + len(pairs)])) for i in range(len(pairs))]

    def recommend(self, feedback, n=CARDS):
        known = [r for r in feedback if r["fighter_a"] in self.styles and r["fighter_b"] in self.styles]
        liked = [(r, self.features(r["fighter_a"], r["fighter_b"])) for r in known if int(r["rating"]) > 0]
        if not liked:
            return []
        likes = [v for _, v in liked]
        dislikes = [self.features(r["fighter_a"], r["fighter_b"]) for r in known if int(r["rating"]) < 0]
        rated = {frozenset((r["fighter_a"], r["fighter_b"])) for r in known}

        scored = []
        for a, b, vec in self.candidates:
            if frozenset((a, b)) in rated:
                continue
            row, anchor = max(liked, key=lambda item: similarity(vec, item[1]))
            cheap = (W_STYLE * style_score(vec, likes, dislikes) + W_STARS * self.stars(a, b)
                     + W_FINISH * self.finish(a, b, row["method"]))
            scored.append((cheap, a, b, vec, row, anchor))
        scored.sort(key=lambda s: s[:3], reverse=True)
        shortlist = scored[:SHORTLIST]
        if not shortlist:
            return []

        probs = self.win_probabilities([(s[1], s[2]) for s in shortlist])
        ranked = sorted(((s[0] + W_COMPETITIVE * (1 - 2 * abs(p - 0.5)), p, s) for s, p in zip(shortlist, probs)),
                        key=lambda r: r[0], reverse=True)

        picks, used = [], set()
        for score, p, (_, a, b, vec, row, anchor) in ranked:
            if a in used or b in used:
                continue
            used |= {a, b}
            first, second = best_matching_sliders(vec, anchor)
            winner, prob = (a, p) if p >= 0.5 else (b, 1 - p)
            picks.append({
                "fighter_a": a, "fighter_b": b, "division": self.division[a], "score": round(score, 3),
                "winner": winner, "probability": round(prob, 3),
                "tags_a": self.styles[a]["tags"], "tags_b": self.styles[b]["tags"],
                "why": f"Like {row['fighter_a']} vs {row['fighter_b']}: similar {first} and {second}.",
            })
            if len(picks) == n:
                break
        return picks
