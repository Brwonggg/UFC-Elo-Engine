import json, os, random
from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

from model import load_model
from simulate import N_TRIALS, find_fighter, load_fights, simulate
from styles import build_styles
from timeline import build_timeline, fighter_stats

HOST, PORT = "127.0.0.1", 8000
STATIC_DIR = os.path.join(os.path.dirname(os.path.realpath(__file__)), "static")
CONTENT_TYPES = {".js": "text/javascript", ".css": "text/css"}
METHODS = ("KO/TKO", "Submission", "Decision")

PAGE = """<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UFC Fight Simulator</title>
<style>
  body {{ font-family: system-ui, sans-serif; max-width: 900px; margin: 40px auto; padding: 0 16px; }}
  input, button {{ font-size: 16px; padding: 8px; margin: 0 8px 8px 0; }}
  table {{ border-collapse: collapse; width: 100%; }}
  th, td {{ text-align: left; padding: 8px; border-bottom: 1px solid #ddd; }}
  td button {{ font-size: 14px; padding: 4px 10px; margin: 0; }}
  .error {{ color: #b00020; }}
</style>
<script type="importmap">
{{"imports": {{"three": "/static/vendor/three.module.js",
              "three/addons/": "/static/vendor/addons/",
              "cannon-es": "/static/vendor/cannon-es.js"}}}}
</script>
<script type="module" src="/static/fight.js"></script>
<h1>UFC Fight Simulator</h1>
<form>
  <input name="f1" list="fighters" placeholder="Fighter 1 (red)" value="{f1}" required>
  <input name="f2" list="fighters" placeholder="Fighter 2 (blue)" value="{f2}" required>
  <button>Simulate</button>
</form>
<datalist id="fighters">{options}</datalist>
{result}
<div id="viewer"></div>
"""

def render_result(f1, f2, fights, model, state):
    try:
        weight_class, results = simulate(f1, f2, fights, model, state)
    except (ValueError, KeyError) as e:
        return f'<p class="error">{escape(str(e))}</p>'
    rows = "".join(
        f"<tr><td>{prob:.1%}</td><td>{escape(winner)}</td><td>{escape(method)}</td><td>{rnd}</td>"
        f'<td><button class="play" data-winner="{escape(winner)}" data-method="{escape(method)}"'
        f' data-round="{rnd}">Play</button></td></tr>'
        for prob, winner, method, rnd in results
    )
    return (f"<h2>Weight class: {escape(weight_class)}</h2>"
            f"<p>Top {len(results)} outcomes from {N_TRIALS:,} simulated bouts</p>"
            f"<table><tr><th>Probability</th><th>Winner</th><th>Method</th><th>Round</th><th>Watch</th></tr>"
            f"{rows}</table>")

def make_timeline(query, fights, stats, styles):
    arg = lambda k: query.get(k, [""])[0].strip()
    red, blue = find_fighter(arg("f1"), fights), find_fighter(arg("f2"), fights)
    winner = find_fighter(arg("winner"), fights)
    method, rnd = arg("method"), int(arg("round"))
    if winner not in (red, blue) or method not in METHODS or not 1 <= rnd <= 5:
        raise ValueError("Invalid winner, method or round")
    seed = int(arg("seed")) if arg("seed") else random.randrange(1_000_000)
    return build_timeline(red, blue, winner, method, rnd, stats, styles, fights, seed)

def main():
    fights = load_fights()
    model, state = load_model()
    stats = fighter_stats(fights)
    styles = build_styles(fights)
    names = sorted({f["fighter_a"] for f in fights} | {f["fighter_b"] for f in fights})
    options = "".join(f'<option value="{escape(n)}">' for n in names)

    class Handler(BaseHTTPRequestHandler):
        def send(self, status, content_type, body):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            url = urlparse(self.path)
            query = parse_qs(url.query)
            if url.path == "/":
                f1 = query.get("f1", [""])[0].strip()
                f2 = query.get("f2", [""])[0].strip()
                result = render_result(f1, f2, fights, model, state) if f1 and f2 else ""
                body = PAGE.format(f1=escape(f1), f2=escape(f2), options=options, result=result)
                self.send(200, "text/html; charset=utf-8", body.encode())
            elif url.path == "/timeline":
                try:
                    body, status = make_timeline(query, fights, stats, styles), 200
                except (ValueError, KeyError) as e:
                    body, status = {"error": str(e)}, 400
                self.send(status, "application/json", json.dumps(body).encode())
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
