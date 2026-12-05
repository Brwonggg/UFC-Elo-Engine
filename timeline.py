"""Seeded script of the last WINDOW seconds of one simulated fight, for the 3D viewer.

The ending (winner, method, round) is fixed by the caller. Before it, each fighter runs a small
state machine (circle, probe, pressure, circle off, feint, trap, clinch) driven by their style
sliders, and attempts strikes and takedowns at their real per-second rates. ufcstats has no
footwork data, so movement and feint/trap frequency are estimates from style.
"""
import math, random

from simulate import METHOD_BUCKETS
from styles import ROUND_SECONDS, clock_seconds

WINDOW = 20.0        # seconds shown before the finish
AFTERMATH = 8.0      # seconds shown after it
TICK = 0.4           # one movement beat
STEP = 0.22          # longest step per beat (m)
CAGE_LIMIT = 3.7     # how far from centre a fighter's hips can go (m)
GROUND_SPELL = 5.0
SUB_TAKEDOWN_AT, SUB_ATTEMPT_AT = 5.0, 12.5
DEFAULT_RATES = {"sig_att": 0.08, "accuracy": 0.45, "td_att": 0.004, "td_acc": 0.35,
                 "head": 6, "body": 2, "leg": 2}
HEAD_STRIKES, HEAD_WEIGHTS = ["jab", "cross", "hook"], [45, 35, 20]

def fighter_stats(fights):
    """Per-second knockdown and sub-attempt rates, plus knockdowns per landed strike."""
    totals = {}
    for fight in fights:
        secs = (int(fight["round"]) - 1) * ROUND_SECONDS + clock_seconds(fight["time"])
        for side in ("a", "b"):
            t = totals.setdefault(fight[f"fighter_{side}"], {"secs": 0, "kd": 0, "sub": 0, "str": 0})
            t["secs"] += secs
            for k in ("kd", "sub", "str"):
                t[k] += int(fight[f"{k}_{side}"])
    return {name: {"sub": t["sub"] / t["secs"] if t["secs"] else 0.0,
                   "kd_per_land": t["kd"] / t["str"] if t["str"] else 0.0}
            for name, t in totals.items()}

