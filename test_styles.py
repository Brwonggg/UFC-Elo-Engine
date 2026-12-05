import unittest

from simulate import load_fights
from styles import SLIDERS, build_styles, clock_seconds, inches_to_cm, landed_of, parse_stat_row, style_tags

STYLES = build_styles(load_fights())

class ParsingTest(unittest.TestCase):
    def test_field_formats(self):
        self.assertEqual(landed_of("11 of 25"), (11, 25))
        self.assertEqual(landed_of("---"), (0, 0))
        self.assertEqual(clock_seconds("4:05"), 245)
        self.assertEqual(clock_seconds("--"), 0)
        self.assertEqual(inches_to_cm("5' 11\""), 180.3)
        self.assertEqual(inches_to_cm("72\""), 182.9)
        self.assertIsNone(inches_to_cm("--"))

    def test_stat_row(self):
        row = {"SIG.STR.": "11 of 25", "TD": "1 of 3", "HEAD": "4 of 16", "BODY": "0 of 0", "LEG": "7 of 9",
               "DISTANCE": "11 of 25", "CLINCH": "0 of 0", "GROUND": "0 of 0", "CTRL": "0:18"}
        self.assertEqual(parse_stat_row(row), {"sig_att": 25, "sig_land": 11, "head": 4, "body": 0, "leg": 7,
                                               "dist": 11, "clinch": 0, "ground": 0, "td_att": 3, "td_land": 1,
                                               "ctrl": 18})

class SliderTest(unittest.TestCase):
    def test_every_fighter_has_valid_style(self):
        for name, s in STYLES.items():
            self.assertEqual(set(s["sliders"]), set(SLIDERS))
            self.assertTrue(all(0 <= v <= 1 for v in s["sliders"].values()), name)
            self.assertGreater(s["height"], 140)
            self.assertGreater(s["reach"], 140)
            self.assertIn(s["stance"], ("orthodox", "southpaw"))
            self.assertTrue(1 <= len(s["tags"]) <= 3)

    def test_contrasting_styles(self):
        khabib, adesanya = STYLES["Khabib Nurmagomedov"]["sliders"], STYLES["Israel Adesanya"]["sliders"]
        self.assertGreater(khabib["wrestling"], 0.8)
        self.assertLess(adesanya["wrestling"], 0.3)
        self.assertGreater(adesanya["kicking"], khabib["kicking"])

    def test_tags_fall_back_to_balanced(self):
        self.assertEqual(style_tags(dict.fromkeys(SLIDERS, 0.5)), ["Balanced"])

if __name__ == "__main__":
    unittest.main()
