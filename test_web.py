import unittest

from simulate import load_fights
from styles import build_styles
from timeline import fighter_stats
from web import make_timeline, tale_of_the_tape

FIGHTS = load_fights()
STYLES = build_styles(FIGHTS)
RED, BLUE = "Islam Makhachev", "Ilia Topuria"

class PageDataTest(unittest.TestCase):
    def test_tale_of_the_tape_shows_both_profiles(self):
        html = tale_of_the_tape(RED, BLUE, STYLES)
        for name in (RED, BLUE):
            self.assertIn(name, html)
            self.assertIn(f"{STYLES[name]['height']:.0f} cm", html)
            self.assertIn(f"{STYLES[name]['reach']:.0f} cm", html)
        self.assertIn("Southpaw", html)

    def test_timeline_profiles_carry_weight_class(self):
        query = {k: [v] for k, v in {"f1": RED, "f2": BLUE, "winner": RED, "method": "Decision",
                                     "round": "3", "seed": "1"}.items()}
        timeline = make_timeline(query, FIGHTS, fighter_stats(FIGHTS), STYLES)
        for corner in ("red", "blue"):
            self.assertTrue(timeline["profiles"][corner]["weight_class"])

if __name__ == "__main__":
    unittest.main()
