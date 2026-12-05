import os, tempfile, unittest
from datetime import date

import recommender as rec
from model import load_model
from simulate import load_fights
from styles import SLIDERS, build_styles

FIGHTS = load_fights()
STYLES = build_styles(FIGHTS)
MODEL, STATE = load_model()
R = rec.Recommender(FIGHTS, STYLES, MODEL, STATE)
WRESTLERS = ("Khabib Nurmagomedov", "Kamaru Usman")

def row(a, b, rating=1, method="Decision", rnd=3):
    return {"fighter_a": a, "fighter_b": b, "method": method, "round": rnd, "rating": rating}

def mean_wrestling(picks):
    values = [STYLES[p[k]]["sliders"]["wrestling"] for p in picks for k in ("fighter_a", "fighter_b")]
    return sum(values) / len(values)

class FeatureTest(unittest.TestCase):
    def test_symmetric_and_in_range(self):
        a, b = (STYLES[n]["sliders"] for n in WRESTLERS)
        vec = rec.pair_features(a, b)
        self.assertEqual(vec, rec.pair_features(b, a))
        self.assertEqual(len(vec), 2 * len(SLIDERS))
        self.assertTrue(all(0 <= v <= 1 for v in vec))

    def test_similarity_bounds(self):
        self.assertEqual(rec.similarity([0.3] * 14, [0.3] * 14), 1)
        self.assertAlmostEqual(rec.similarity([0] * 14, [1] * 14), 0)

    def test_dislike_only_penalises_near_copies(self):
        candidate = [0.5] * 14
        self.assertEqual(rec.style_score(candidate, [candidate], []), 1)
        self.assertLess(rec.style_score(candidate, [candidate], [candidate]), 1)
        self.assertEqual(rec.style_score(candidate, [candidate], [[1.0] * 14]), 1)

class RecommendTest(unittest.TestCase):
    def test_nothing_without_a_like(self):
        self.assertEqual(R.recommend([]), [])
        self.assertEqual(R.recommend([row(*WRESTLERS, rating=-1)]), [])

    def test_picks_are_eligible_unfought_and_varied(self):
        picks = R.recommend([row(*WRESTLERS)])
        self.assertEqual(len(picks), rec.CARDS)
        names = [p[k] for p in picks for k in ("fighter_a", "fighter_b")]
        self.assertEqual(len(names), len(set(names)))
        newest = max(date.fromisoformat(f["date"]) for f in FIGHTS)
        for p in picks:
            a, b = p["fighter_a"], p["fighter_b"]
            self.assertNotIn(frozenset((a, b)), R.fought)
            self.assertEqual(R.division[a], R.division[b])
            for name in (a, b):
                mine = [f for f in FIGHTS if name in (f["fighter_a"], f["fighter_b"])]
                self.assertGreaterEqual(len(mine), rec.MIN_FIGHTS)
                last = max(date.fromisoformat(f["date"]) for f in mine)
                self.assertGreaterEqual((newest - last).days, 0)
                self.assertLessEqual((newest - last).days, 366 * rec.ACTIVE_YEARS)

    def test_liking_wrestlers_gives_wrestlers(self):
        average = sum(STYLES[n]["sliders"]["wrestling"] for n in R.division) / len(R.division)
        self.assertGreater(mean_wrestling(R.recommend([row(*WRESTLERS)])), average + 0.15)

    def test_rated_matchups_are_not_recommended(self):
        first = R.recommend([row(*WRESTLERS)])[0]
        pair = frozenset((first["fighter_a"], first["fighter_b"]))
        again = R.recommend([row(*WRESTLERS), row(first["fighter_a"], first["fighter_b"], rating=-1)])
        self.assertNotIn(pair, [frozenset((p["fighter_a"], p["fighter_b"])) for p in again])

class FeedbackTest(unittest.TestCase):
    def test_rate_replace_remove_reset(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "feedback.csv")
            rec.rate("A", "B", "KO/TKO", 1, 5, 1, path)
            rec.rate("B", "A", "KO/TKO", 1, 6, -1, path)        # same fight, order swapped
            self.assertEqual(len(rec.load_feedback(path)), 1)
            self.assertEqual(rec.current_rating("A", "B", "KO/TKO", 1, path), -1)
            rec.rate("A", "B", "Decision", 3, 7, 1, path)        # a different outcome is separate
            self.assertEqual(len(rec.load_feedback(path)), 2)
            rec.rate("A", "B", "KO/TKO", 1, 5, 0, path)
            self.assertEqual(rec.current_rating("A", "B", "KO/TKO", 1, path), 0)
            rec.reset(path)
            self.assertEqual(rec.load_feedback(path), [])

if __name__ == "__main__":
    unittest.main()
