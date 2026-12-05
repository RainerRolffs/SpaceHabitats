# Serves the site locally, as GitHub Pages serves it after the workflow assembled it (see pages.py):
# the files of docs, and under py/ the model from the repository root, so a change of the model shows at once.
#   python docs/serve.py [port]      default port 8765, then open http://localhost:8765
import functools
import http.server
import os
import sys
import urllib.parse

import pages


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        self.serveModel() or super().do_GET()

    def do_HEAD(self):
        self.serveModel() or super().do_HEAD()

    def serveModel(self):
        """Answers a request for py/manifest.json or a model module. False for every other address."""
        path = urllib.parse.urlsplit(self.path).path
        if not path.startswith("/py/"):
            return False
        name = path[len("/py/"):]
        if name == "manifest.json":
            body, kind = pages.manifest(), "application/json"
        elif name in pages.MODEL_FILES:
            body, kind = pages.modelSource(name), "text/x-python; charset=utf-8"
        else:
            self.send_error(404)
            return True
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)
        return True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    handler = functools.partial(Handler, directory=pages.DOCS)
    with http.server.ThreadingHTTPServer(("", port), handler) as server:
        print("Serving the site on http://localhost:%d (model %s). Stop with Ctrl+C." % (port, pages.modelHash()))
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
