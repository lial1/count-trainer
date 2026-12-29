"""Launch the local static copy without exposing the project directory."""
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'public'
handler = partial(SimpleHTTPRequestHandler, directory=str(root))
try:
    server = ThreadingHTTPServer(('127.0.0.1', 4173), handler)
except OSError:
    server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
with server:
    address = 'http://127.0.0.1:%d/' % server.server_port
    print('True Count is running at', address)
    print('Keep this window open while playing. Press Ctrl+C to stop.')
    webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
