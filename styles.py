"""Fighter styles from the Greco1899/scrape_ufc_stats CSVs (see README for download).

Movement in the 3D replay is driven by these numbers. ufcstats records no footwork or
positions, so style is estimated from strike, takedown and control-time stats.
"""
import csv, os, re

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
FIGHT_DETAILS_CSV = os.path.join(DATA, "ufc_fight_details.csv")
FIGHT_STATS_CSV = os.path.join(DATA, "ufc_fight_stats.csv")
FIGHTER_TOTT_CSV = os.path.join(DATA, "ufc_fighter_tott.csv")

ROUND_SECONDS = 300
DEFAULT_HEIGHT, DEFAULT_REACH = 178.0, 183.0
COUNTS = ["sig_att", "sig_land", "head", "body", "leg", "dist", "clinch", "ground", "td_att", "td_land", "ctrl"]
SLIDERS = ["volume", "accuracy", "pressure", "counter", "clinch", "kicking", "wrestling"]
TAG_NAMES = {"pressure": "Pressure", "volume": "High volume", "accuracy": "Accurate", "counter": "Counter",
             "clinch": "Clinch", "kicking": "Kicker", "wrestling": "Wrestler"}

def landed_of(text):
    """'11 of 25' -> (11, 25); anything else -> (0, 0)."""
    m = re.match(r"\s*(\d+)\s+of\s+(\d+)", text or "")
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)

def clock_seconds(text):
    m = re.match(r"\s*(\d+):(\d+)", text or "")
    return int(m.group(1)) * 60 + int(m.group(2)) if m else 0

def inches_to_cm(text):
    """'5\\' 11"' or '72"' -> centimetres; '--' -> None."""
    feet = re.match(r"\s*(\d+)'\s*(\d+)", text or "")
    if feet:
        return round((int(feet.group(1)) * 12 + int(feet.group(2))) * 2.54, 1)
    inches = re.match(r"\s*(\d+(?:\.\d+)?)\"", text or "")
    return round(float(inches.group(1)) * 2.54, 1) if inches else None

def parse_stat_row(row):
    """One fighter-round row of ufc_fight_stats.csv -> counts."""
    sig_land, sig_att = landed_of(row["SIG.STR."])
    td_land, td_att = landed_of(row["TD"])
    return {"sig_att": sig_att, "sig_land": sig_land, "head": landed_of(row["HEAD"])[0],
            "body": landed_of(row["BODY"])[0], "leg": landed_of(row["LEG"])[0],
            "dist": landed_of(row["DISTANCE"])[0], "clinch": landed_of(row["CLINCH"])[0],
            "ground": landed_of(row["GROUND"])[0], "td_att": td_att, "td_land": td_land,
            "ctrl": clock_seconds(row["CTRL"])}

def load_fight_stats():
    """{fight_id: {fighter: counts summed over rounds}}."""
    with open(FIGHT_DETAILS_CSV, newline="", encoding="utf-8") as f:
        ids = {(r["EVENT"].strip(), r["BOUT"].strip()): r["URL"].rsplit("/", 1)[-1] for r in csv.DictReader(f)}
    out = {}
    with open(FIGHT_STATS_CSV, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            fight_id = ids.get((row["EVENT"].strip(), row["BOUT"].strip()))
            if not fight_id or not row["ROUND"].strip():
                continue
            totals = out.setdefault(fight_id, {}).setdefault(row["FIGHTER"].strip(), dict.fromkeys(COUNTS, 0))
            for k, v in parse_stat_row(row).items():
                totals[k] += v
    return out

def load_profiles():
    """{fighter: {"height", "reach", "stance"}} with missing values left as None."""
    out = {}
    with open(FIGHTER_TOTT_CSV, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            name = row["FIGHTER"].strip()
            stance = "southpaw" if row["STANCE"].strip() == "Southpaw" else "orthodox"
            prof = {"height": inches_to_cm(row["HEIGHT"]), "reach": inches_to_cm(row["REACH"]), "stance": stance}
            if name not in out or (out[name]["reach"] is None and prof["reach"] is not None):
                out[name] = prof
    return out

def percentiles(values):
    """{name: value} -> {name: rank in 0..1}."""
    order = sorted(values, key=values.get)
    n = max(1, len(order) - 1)
    return {name: i / n for i, name in enumerate(order)}

def build_styles(fights):
    """Per-fighter sliders (0..1), per-second rates, profile and style tags.

    Fighters without detailed stats get 0.5 sliders; missing height/reach use their weight-class average.
    """
    stats, profiles = load_fight_stats(), load_profiles()
    totals, secs, division = {}, {}, {}
    for fight in fights:
        per = stats.get(fight["fight_id"], {})
        a, b = fight["fighter_a"], fight["fighter_b"]
        duration = (int(fight["round"]) - 1) * ROUND_SECONDS + clock_seconds(fight["time"])
        for me, opp in ((a, b), (b, a)):
            division[me] = fight["weight_class"]
            if me not in per or opp not in per or not duration:
                continue
            t = totals.setdefault(me, {**dict.fromkeys(COUNTS, 0), "opp_att": 0})
            for k in COUNTS:
                t[k] += per[me][k]
            t["opp_att"] += per[opp]["sig_att"] + 3 * per[opp]["td_att"]
            secs[me] = secs.get(me, 0) + duration

    raw = {}
    for name, t in totals.items():
        s, land = secs[name], max(1, t["sig_land"])
        own = t["sig_att"] + 3 * t["td_att"]
        raw[name] = {
            "volume": t["sig_att"] / s,
            "accuracy": t["sig_land"] / max(1, t["sig_att"]),
            "pressure": own / max(1, own + t["opp_att"]),
            "clinch": t["clinch"] / land,
            "kicking": (t["body"] + t["leg"]) / land,
            "wrestling": t["td_att"] / s * 900 + t["ctrl"] / s,
        }
    ranks = {k: percentiles({n: r[k] for n, r in raw.items()}) for k in raw[next(iter(raw))]} if raw else {}
    counter_raw = {n: ranks["accuracy"][n] * (1 - ranks["pressure"][n]) for n in raw}
    ranks["counter"] = percentiles(counter_raw) if raw else {}

    by_div = {}
    for name, prof in profiles.items():
        if name in division:
            for k in ("height", "reach"):
                if prof[k]:
                    by_div.setdefault((division[name], k), []).append(prof[k])
    div_avg = {key: sum(v) / len(v) for key, v in by_div.items()}

    styles = {}
    for name in division:
        t = totals.get(name)
        s = secs.get(name, 0)
        sliders = {k: round(ranks[k][name], 3) if name in raw else 0.5 for k in SLIDERS}
        prof = profiles.get(name, {"height": None, "reach": None, "stance": "orthodox"})
        styles[name] = {
            "sliders": sliders,
            "rates": {"sig_att": t["sig_att"] / s, "accuracy": t["sig_land"] / max(1, t["sig_att"]),
                      "td_att": t["td_att"] / s, "td_acc": t["td_land"] / max(1, t["td_att"]),
                      "head": t["head"], "body": t["body"], "leg": t["leg"]} if t else None,
            "height": prof["height"] or div_avg.get((division[name], "height"), DEFAULT_HEIGHT),
            "reach": prof["reach"] or div_avg.get((division[name], "reach"), DEFAULT_REACH),
            "stance": prof["stance"],
            "tags": style_tags(sliders),
        }
    return styles

def style_tags(sliders, limit=3, cutoff=0.7):
    top = sorted((v, k) for k, v in sliders.items() if v >= cutoff)[::-1][:limit]
    return [TAG_NAMES[k] for _, k in top] or ["Balanced"]
