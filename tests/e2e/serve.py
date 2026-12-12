# minimal SPA server that mimics vercel.json (/admin -> index.html)
import http.server, os, sys
import os
root = os.environ.get('DIST', 'dist')  # build output to serve
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=root, **k)
    def do_GET(s):
        if s.path.split('?')[0].rstrip('/') == '/admin': s.path = '/index.html'
        return super().do_GET()
    def log_message(s, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('E2E_PORT', '4173'))), H).serve_forever()