def finish_time(names, method, rnd, fights, rng):
    """A real finish time (seconds into the round) from fights ending the same way."""
    def pool(only_these):
        return [clock_seconds(f["time"]) for f in fights
                if METHOD_BUCKETS.get(f["method"]) == method and int(f["round"]) == rnd
                and (not only_these or f["fighter_a"] in names or f["fighter_b"] in names)]
    times = pool(True) or pool(False) or [ROUND_SECONDS // 2]
    return max(int(WINDOW) + 1, min(ROUND_SECONDS, rng.choice(times)))

def unit(dx, dz):
    d = math.hypot(dx, dz) or 1e-9
    return dx / d, dz / d, d

class Fighter:
    def __init__(self, corner, name, style, stat, rng):
        self.corner, self.name, self.rng = corner, name, rng
        self.sl = style["sliders"]
        self.rt = style["rates"] or DEFAULT_RATES
        self.kd_per_land = stat["kd_per_land"]
        self.range = 0.45 * style["reach"] / 100 + 0.35     # distance at which strikes land
        self.out = self.range + 0.55                          # safe distance just outside it
        self.feint_rate = 0.08 + 0.25 * (0.2 + self.sl["volume"] * (1 - self.sl["accuracy"]))
        self.x = self.z = 0.0
        self.phase, self.phase_start, self.phase_end = "circle", 0.0, 0.0
        self.side, self.busy = rng.choice((-1, 1)), 0.0

    def pick_phase(self, t, opp, near_fence):
        if near_fence and opp.phase == "pressure" and self.rng.random() < 0.7:
            phase = "circle_off"
        else:
            s = self.sl
            weights = {"circle": 1.0 + 0.5 * s["counter"], "probe": 0.4 + s["volume"],
                       "pressure": 0.2 + 1.5 * s["pressure"], "feint": 0.2 + self.feint_rate * 2,
                       "trap": 0.1 + s["counter"], "clinch": 0.05 + 0.6 * s["clinch"]}
            phase = self.rng.choices(list(weights), list(weights.values()))[0]
        span = {"circle": (1.2, 2.8), "probe": (0.8, 1.4), "pressure": (1.6, 3.2), "circle_off": (1.0, 2.0),
                "feint": (0.4, 0.4), "trap": (0.8, 1.2), "clinch": (0.4, 0.4)}[phase]
        self.phase, self.phase_start = phase, t
        self.phase_end = t + self.rng.uniform(*span)
        if phase in ("circle", "circle_off"):
            self.side = self.rng.choice((-1, 1))

    def step(self, t, opp):
        ux, uz, dist = unit(opp.x - self.x, opp.z - self.z)
        px, pz = -uz * self.side, ux * self.side
        half = t < (self.phase_start + self.phase_end) / 2
        if self.phase == "circle":
            radial = (dist - self.out) * 0.5
            mx, mz = ux * radial + px * 0.18, uz * radial + pz * 0.18
        elif self.phase == "probe":
            radial = (dist - self.range + 0.05) if half else (dist - self.out)
            mx, mz = ux * radial, uz * radial
        elif self.phase == "pressure":
            radial = max(0.0, dist - self.range * 0.95)
            mx, mz = ux * radial, uz * radial
        elif self.phase == "circle_off":
            # slide along the fence, on the side away from the opponent
            cx, cz, _ = unit(self.x, self.z)
            tx, tz = -cz, cx
            if tx * ux + tz * uz > 0:
                tx, tz = -tx, -tz
            mx, mz = tx * 0.2 - cx * 0.05, tz * 0.2 - cz * 0.05
        elif self.phase == "trap":
            mx, mz = -ux * 0.18, -uz * 0.18
        else:
            mx = mz = 0.0
        size = math.hypot(mx, mz)
        if size > STEP:
            mx, mz = mx * STEP / size, mz * STEP / size
        self.x, self.z = self.x + mx, self.z + mz
        self.stay_in_cage()

    def stay_in_cage(self):
        r = math.hypot(self.x, self.z)
        if r > CAGE_LIMIT:
            self.x, self.z = self.x * CAGE_LIMIT / r, self.z * CAGE_LIMIT / r

def keep_apart(a, b, gap):
    ux, uz, d = unit(b.x - a.x, b.z - a.z)
    if d < gap:
        push = (gap - d) / 2
        a.x, a.z, b.x, b.z = a.x - ux * push, a.z - uz * push, b.x + ux * push, b.z + uz * push

def build_timeline(red, blue, winner, method, rnd, stats, styles, fights, seed):
    rng = random.Random(seed)
    win = "red" if winner == red else "blue"
    clock_end = ROUND_SECONDS if method == "Decision" else finish_time({red, blue}, method, rnd, fights, rng)
    f = {"red": Fighter("red", red, styles[red], stats[red], rng),
         "blue": Fighter("blue", blue, styles[blue], stats[blue], rng)}
    other = {"red": "blue", "blue": "red"}
    angle = rng.uniform(0, 2 * math.pi)
    gap = (f["red"].out + f["blue"].out) / 2
    cx, cz = rng.uniform(-1, 1), rng.uniform(-1, 1)
    f["red"].x, f["red"].z = cx - math.cos(angle) * gap / 2, cz - math.sin(angle) * gap / 2
    f["blue"].x, f["blue"].z = cx + math.cos(angle) * gap / 2, cz + math.sin(angle) * gap / 2

    events, frames = [], []
    ground_until = clinch_until = 0.0
    add = lambda t, actor, kind, **kw: events.append({"t": round(t, 2), "actor": actor, "type": kind, **kw})

    def strike(t, me, kind=None, accuracy=None):
        rt = me.rt
        if kind is None:
            area = rng.choices(["head", "body", "leg"], [rt["head"] + 1, rt["body"], rt["leg"]])[0]
            kind = {"head": rng.choices(HEAD_STRIKES, HEAD_WEIGHTS)[0],
                    "body": rng.choice(["kick", "cross"]), "leg": "leg_kick"}[area]
        landed = rng.random() < (accuracy if accuracy is not None else rt["accuracy"])
        add(t, me.corner, kind, landed=landed)
        if landed and kind in HEAD_STRIKES and method != "Submission" and t < WINDOW - 4 \
                and rng.random() < me.kd_per_land:
            add(t, me.corner, "knockdown", landed=True)
            f[other[me.corner]].busy = t + 3.0

    n_ticks = int(round(WINDOW / TICK))
    for i in range(n_ticks + 1):
        t = round(i * TICK, 2)
        final_push = method == "KO/TKO" and t >= WINDOW - 3.5
        if method == "Submission" and SUB_TAKEDOWN_AT <= t < SUB_TAKEDOWN_AT + TICK:
            add(t, win, "takedown", landed=True)
            ground_until = math.inf
        if method == "Submission" and SUB_ATTEMPT_AT <= t < SUB_ATTEMPT_AT + TICK:
            add(t, win, "sub_attempt", landed=True)

        if t < ground_until:
            for c in ("red", "blue"):
                if rng.random() < f[c].rt["sig_att"] * TICK * 1.5 and t < WINDOW - 0.5:
                    add(t, c, "ground_strike", landed=rng.random() < f[c].rt["accuracy"] + 0.15)
        elif t < clinch_until:
            for c in ("red", "blue"):
                if rng.random() < f[c].rt["sig_att"] * TICK * (0.5 + f[c].sl["clinch"]):
                    strike(t, f[c], "knee")
            if t + TICK >= clinch_until:
                add(t, None, "break")
        else:
            for c in ("red", "blue"):
                me, opp = f[c], f[other[c]]
                if t < me.busy:
                    continue
                if final_push and c == win:
                    me.phase, me.phase_start, me.phase_end = "pressure", t, WINDOW + 1
                elif t >= me.phase_end:
                    me.pick_phase(t, opp, math.hypot(me.x, me.z) > CAGE_LIMIT - 0.6)
                me.step(t, opp)
            keep_apart(f["red"], f["blue"], 0.6)

            for c in ("red", "blue"):
                me, opp = f[c], f[other[c]]
                if t < me.busy or t >= WINDOW - 0.6 or (final_push and c != win):
                    continue
                dist = math.hypot(opp.x - me.x, opp.z - me.z)
                in_range = dist <= me.range + 0.25
                if me.phase == "trap" and t + TICK >= me.phase_end and dist <= me.range + 0.45:
                    add(t, c, "trap")
                    strike(t + 0.1, me, accuracy=min(0.9, me.rt["accuracy"] + 0.15))
                    me.busy = t + 0.5
                elif me.phase == "clinch" and dist < me.out and t < WINDOW - 8:
                    clinch_until = t + rng.uniform(2.5, 4.0)
                    add(t, c, "clinch")
                    ux, uz, _ = unit(opp.x - me.x, opp.z - me.z)
                    mx, mz = (me.x + opp.x) / 2, (me.z + opp.z) / 2
                    me.x, me.z, opp.x, opp.z = mx - ux * 0.28, mz - uz * 0.28, mx + ux * 0.28, mz + uz * 0.28
                    break
                elif in_range and rng.random() < me.rt["td_att"] * TICK * 3 and method != "Submission":
                    landed = rng.random() < me.rt["td_acc"] and t < WINDOW - 9
                    add(t, c, "takedown", landed=landed)
                    if landed:
                        ground_until = t + GROUND_SPELL
                        add(ground_until, None, "standup")
                    me.busy = t + 1.0
                    break
                elif in_range and rng.random() < me.rt["sig_att"] * TICK * {"probe": 3.9, "pressure": 3.9,
                                                                              "circle": 1.3}.get(me.phase, 2.6):
                    combo = 1 + (rng.random() < me.sl["volume"] * 0.6) + (rng.random() < me.sl["volume"] * 0.3)
                    for k in range(combo):
                        strike(t + k * 0.3, me)
                    me.busy = t + combo * 0.3 + 0.2
                    if t >= opp.busy and not final_push and rng.random() < opp.sl["counter"] * 0.45:
                        strike(t + combo * 0.3 + 0.15, opp)
                        opp.busy = t + combo * 0.3 + 0.6
                    for fighter in (me, opp):       # both reset to range after an exchange
                        fighter.phase, fighter.phase_start = "circle", t
                        fighter.phase_end = t + rng.uniform(1.0, 2.0)
                elif me.phase in ("probe", "pressure", "feint") and rng.random() < me.feint_rate * TICK * 2:
                    level = rng.random() < me.sl["wrestling"] * 0.6
                    add(t, c, "feint", style="level" if level else "hand")
                    if rng.random() < 0.45 and t >= opp.busy:
                        add(t + 0.1, opp.corner, "flinch")

        if final_push and t == WINDOW:
            me, opp = f[win], f[other[win]]
            ux, uz, dist = unit(opp.x - me.x, opp.z - me.z)
            if dist > me.range:
                me.x, me.z = opp.x - ux * me.range, opp.z - uz * me.range
        for fighter in f.values():
            fighter.stay_in_cage()
        frames.append({"t": t, "red": [round(f["red"].x, 3), round(f["red"].z, 3)],
                       "blue": [round(f["blue"].x, 3), round(f["blue"].z, 3)]})

    if method == "Decision":
        add(WINDOW, None, "bell")
        add(WINDOW, win, "decision")
    elif method == "KO/TKO":
        kick = f[win].sl["kicking"] > 0.7 and rng.random() < 0.4
        add(WINDOW - 0.15, win, "head_kick" if kick else "hook", landed=True)
        add(WINDOW, win, "finish_ko", landed=True)
    else:
        add(WINDOW, win, "finish_sub")

    events = [e for e in events if e["t"] <= WINDOW]
    events.sort(key=lambda e: e["t"])
    profile = lambda name: {k: styles[name][k] for k in ("height", "reach", "stance", "tags")}
    return {"seed": seed, "fighters": {"red": red, "blue": blue}, "winner": win, "method": method,
            "round": rnd, "clock_end": clock_end, "window": WINDOW, "aftermath": AFTERMATH,
            "profiles": {"red": profile(red), "blue": profile(blue)}, "frames": frames, "events": events}
