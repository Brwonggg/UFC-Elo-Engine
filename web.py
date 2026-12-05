import json, os, random
from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

import recommender
from model import load_model
from simulate import N_TRIALS, find_fighter, get_weight_class, load_fights, simulate
from styles import build_styles
from timeline import build_timeline, fighter_stats

HOST, PORT = "127.0.0.1", 8000
STATIC_DIR = os.path.join(os.path.dirname(os.path.realpath(__file__)), "static")
CONTENT_TYPES = {".js": "text/javascript", ".css": "text/css",
                 ".glb": "model/gltf-binary", ".ttf": "font/ttf"}
METHODS = ("KO/TKO", "Submission", "Decision")

PAGE = """<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UFC Fight Simulator</title>
<link rel="stylesheet" href="/static/page.css">
<script type="importmap">
{{"imports": {{"three": "/static/vendor/three.module.js",
              "three/addons/": "/static/vendor/addons/",
              "cannon-es": "/static/vendor/cannon-es.js"}}}}
</script>
<script type="module" src="/static/fight.js"></script>
<main>
<h1>UFC fight simulator</h1>
<form class="matchup">
  <label class="red">Red corner
    <input name="f1" list="fighters" placeholder="Fighter name" value="{f1}" required></label>
  <span class="versus">vs</span>
  <label class="blue">Blue corner
    <input name="f2" list="fighters" placeholder="Fighter name" value="{f2}" required></label>
  <button class="primary">Simulate</button>
</form>
<datalist id="fighters">{options}</datalist>
{result}
<div id="viewer"></div>
</main>
"""

def tale_of_the_tape(red, blue, styles):
    """The two fighters side by side: height, reach, stance and style, mirrored per corner."""
    def corner(name):
        s = styles[name]
        return {"Height": f"{s['height']:.0f} cm", "Reach": f"{s['reach']:.0f} cm",
                "Stance": s["stance"].capitalize(), "Style": ", ".join(s["tags"])}
    left, right = corner(red), corner(blue)
    rows = "".join(f'<tr><td>{escape(left[k])}</td><th scope="row">{k}</th><td>{escape(right[k])}</td></tr>' for k in left)
    return (f'<table class="tape"><thead><tr><th scope="col" class="red">{escape(red)}</th><td></td>'
            f'<th scope="col" class="blue">{escape(blue)}</th></tr></thead><tbody>{rows}</tbody></table>')

def render_result(f1, f2, fights, model, state, styles):
    try:
        weight_class, results = simulate(f1, f2, fights, model, state)
    except (ValueError, KeyError) as e:
        return f'<p class="error">{escape(str(e))}. Pick a name from the suggestions.</p>'
    red, blue = find_fighter(f1, fights), find_fighter(f2, fights)
    rows = "".join(
        f'<tr class="{"red" if winner == red else "blue"}"><td class="odds">{prob:.1%}'
        f'<span class="bar" style="--share:{prob / results[0][0]:.3f}"></span></td>'
        f"<td>{escape(winner)}</td><td>{escape(method)}</td><td>{rnd}</td>"
        f'<td><button class="play" data-winner="{escape(winner)}" data-method="{escape(method)}"'
        f' data-round="{rnd}">Play</button></td></tr>'
        for prob, winner, method, rnd in results
    )
    return (tale_of_the_tape(red, blue, styles) +
            f"<h2>{escape(weight_class)} outcomes</h2>"
            f'<p class="muted">The {len(results)} most common of {N_TRIALS:,} simulated bouts</p>'
            f'<table class="outcomes"><thead><tr><th>Chance</th><th>Winner</th><th>Method</th><th>Round</th>'
            f'<th><span class="sr">Watch</span></th></tr></thead><tbody>{rows}</tbody></table>')

def make_timeline(query, fights, stats, styles):
    arg = lambda k: query.get(k, [""])[0].strip()
    red, blue = find_fighter(arg("f1"), fights), find_fighter(arg("f2"), fights)
    winner = find_fighter(arg("winner"), fights)
    method, rnd = arg("method"), int(arg("round"))
    if winner not in (red, blue) or method not in METHODS or not 1 <= rnd <= 5:
        raise ValueError("Invalid winner, method or round")
    seed = int(arg("seed")) if arg("seed") else random.randrange(1_000_000)
    timeline = build_timeline(red, blue, winner, method, rnd, stats, styles, fights, seed)
    for corner, name in (("red", red), ("blue", blue)):
        timeline["profiles"][corner]["weight_class"] = get_weight_class(name, fights)[0]
    return timeline

