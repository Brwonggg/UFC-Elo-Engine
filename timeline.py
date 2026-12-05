"""Build a seeded, event-by-event script of one simulated fight for the 3D viewer.

The ending (winner, method, round) is fixed by the caller; fighter stats only
shape what happens before it.
"""
import random

from simulate import METHOD_BUCKETS

ROUND_SECONDS = 300
MISSES_PER_LANDED = 1.0
STRIKES = ["jab", "cross", "hook", "kick", "knee"]
STRIKE_WEIGHTS = [35, 25, 20, 12, 8]
GROUND_SECONDS = 30   # how long a landed takedown keeps the fight on the mat
SUB_SETUP = 20        # seconds from the final takedown to the tap
STATS = ["str", "td", "kd", "sub"]

def to_seconds(clock):
    minutes, seconds = clock.split(":")
    return int(minutes) * 60 + int(seconds)

def fighter_stats(fights):
    """Per-second rates of landed strikes, takedowns, knockdowns and sub attempts."""
    totals = {}
    for fight in fights:
        secs = (int(fight["round"]) - 1) * ROUND_SECONDS + to_seconds(fight["time"])
        for side in ("a", "b"):
            t = totals.setdefault(fight[f"fighter_{side}"], {"secs": 0, **{k: 0 for k in STATS}})
            t["secs"] += secs
            for k in STATS:
                t[k] += int(fight[f"{k}_{side}"])
    return {name: {k: t[k] / t["secs"] if t["secs"] else 0.0 for k in STATS}
            for name, t in totals.items()}

def finish_time(names, method, rnd, fights, rng):
    """A real finish time (seconds into the round) from fights ending the same way."""
    def pool(only_these):
        return [to_seconds(f["time"]) for f in fights
                if METHOD_BUCKETS.get(f["method"]) == method and int(f["round"]) == rnd
                and (not only_these or f["fighter_a"] in names or f["fighter_b"] in names)]
    times = pool(True) or pool(False) or [ROUND_SECONDS // 2]
    return max(5, min(ROUND_SECONDS, rng.choice(times)))

def count(rate, secs, rng):
    """Expected count rate*secs, rounded up or down at random so averages stay right."""
    expected = rate * secs
    n = int(expected)
    return n + (1 if rng.random() < expected - n else 0)

def random_events(corner, rates, rnd, length, rng):
    when = lambda: round(rng.uniform(1, length - 1), 1)
    events = []
    for landed in (True, False):
        strike_rate = rates["str"] * (1 if landed else MISSES_PER_LANDED)
        for _ in range(count(strike_rate, length, rng)):
            kind = rng.choices(STRIKES, STRIKE_WEIGHTS)[0]
            events.append({"t": when(), "round": rnd, "actor": corner, "type": kind, "landed": landed})
        for _ in range(count(rates["td"], length, rng)):
            events.append({"t": when(), "round": rnd, "actor": corner, "type": "takedown", "landed": landed})
    for kind, key in (("knockdown", "kd"), ("sub_attempt", "sub")):
        for _ in range(count(rates[key], length, rng)):
            events.append({"t": when(), "round": rnd, "actor": corner, "type": kind, "landed": True})
    return events

def apply_ground(events, rnd, limit):
    """Turn landed takedowns into ground spells that end in a 'standup' by `limit` seconds.

    On the ground, strikes become ground strikes; takedowns and knockdowns are dropped.
    """
    out, ground_until, top = [], None, None
    for e in sorted(events, key=lambda e: e["t"]):
        if e["t"] >= limit:
            continue
        if ground_until is not None and e["t"] >= ground_until:
            out.append({"t": ground_until, "round": rnd, "actor": None, "type": "standup"})
            ground_until = None
        if ground_until is not None:
            if e["type"] in ("takedown", "knockdown"):
                continue
            if e["type"] in STRIKES:
                e["type"] = "ground_strike"
        elif e["type"] == "takedown" and e["landed"]:
            if e["t"] > limit - 4:
                continue
            ground_until, top = min(round(e["t"] + GROUND_SECONDS, 1), limit), e["actor"]
        out.append(e)
    if ground_until is not None:
        out.append({"t": ground_until, "round": rnd, "actor": None, "type": "standup"})
    return out

def build_timeline(red, blue, winner, method, rnd, stats, fights, seed):
    rng = random.Random(seed)
    win = "red" if winner == red else "blue"
    end = ROUND_SECONDS if method == "Decision" else finish_time({red, blue}, method, rnd, fights, rng)
    setup = min(SUB_SETUP, end / 2)

    events, lengths = [], []
    for r in range(1, rnd + 1):
        last = r == rnd
        length = end if last else ROUND_SECONDS
        lengths.append(length)
        raw = random_events("red", stats[red], r, length, rng) + random_events("blue", stats[blue], r, length, rng)
        if not last or method == "Decision":
            limit = length - 1
        elif method == "KO/TKO":
            limit = length - 3
        else:
            limit = length - setup - 2
        events += apply_ground(raw, r, limit)

        if not last or method == "Decision":
            events.append({"t": length, "round": r, "actor": None, "type": "bell"})
    if method == "Decision":
        events.append({"t": end, "round": rnd, "actor": win, "type": "decision"})
    elif method == "KO/TKO":
        events.append({"t": end, "round": rnd, "actor": win, "type": "finish_ko", "landed": True})
    else:
        events += [
            {"t": round(end - setup, 1), "round": rnd, "actor": win, "type": "takedown", "landed": True},
            {"t": round(end - setup / 2, 1), "round": rnd, "actor": win, "type": "sub_attempt", "landed": True},
            {"t": end, "round": rnd, "actor": win, "type": "finish_sub"},
        ]

    return {"seed": seed, "fighters": {"red": red, "blue": blue}, "winner": win,
            "method": method, "round": rnd, "finish_time": end,
            "round_lengths": lengths, "events": events}
