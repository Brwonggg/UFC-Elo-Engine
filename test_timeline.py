import math, unittest

from simulate import load_fights
from styles import build_styles
from timeline import AFTERMATH, CAGE_LIMIT, WINDOW, build_timeline, fighter_stats

FIGHTS = load_fights()
STATS = fighter_stats(FIGHTS)
STYLES = build_styles(FIGHTS)
PAIRS = [(f["fighter_a"], f["fighter_b"]) for f in FIGHTS[:: len(FIGHTS) // 5]]
OUTCOMES = [("KO/TKO", 1), ("KO/TKO", 3), ("Submission", 2), ("Decision", 3), ("Decision", 5)]
FINAL = {"KO/TKO": "finish_ko", "Submission": "finish_sub", "Decision": "decision"}

def timelines():
    for red, blue in PAIRS:
        for method, rnd in OUTCOMES:
            for winner in (red, blue):
                for seed in range(4):
                    yield winner, build_timeline(red, blue, winner, method, rnd, STATS, STYLES, FIGHTS, seed)

class WindowTest(unittest.TestCase):
    def test_ends_with_requested_outcome(self):
        for winner, tl in timelines():
            last = tl["events"][-1]
            self.assertEqual(last["type"], FINAL[tl["method"]])
            self.assertEqual(last["t"], WINDOW)
            self.assertEqual(tl["fighters"][last["actor"]], winner)
            self.assertEqual((tl["window"], tl["aftermath"]), (WINDOW, AFTERMATH))

    def test_events_ordered_and_inside_window(self):
        for _, tl in timelines():
            times = [e["t"] for e in tl["events"]]
            self.assertEqual(times, sorted(times))
            self.assertTrue(all(0 <= t <= WINDOW for t in times))

    def test_frames_cover_window_inside_cage(self):
        for _, tl in timelines():
            frames = tl["frames"]
            self.assertEqual((frames[0]["t"], frames[-1]["t"]), (0, WINDOW))
            for fr in frames:
                for c in ("red", "blue"):
                    self.assertLessEqual(math.hypot(*fr[c]), CAGE_LIMIT + 1e-3)

    def test_submission_window_starts_standing(self):
        for _, tl in timelines():
            if tl["method"] != "Submission":
                continue
            takedowns = [e for e in tl["events"] if e["type"] == "takedown" and e["landed"]]
            self.assertEqual(len(takedowns), 1)
            self.assertGreater(takedowns[0]["t"], 0)
            self.assertEqual(takedowns[0]["actor"], tl["winner"])

    def test_same_seed_same_window(self):
        red, blue = PAIRS[0]
        make = lambda seed: build_timeline(red, blue, red, "KO/TKO", 2, STATS, STYLES, FIGHTS, seed)
        self.assertEqual(make(42), make(42))
        self.assertNotEqual(make(42), make(43))

if __name__ == "__main__":
    unittest.main()
