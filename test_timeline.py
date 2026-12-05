import unittest

from simulate import load_fights
from timeline import ROUND_SECONDS, build_timeline, fighter_stats

FIGHTS = load_fights()
STATS = fighter_stats(FIGHTS)
PAIRS = [(f["fighter_a"], f["fighter_b"]) for f in FIGHTS[:: len(FIGHTS) // 5]]
OUTCOMES = [("KO/TKO", 1), ("KO/TKO", 3), ("Submission", 2), ("Submission", 1), ("Decision", 3), ("Decision", 5)]
FINAL = {"KO/TKO": "finish_ko", "Submission": "finish_sub", "Decision": "decision"}

def timelines():
    for red, blue in PAIRS:
        for method, rnd in OUTCOMES:
            for winner in (red, blue):
                for seed in range(5):
                    yield red, blue, winner, method, rnd, build_timeline(red, blue, winner, method, rnd, STATS, FIGHTS, seed)

class TimelineTest(unittest.TestCase):
    def test_ends_with_requested_outcome(self):
        for red, blue, winner, method, rnd, tl in timelines():
            last = tl["events"][-1]
            self.assertEqual(last["type"], FINAL[method])
            self.assertEqual(last["round"], rnd)
            self.assertEqual(tl["fighters"][last["actor"]], winner)
            self.assertEqual(len(tl["round_lengths"]), rnd)

    def test_events_inside_rounds_and_in_order(self):
        for *_, tl in timelines():
            keys = [(e["round"], e["t"]) for e in tl["events"]]
            self.assertEqual(keys, sorted(keys))
            for e in tl["events"]:
                self.assertTrue(0 <= e["t"] <= tl["round_lengths"][e["round"] - 1] <= ROUND_SECONDS, e)

    def test_ground_spells_close_before_the_finish(self):
        for *_, tl in timelines():
            on_ground = False
            for e in tl["events"][:-1]:
                if e["type"] == "takedown" and e.get("landed"):
                    self.assertFalse(on_ground)
                    on_ground = True
                elif e["type"] == "standup":
                    on_ground = False
                elif e["type"] == "bell":
                    self.assertFalse(on_ground)
            if tl["method"] == "Submission":
                self.assertTrue(on_ground)
            else:
                self.assertFalse(on_ground)

    def test_same_seed_same_fight(self):
        red, blue = PAIRS[0]
        a = build_timeline(red, blue, red, "KO/TKO", 2, STATS, FIGHTS, 42)
        b = build_timeline(red, blue, red, "KO/TKO", 2, STATS, FIGHTS, 42)
        c = build_timeline(red, blue, red, "KO/TKO", 2, STATS, FIGHTS, 43)
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)

if __name__ == "__main__":
    unittest.main()
