from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

from model import load_model
from simulate import N_TRIALS, load_fights, simulate

HOST, PORT = "127.0.0.1", 8000

PAGE = """<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UFC Fight Simulator</title>
<style>
  body {{ font-family: system-ui, sans-serif; max-width: 640px; margin: 40px auto; padding: 0 16px; }}
  input, button {{ font-size: 16px; padding: 8px; margin: 0 8px 8px 0; }}
  table {{ border-collapse: collapse; width: 100%; }}
  th, td {{ text-align: left; padding: 8px; border-bottom: 1px solid #ddd; }}
  .error {{ color: #b00020; }}
</style>
<h1>UFC Fight Simulator</h1>
<form>
  <input name="f1" list="fighters" placeholder="Fighter 1" value="{f1}" required>
  <input name="f2" list="fighters" placeholder="Fighter 2" value="{f2}" required>
  <button>Simulate</button>
</form>
<datalist id="fighters">{options}</datalist>
{result}
"""

def render_result(f1, f2, fights, model, state):
    try:
        weight_class, results = simulate(f1, f2, fights, model, state)
    except (ValueError, KeyError) as e:
        return f'<p class="error">{escape(str(e))}</p>'
    rows = "".join(
        f"<tr><td>{prob:.1%}</td><td>{escape(winner)}</td><td>{escape(method)}</td><td>{rnd}</td></tr>"
        for prob, winner, method, rnd in results
    )
    return (f"<h2>Weight class: {escape(weight_class)}</h2>"
            f"<p>Top {len(results)} outcomes from {N_TRIALS:,} simulated bouts</p>"
            f"<table><tr><th>Probability</th><th>Winner</th><th>Method</th><th>Round</th></tr>{rows}</table>")

def main():
    fights = load_fights()
    model, state = load_model()
    names = sorted({f["fighter_a"] for f in fights} | {f["fighter_b"] for f in fights})
    options = "".join(f'<option value="{escape(n)}">' for n in names)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            url = urlparse(self.path)
            if url.path != "/":
                self.send_error(404)
                return
            query = parse_qs(url.query)
            f1 = query.get("f1", [""])[0].strip()
            f2 = query.get("f2", [""])[0].strip()
            result = render_result(f1, f2, fights, model, state) if f1 and f2 else ""
            body = PAGE.format(f1=escape(f1), f2=escape(f2), options=options, result=result).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    print(f"Serving on http://{HOST}:{PORT}", flush=True)
    HTTPServer((HOST, PORT), Handler).serve_forever()

if __name__ == "__main__":
    main()
