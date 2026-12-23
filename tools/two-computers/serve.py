# Serves the game in ./game on this computer only (http://localhost:8000/). Browsers allow the crypto co-op needs on
# localhost, so no certificate is needed. Python 3, nothing else. Ctrl+C (or closing the window) stops it.
import functools, http.server, os, sys, webbrowser

PORT = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8000)  # start.sh 8080 --no-browser
GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'game')

class Handler(http.server.SimpleHTTPRequestHandler):
    # set here, not read from the system: Windows can map .js to text/plain, and the browser then refuses the game's scripts
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript',
                      '.json': 'application/json', '.png': 'image/png', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm'}

server = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), functools.partial(Handler, directory=GAME))
url = f'http://localhost:{PORT}/'
print(f'Ishi-heri Flying Taxi! Open {url} (Ctrl+C or close this window to stop)')
if '--no-browser' not in sys.argv: webbrowser.open(url)
try: server.serve_forever()
except KeyboardInterrupt: pass
