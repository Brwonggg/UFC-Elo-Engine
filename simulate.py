import csv, random
from collections import Counter

from elo import FIGHTS_CSV
from model import load_model, predict

N_TRIALS = 10000
TOP_N = 5

METHOD_BUCKETS = {
    "KO/TKO": "KO/TKO",
    "SUB": "Submission",
    "U-DEC": "Decision",
    "S-DEC": "Decision",
    "M-DEC": "Decision",
}

DEFAULT_DISTRIBUTION = [("Decision", 3)]

def load_fights():
    with open(FIGHTS_CSV, "r", newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def find_fighter(name, fights):
    matches = {fight["fighter_a"] for fight in fights} | {fight["fighter_b"] for fight in fights}
    for actual in matches:
        if actual.lower() == name.lower():
            return actual
    raise ValueError(f"Fighter not found: {name}")

def get_weight_class(name, fights):
    bouts = [f for f in fights if f["fighter_a"] == name or f["fighter_b"] == name]
    latest = max(bouts, key=lambda f: f["date"])
    return latest["weight_class"], latest["date"]

def build_outcome_distribution(name, fights):
    outcomes = []
    for fight in fights:
        if fight["fighter_a"] != name and fight["fighter_b"] != name:
            continue
        method = METHOD_BUCKETS.get(fight["method"])
        if method is None:
            continue
        outcomes.append((method, int(fight["round"])))
    return outcomes

def blend_distributions(dist_a, dist_b):
    combined = dist_a + dist_b
    return combined if combined else DEFAULT_DISTRIBUTION

def simulate(name_a, name_b, fights, model, state, n=N_TRIALS):
    name_a = find_fighter(name_a, fights)
    name_b = find_fighter(name_b, fights)

    winner, prob = predict(model, state, name_a, name_b)
    p_a = prob if winner == name_a else 1 - prob

    wc_a, date_a = get_weight_class(name_a, fights)
    wc_b, date_b = get_weight_class(name_b, fights)
    weight_class = wc_a if date_a >= date_b else wc_b

    pool = blend_distributions(
        build_outcome_distribution(name_a, fights),
        build_outcome_distribution(name_b, fights),
    )

    tally = Counter()
    for _ in range(n):
        winner = name_a if random.random() < p_a else name_b
        method, rnd = random.choice(pool)
        tally[(winner, method, rnd)] += 1

    top = tally.most_common(TOP_N)
    return weight_class, [(count / n, winner, method, rnd) for (winner, method, rnd), count in top]

def main():
    fights = load_fights()
    model, state = load_model()
    print("\nEnter two fighters to simulate a bout (blank to quit).")
    while True:
        f1 = input("\nFighter 1: ").strip()
        if not f1:
            return
        f2 = input("Fighter 2: ").strip()
        if not f2:
            return
        try:
            weight_class, results = simulate(f1, f2, fights, model, state)
        except (ValueError, KeyError) as e:
            print(e)
            continue
        print(f"\nWeight class: {weight_class}")
        for prob, winner, method, rnd in results:
            print(f"{prob:.1%}  {winner} wins by {method}, round {rnd}")

if __name__ == "__main__":
    main()