def check_fight(args, fights):
    """Validated (fighter_a, fighter_b, method, round) from request values."""
    a, b = find_fighter(str(args.get("f1", "")), fights), find_fighter(str(args.get("f2", "")), fights)
    method, rnd = str(args.get("method", "")), int(args.get("round", 0))
    if a == b or method not in METHODS or not 1 <= rnd <= 5:
        raise ValueError("Invalid fighters, method or round")
    return a, b, method, rnd

def recommendations(args, fights, engine):
    """The rating of the watched fight (if given) and the current recommendation cards."""
    rating = recommender.current_rating(*check_fight(args, fights)) if args.get("f1") else 0
    return {"rating": rating, "recommendations": engine.recommend(recommender.load_feedback())}

def save_rating(args, fights, engine):
    if args.get("action") == "reset":
        recommender.reset()
    else:
        a, b, method, rnd = check_fight(args, fights)
        rating = int(args.get("rating", 0))
        if rating not in (-1, 0, 1):
            raise ValueError("Invalid rating")
        recommender.rate(a, b, method, rnd, int(args.get("seed", 0)), rating)
    return recommendations(args, fights, engine)

def main():
    fights = load_fights()
    model, state = load_model()
    stats = fighter_stats(fights)
    styles = build_styles(fights)
    engine = recommender.Recommender(fights, styles, model, state)
    names = sorted({f["fighter_a"] for f in fights} | {f["fighter_b"] for f in fights})
    options = "".join(f'<option value="{escape(n)}">' for n in names)

    class Handler(BaseHTTPRequestHandler):
        def send(self, status, content_type, body):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def send_json(self, make_body):
            try:
                body, status = make_body(), 200
            except (ValueError, KeyError, TypeError) as e:
                body, status = {"error": str(e)}, 400
            self.send(status, "application/json", json.dumps(body).encode())

        def do_POST(self):
            # requiring JSON stops other websites from posting ratings to this local server
            if urlparse(self.path).path != "/feedback" or self.headers.get("Content-Type") != "application/json":
                self.send_error(404)
                return
            length = min(int(self.headers.get("Content-Length", 0)), 10_000)
            raw = self.rfile.read(length)
            def make_body():
                args = json.loads(raw)
                if not isinstance(args, dict):
                    raise ValueError("Expected a JSON object")
                return save_rating(args, fights, engine)
            self.send_json(make_body)

        def do_GET(self):
            url = urlparse(self.path)
            query = parse_qs(url.query)
            if url.path == "/":
                f1 = query.get("f1", [""])[0].strip()
                f2 = query.get("f2", [""])[0].strip()
                result = render_result(f1, f2, fights, model, state, styles) if f1 and f2 else ""
                body = PAGE.format(f1=escape(f1), f2=escape(f2), options=options, result=result)
                self.send(200, "text/html; charset=utf-8", body.encode())
            elif url.path == "/timeline":
                self.send_json(lambda: make_timeline(query, fights, stats, styles))
            elif url.path == "/recommend":
                self.send_json(lambda: recommendations({k: v[0] for k, v in query.items()}, fights, engine))
            elif url.path.startswith("/static/"):
                path = os.path.realpath(os.path.join(STATIC_DIR, url.path[len("/static/"):]))
                if not path.startswith(STATIC_DIR + os.sep) or not os.path.isfile(path):
                    self.send_error(404)
                    return
                with open(path, "rb") as f:
                    content_type = CONTENT_TYPES.get(os.path.splitext(path)[1], "application/octet-stream")
                    self.send(200, content_type, f.read())
            else:
                self.send_error(404)

    print(f"Serving on http://{HOST}:{PORT}", flush=True)
    HTTPServer((HOST, PORT), Handler).serve_forever()

if __name__ == "__main__":
    main()
