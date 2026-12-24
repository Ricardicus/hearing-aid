"""Loopback server for testing the static app with bundled models."""

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        try:
            # Transformers.js probes file sizes with a one-byte range. The
            # standard handler sends the whole file, which the client cancels.
            if self.headers.get("Range") == "bytes=0-0":
                path = Path(self.translate_path(self.path))
                if path.is_file() and (size := path.stat().st_size):
                    with path.open("rb") as source:
                        first = source.read(1)
                    self.send_response(206)
                    self.send_header("Content-Type", self.guess_type(str(path)))
                    self.send_header("Content-Range", f"bytes 0-0/{size}")
                    self.send_header("Content-Length", "1")
                    self.end_headers()
                    self.wfile.write(first)
                    return
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            # Stop and reload can also cancel a full model download.
            self.close_connection = True


if __name__ == "__main__":
    handler = partial(Handler, directory=str(Path(__file__).resolve().parent / "site"))
    with ThreadingHTTPServer(("127.0.0.1", 8787), handler) as server:
        print("http://127.0.0.1:8787/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
