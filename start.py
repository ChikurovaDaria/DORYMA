from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Timer
import argparse
import webbrowser

site = Path(__file__).resolve().parent / "site"
parser = argparse.ArgumentParser(description="DORUMA local preview")
parser.add_argument("--port", type=int, default=8765)
parser.add_argument("--no-browser", action="store_true")
args = parser.parse_args()

class SiteHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".glb": "model/gltf-binary",
        ".webp": "image/webp",
        ".ttf": "font/ttf",
    }

with ThreadingHTTPServer(("127.0.0.1", args.port), partial(SiteHandler, directory=site)) as server:
    url = f"http://127.0.0.1:{server.server_port}/"
    print(f"DORUMA — {url}", flush=True)
    if not args.no_browser:
        Timer(0.35, webbrowser.open, args=(url,)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
