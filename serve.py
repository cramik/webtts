import argparse
import functools
import http.server
import threading
from pathlib import Path


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        super().end_headers()

    def log_message(self, *args):
        pass


def start_server(directory: str, port: int):
    handler = functools.partial(Handler, directory=str(directory))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Serve the repo with COOP/COEP headers for SharedArrayBuffer.")
    ap.add_argument("--root", default=str(Path(__file__).resolve().parent))
    ap.add_argument("--port", type=int, default=8931)
    args = ap.parse_args()
    httpd = start_server(args.root, args.port)
    print(f"serving {args.root} at http://127.0.0.1:{args.port}/ (ctrl-c to stop)")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
