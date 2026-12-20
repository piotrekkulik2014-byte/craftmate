#!/usr/bin/env python3
# Projektant strony Craftmate – mały serwer tylko na tym komputerze (127.0.0.1).
# Pokazuje stronę z folderu site/ i projektanta; „Zapisz” w projektancie nadpisuje WYŁĄCZNIE site/wyglad.css.
# Strona na GitHubie zmieni się dopiero po wysłaniu (wyslij-na-github.command).
import http.server, os, socket, sys, threading, webbrowser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSS = os.path.join(ROOT, 'site', 'wyglad.css')


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')  # zawsze świeży wyglad.css
        super().end_headers()

    def do_POST(self):
        if self.path != '/zapisz':
            return self.send_error(404)
        n = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(n).decode('utf-8')
        if ':root' not in body or len(body) > 200_000:
            return self.send_error(400, 'to nie wygląda na wyglad.css')
        with open(CSS + '.kopia', 'w', encoding='utf-8') as f:  # poprzednia wersja, gdyby coś poszło nie tak
            f.write(open(CSS, encoding='utf-8').read())
        with open(CSS, 'w', encoding='utf-8') as f:
            f.write(body)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'ok')

    def log_message(self, *a):
        pass


def free_port(start=8765):
    for p in range(start, start + 50):
        with socket.socket() as s:
            try:
                s.bind(('127.0.0.1', p))
                return p
            except OSError:
                continue
    return 0


port = free_port()
srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), H)
url = f'http://127.0.0.1:{port}/projekt-strony/projektant.html'
print('Projektant strony:', url)
print('Zamknij to okno (albo Ctrl+C), kiedy skończysz.')
threading.Timer(0.6, lambda: webbrowser.open(url)).start()
try:
    srv.serve_forever()
except KeyboardInterrupt:
    sys.exit(0)
