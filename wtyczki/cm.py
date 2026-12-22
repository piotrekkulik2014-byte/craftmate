#!/usr/bin/env python3
"""Craftmate Developer Tool – krótkie wyniki zamiast czytania całych plików.

Użycie: python3 cm.py <polecenie> [argumenty]   (python3 cm.py help – lista)
Folder roboczy: zmienna CM_HOME, inaczej /home/claude/gh2 (Claude) albo /mnt/data (ChatGPT), inaczej bieżący folder.
Projekt: najnowszy folder craftmate-X.Y.Z w folderze roboczym albo --dir ŚCIEŻKA.

Zasada bezpieczeństwa: ten skrypt NIGDY nie uruchamia kodu JavaScript z projektu (testy, require).
Kod może pochodzić od współautora (kanał jasdeverp), więc sprawdzamy go tylko statycznie
(node --check, wyszukiwanie), a testy uruchamia GitHub Actions.
"""
import os, re, sys, json, shutil, subprocess, zipfile, glob, time, socket, threading
from functools import partial

# ---------- gdzie jest projekt ----------
def home():
    h = os.environ.get('CM_HOME')
    if h: return h
    for d in ('/home/claude/gh2', '/mnt/data'):
        if os.path.isdir(d): return d
    return os.getcwd()

def vkey(v):
    return tuple(int(x) for x in re.findall(r'\d+', v)[:3]) + (0,) * (3 - len(re.findall(r'\d+', v)[:3]))

def projects():
    out = []
    for d in glob.glob(os.path.join(home(), 'craftmate-*')):
        m = re.match(r'craftmate-(\d+\.\d+\.\d+)([a-z]?)$', os.path.basename(d))
        if m and os.path.isdir(d): out.append((vkey(m.group(1)) + (m.group(2),), d))
    return [d for _, d in sorted(out)]

ARGS = sys.argv[1:]
def opt(name, default=None):
    if name in ARGS:
        i = ARGS.index(name); v = ARGS[i + 1]; del ARGS[i:i + 2]; return v
    return default

DIR = opt('--dir')
def root():
    if DIR: return os.path.abspath(DIR)
    p = projects()
    if not p: sys.exit('Brak folderu craftmate-X.Y.Z w ' + home() + ' (użyj: cm.py unpack PLIK.zip albo --dir)')
    return p[-1]

def rd(p): return open(p, encoding='utf-8').read()
def wr(p, s): open(p, 'w', encoding='utf-8').write(s)
def cut(s, n=160): s = s.rstrip('\n'); return s if len(s) <= n else s[:n] + '…'
SKIP = {'node_modules', '.git', 'dist', 'out'}

def files(base, exts=None):
    for d, ds, fs in os.walk(base):
        ds[:] = [x for x in ds if x not in SKIP]
        for f in fs:
            if exts is None or f.endswith(exts): yield os.path.join(d, f)

# ---------- polecenia ----------
def c_state():
    """Wersja, kanał, co dalej na planie, ostatnie zmiany – na start sesji."""
    r = root(); w = rd(os.path.join(r, 'WYDANIE.txt'))
    g = lambda k: (re.search(rf'^{k}:\s*(.+)$', w, re.M) or [None, '–'])[1]
    print('Projekt:', r)
    print('rodzaj:', g('rodzaj'), '| wersja:', g('wersja'), '| kanał:', g('kanal') if 'kanal:' in w else 'main')
    m = re.search(r'^# Co nowego.*?(?=^# Wcześniej|\Z)', w, re.M | re.S)
    if m: print(cut(m.group(0).strip(), 700))
    d = rd(os.path.join(r, 'app/core/defaults.js'))
    for v, what, st in re.findall(r"\{ v: '([^']+)', what: '([^']+)', status: '(next|planned)'", d)[:6]:
        print(f'  plan {v} [{st}]: {cut(what, 110)}')
    print('Wcześniejsze foldery:', ', '.join(os.path.basename(p) for p in projects()[-4:]))

def map_lines(r, sub='app'):
    out = []
    for p in sorted(files(os.path.join(r, sub), ('.js', '.html', '.css', '.py', '.yml'))):
        if '/vendor/' in p: continue
        s = rd(p); n = s.count('\n') + 1
        names = re.findall(r'^(?:async )?function (\w+)|^const (\w+) = (?:async )?\(|^\s{0,2}(\w+): (?:async )?(?:function|\()', s, re.M)
        names = [a or b or c for a, b, c in names][:8]
        out.append(f'{os.path.relpath(p, r):48} {n:6}  {", ".join(names)}')
    return out

def c_map():
    """Mapa projektu: pliki JS/HTML z liczbą linii i głównymi nazwami (bez czytania całości)."""
    print('\n'.join(map_lines(root(), ARGS[0] if ARGS else 'app')))

def zipdir(src, z, top):
    """ZIP z jednym folderem na górze i stałymi datami (bez zbędnych zmian w git)."""
    with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as f:
        for p in sorted(files(src)):
            zi = zipfile.ZipInfo(os.path.join(top, os.path.relpath(p, src)), (2026, 1, 1, 0, 0, 0))
            zi.external_attr = (0o755 if p.endswith('.py') else 0o644) << 16; zi.compress_type = zipfile.ZIP_DEFLATED
            f.writestr(zi, open(p, 'rb').read())

def c_wtyczki():
    """Buduje wtyczki do pobrania (Claude .skill i ChatGPT .zip, lekka i pełna) do site/wtyczki/ i odświeża ich wiedzę."""
    r = root(); src = os.path.join(r, 'wtyczki')
    if not os.path.isdir(src): print('brak folderu wtyczki/ – pomijam'); return True
    w = rd(os.path.join(r, 'WYDANIE.txt')); v = (re.search(r'^wersja:\s*(\S+)', w, re.M) or [0, '?'])[1]
    ref = os.path.join(src, 'pelna', 'references'); os.makedirs(ref, exist_ok=True)
    wr(os.path.join(ref, 'MAPA.md'), f'# Mapa plików – Craftmate {v}\n(plik, linie, główne funkcje; wygenerowane przez cm.py)\n\n```\n'
       + '\n'.join(map_lines(r, 'app') + map_lines(r, 'build') + map_lines(r, 'site') + map_lines(r, '.github')) + '\n```\n')
    d = rd(os.path.join(r, 'app/core/defaults.js'))
    rows = re.findall(r"\{ v: '([^']+)', what: '([^']+)', status: '(\w+)'", d)
    wr(os.path.join(ref, 'PLAN.md'), f'# Plan do 4.0 – stan z wersji {v}\n\n| wersja | co | status |\n|---|---|---|\n'
       + ''.join(f'| {a} | {b} | {c} |\n' for a, b, c in rows))
    out = os.path.join(r, 'site', 'wtyczki'); os.makedirs(out, exist_ok=True)
    tmp = os.path.join('/tmp', f'cm-wtyczki-{os.getpid()}')
    for kind, name in (('lekka', 'craftmate-dev'), ('pelna', 'craftmate-dev-pelna')):
        b = os.path.join(tmp, name); shutil.rmtree(b, ignore_errors=True)
        shutil.copytree(os.path.join(src, kind), b)
        os.makedirs(os.path.join(b, 'scripts'), exist_ok=True); shutil.copy(os.path.join(src, 'cm.py'), os.path.join(b, 'scripts', 'cm.py'))
        zipdir(b, os.path.join(out, f'{name}-claude.skill'), name)
        zipdir(b, os.path.join(out, f'{name}-chatgpt.zip'), name)
    shutil.rmtree(tmp, ignore_errors=True)
    wr(os.path.join(out, 'wersja.json'), json.dumps({'wersja': v}) + '\n')
    for f in sorted(os.listdir(out)): print(f'  site/wtyczki/{f:34} {os.path.getsize(os.path.join(out, f)) // 1024 + 1} KB')
    return True

def c_find():
    """Szukanie: cm.py find REGEX [ścieżka] [-C 2] [-n 40] – przycięte linie, bez node_modules."""
    ctx = int(opt('-C', '0')); lim = int(opt('-n', '40'))
    if not ARGS: sys.exit('cm.py find REGEX [ścieżka]')
    rx = re.compile(ARGS[0]); r = root(); base = os.path.join(r, ARGS[1]) if len(ARGS) > 1 else r
    hits = 0
    for p in sorted(files(base) if os.path.isdir(base) else [base]):
        if p.endswith(('.png', '.zip', '.dmg', '.jar', '.ico', '.icns', '.lock')) or 'package-lock' in p: continue
        try: L = rd(p).split('\n')
        except Exception: continue
        for i, l in enumerate(L):
            if rx.search(l):
                hits += 1
                if hits > lim: print(f'… więcej niż {lim} trafień – zawęź'); return
                rel = os.path.relpath(p, r)
                for j in range(max(0, i - ctx), min(len(L), i + ctx + 1)):
                    print(f'{rel}:{j + 1}{":" if j == i else "-"} {cut(L[j].strip())}')
                if ctx: print('--')
    if not hits: print('brak trafień')

def c_show():
    """Fragment pliku: cm.py show PLIK OD [ILE=40]."""
    r = root(); p = os.path.join(r, ARGS[0]); a = int(ARGS[1]) if len(ARGS) > 1 else 1; n = int(ARGS[2]) if len(ARGS) > 2 else 40
    L = rd(p).split('\n')
    for i in range(a - 1, min(len(L), a - 1 + n)): print(f'{i + 1:5} {cut(L[i], 220)}')

PL = re.compile('[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]')
def i18n_keys(r):
    src = rd(os.path.join(r, 'app/ui/i18n.js'))
    keys = set(m.group(1).replace("\\'", "'") for m in re.finditer(r"^\s*\['((?:[^'\\]|\\.)*)',", src, re.M))
    pats = [re.compile(m.group(1)) for m in re.finditer(r"^\s*\[/((?:[^/\\]|\\.)+)/[a-z]*,", src, re.M)]
    return keys, pats

def c_i18n():
    """Polskie napisy w app/ui/index.html bez tłumaczenia (to samo, co sprawdza test t12 w CI)."""
    r = root(); keys, pats = i18n_keys(r); miss = []; texts = []
    for f in ('index.html', 'podglad.html'):  # okno i podgląd – jak test t12
        s = rd(os.path.join(r, 'app/ui', f))
        s = re.sub(r'<(script|style|svg|code|textarea|symbol)\b[\s\S]*?</\1>', '\n', s, flags=re.I)
        texts += re.findall(r'(?:placeholder|title|label)="([^"]*)"', s) + re.sub(r'<[^>]+>', '\n', s).split('\n')
    # eksperymenty i plan do 4.0 z defaults.js (czytane jako tekst, bez uruchamiania)
    d = rd(os.path.join(r, 'app/core/defaults.js'))
    texts += [m.group(2).replace("\\'", "'") for m in re.finditer(r"\b(name|desc|howto|what): '((?:[^'\\]|\\.)*)'(?! \+)", d)]  # sklejane ' + ' pomija
    for m in re.finditer(r"ideas: \[([^\]]*)\]", d): texts += [x.replace("\\'", "'") for x in re.findall(r"'((?:[^'\\]|\\.)*)'", m.group(1))]
    GAME = re.compile(r'^(np\. |e\.g\. )?(zbuduj|dodaj do listy|hej )')
    for t in texts:
        if GAME.match(t.strip()): continue
        t = re.sub(r'\s+', ' ', t.replace('&amp;', '&')).strip()
        if t and PL.search(t) and t not in keys and not any(p.fullmatch(t) for p in pats): miss.append(t)
    miss = sorted(set(miss))
    print('i18n OK – wszystkie napisy mają tłumaczenie' if not miss else f'BRAK TŁUMACZEŃ ({len(miss)}):')
    for t in miss[:30]: print('  ', cut(t))
    # wiersze i18n muszą mieć 4 języki
    bad = [cut(l.strip(), 90) for l in rd(os.path.join(r, 'app/ui/i18n.js')).split('\n')
           if re.match(r"^\s*\['", l) and l.rstrip().endswith('],') and len(re.findall(r"'(?:[^'\\]|\\.)*'", l)) not in (4,)]
    if bad: print(f'Wiersze bez 4 języków ({len(bad)}):'); [print('  ', b) for b in bad[:10]]
    return not miss

def c_syntax():
    """node --check na wszystkich plikach .js (tylko składnia, nic nie uruchamia)."""
    r = root(); bad = 0; n = 0
    node = shutil.which('node')
    if not node: print('brak node – pomijam'); return True
    for p in files(os.path.join(r, 'app'), ('.js',)):
        n += 1
        res = subprocess.run([node, '--check', p], capture_output=True, text=True)
        if res.returncode: bad += 1; print('BŁĄD', os.path.relpath(p, r), cut(res.stderr.strip().split('\n')[-1]))
    for p in files(os.path.join(r, 'build'), ('.js',)):
        n += 1; res = subprocess.run([node, '--check', p], capture_output=True, text=True)
        if res.returncode: bad += 1; print('BŁĄD', os.path.relpath(p, r))
    print(f'składnia: {n - bad}/{n} plików OK'); return not bad

def c_check():
    """Wszystko przed paczką: składnia, tłumaczenia, WYDANIE, spójność numerów planu."""
    r = root(); ok = c_syntax() & c_i18n()
    w = rd(os.path.join(r, 'WYDANIE.txt'))
    if re.search(r'^kanal:\s*jasdeverp', w, re.M): print('UWAGA: WYDANIE ma „kanal: jasdeverp” – z tej paczki to nie może iść'); ok = False
    v = (re.search(r'^wersja:\s*(\S+)', w, re.M) or [0, ''])[1]
    if v and f'Craftmate {v}' not in w: print('UWAGA: brak sekcji „Co nowego – Craftmate', v + '”'); ok = False
    d = rd(os.path.join(r, 'app/core/defaults.js')); s = rd(os.path.join(r, 'site/index.html'))
    nd = re.search(r"v: '([^']+)'[^\n]*status: 'next'", d); ns = re.search(r"\['([^']+)', 'next'", s)
    if nd and ns and nd.group(1) != ns.group(1): print('UWAGA: „następna” w aplikacji', nd.group(1), '≠ na stronie', ns.group(1)); ok = False
    if nd and v and vkey(nd.group(1)) <= vkey(v): print(f'UWAGA: „następna” ({nd.group(1)}) nie jest po wydawanej {v} – użyj cm.py bump'); ok = False
    print('GOTOWE DO PACZKI' if ok else 'POPRAW POWYŻSZE'); return ok

def nextv(v, kind):
    a, b, c = vkey(v)[:3]
    return {'poprawka': f'{a}.{b}.{c + 1}', 'aktualizacja': f'{a}.{b + 1}.0', 'duza': f'{a + 1}.0.0'}[kind]

def c_new():
    """Nowa wersja: cm.py new [poprawka|aktualizacja|duza] [--v X.Y.Z] "punkt 1" "punkt 2"…
    Kopiuje najnowszy folder do craftmate-NOWA, wpisuje WYDANIE i przesuwa „następną” wersję planu, jeśli koliduje."""
    want = opt('--v'); kind = ARGS.pop(0) if ARGS and ARGS[0] in ('poprawka', 'aktualizacja', 'duza') else 'poprawka'
    src = root(); w = rd(os.path.join(src, 'WYDANIE.txt'))
    old = (re.search(r'^wersja:\s*(\S+)', w, re.M) or [0, os.path.basename(src).split('-')[1]])[1]
    v = want or nextv(old, kind); dst = os.path.join(home(), f'craftmate-{v}')
    # numer nie może zająć wersji zaplanowanej na drodze do 4.0 (np. 3.7 = Windows)
    plan = re.findall(r"\{ v: '([^']+)', what: '([^']+)', status: 'planned'", rd(os.path.join(src, 'app/core/defaults.js')))
    for pv, what in plan:
        pk = vkey(pv)
        if not want and (pk == vkey(v) or (pv.count('.') == 1 and pk[:2] == vkey(v)[:2])):
            sys.exit(f'{v} to wersja z planu ({pv}: {cut(what, 70)}). Użyj „poprawka” albo podaj --v X.Y.Z')
    if os.path.exists(dst): sys.exit(f'{dst} już istnieje (wersja zajęta – podaj --v)')
    shutil.copytree(src, dst, ignore=shutil.ignore_patterns('node_modules', '*.kopia'))
    pts = ARGS or ['(uzupełnij)']
    body = '\n'.join('- ' + p for p in pts)
    w2 = re.sub(r'^rodzaj:.*$', f'rodzaj: {kind}', w, count=1, flags=re.M)
    w2 = re.sub(r'^wersja:.*$', f'wersja: {v}', w2, count=1, flags=re.M) if re.search(r'^wersja:', w2, re.M) else w2.replace(f'rodzaj: {kind}', f'rodzaj: {kind}\nwersja: {v}', 1)
    w2 = w2.replace('# Co nowego – ', f'# Co nowego – Craftmate {v}\n{body}\n\n# Wcześniej – ', 1).replace('# Wcześniej – Craftmate Craftmate', '# Wcześniej – Craftmate')
    w2 = re.sub(r'# Wcześniej – (Craftmate [\d.]+)', r'# Wcześniej – \1', w2)
    wr(os.path.join(dst, 'WYDANIE.txt'), w2)
    # plan: „następna” nie może mieć numeru wydawanej albo niższego
    d = rd(os.path.join(dst, 'app/core/defaults.js')); m = re.search(r"v: '([^']+)'([^\n]*)status: 'next'", d)
    if m and vkey(m.group(1)) <= vkey(v):
        nv = nextv(v, 'poprawka'); ov = m.group(1)
        wr(os.path.join(dst, 'app/core/defaults.js'), d.replace(f"v: '{ov}'", f"v: '{nv}'", 1))
        sp = os.path.join(dst, 'site/index.html'); wr(sp, rd(sp).replace(f"['{ov}', 'next'", f"['{nv}', 'next'", 1))
        pp = os.path.join(dst, 'PLAN-4.0.md');
        if os.path.exists(pp): wr(pp, rd(pp).replace(ov, nv))
        name = re.search(r"what: '([^:']+)", m.group(0) + d[m.end():m.end() + 200]) or re.search(r"what: '([^:']+)", d[m.start():])
        wr(os.path.join(dst, 'WYDANIE.txt'), rd(os.path.join(dst, 'WYDANIE.txt')).replace(body, body + f'\n- {name.group(1) if name else "Następna"} przesunięty na {nv}', 1))
        print(f'plan: następna {ov} → {nv}')
    print('Nowy folder:', dst)

def c_notes():
    """Dopisz punkt do „Co nowego” bieżącej wersji: cm.py notes "tekst" ["tekst2"]."""
    r = root(); p = os.path.join(r, 'WYDANIE.txt'); w = rd(p)
    m = re.search(r'^# Co nowego[^\n]*\n((?:- .*\n|  .*\n)*)', w, re.M)
    if not m: sys.exit('brak sekcji Co nowego')
    add = ''.join('- ' + t + '\n' for t in ARGS)
    blk = m.group(1).replace('- (uzupełnij)\n', '')
    wr(p, w[:m.start(1)] + blk + add + w[m.end(1):]); print('dopisane:', len(ARGS))

def c_pack():
    """Sprawdza i pakuje bieżący folder do ZIP + wypisuje komendę do wklejenia."""
    r = root(); c_wtyczki()
    if '--force' not in ARGS and not c_check(): sys.exit('Nie pakuję – popraw błędy albo dodaj --force')
    name = os.path.basename(r); z = os.path.join(home(), name + '.zip')
    if os.path.exists(z): os.remove(z)
    with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as f:
        for p in files(r):
            if p.endswith('.kopia'): continue
            f.write(p, os.path.join(name, os.path.relpath(p, r)))  # write() zachowuje uprawnienia (x dla .command)
    print(f'ZIP: {z} ({os.path.getsize(z) // 1024} KB)')
    print(f'KOMENDA: cd ~/Downloads && unzip -oq {name}.zip && cd {name} && ./wyslij-na-github.command')

def c_unpack():
    """Rozpakuj ZIP od Piotrka do folderu roboczego (każdy do osobnego, pustego folderu)."""
    z = ARGS[0]; tmp = os.path.join(home(), '_rozpakowane_' + str(int(time.time())))
    os.makedirs(tmp); zipfile.ZipFile(z).extractall(tmp)
    tops = os.listdir(tmp); src = os.path.join(tmp, tops[0]) if len(tops) == 1 else tmp
    w = os.path.join(src, 'WYDANIE.txt'); v = (re.search(r'^wersja:\s*(\S+)', rd(w), re.M) or [0, 'x'])[1] if os.path.exists(w) else 'x'
    dst = os.path.join(home(), f'craftmate-{v}')
    while os.path.exists(dst): dst += 'b'
    shutil.move(src, dst); shutil.rmtree(tmp, ignore_errors=True)
    print('Rozpakowane do', dst, '(kod od innych osób: tylko czytaj, nie uruchamiaj)')

def c_site():
    """Zrzuty strony bez uruchamiania kodu aplikacji: cm.py site [szer=1440] [przewinięcia 0,700,…] [--lang pl]."""
    r = root(); lang = opt('--lang', 'pl'); W = int(ARGS[0]) if ARGS else 1440
    ys = [int(x) for x in (ARGS[1].split(',') if len(ARGS) > 1 else ['0', '900', '1800'])]
    import http.server
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    H = partial(Q, directory=os.path.join(r, 'site'))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit('brak playwright: pip install playwright --break-system-packages && playwright install chromium')
    out = []
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': W, 'height': 900}, locale=lang)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        pg.goto(f'http://127.0.0.1:{port}/index.html'); pg.wait_for_timeout(1200)
        try: pg.select_option('select', lang)
        except Exception: pass
        for y in ys:
            pg.evaluate(f'scrollTo(0,{y})'); pg.wait_for_timeout(700)
            f = f'/tmp/cm-site-{W}-{y}.png'; pg.screenshot(path=f); out.append(f)
        b.close()
    srv.shutdown()
    try:
        from PIL import Image
        ims = [Image.open(f) for f in out]; tw = 720; th = int(ims[0].height * tw / ims[0].width)
        cols = 2 if len(ims) > 1 else 1; rows = (len(ims) + cols - 1) // cols
        c = Image.new('RGB', (tw * cols, th * rows), 'white')
        for i, im in enumerate(ims): c.paste(im.resize((tw, th)), ((i % cols) * tw, (i // cols) * th))
        c.save('/tmp/cm-site.png'); print('podgląd: /tmp/cm-site.png (jeden obrazek – obejrzyj Read)')
    except ImportError:
        print('zrzuty:', *out)
    print('błędy JS:', errs[:5] if errs else 'brak')

def c_diff():
    """Różnice między dwoma wersjami: cm.py diff STARY_FOLDER [NOWY] – lista plików i liczba linii."""
    a = os.path.join(home(), ARGS[0]) if not os.path.isabs(ARGS[0]) else ARGS[0]; b = root() if len(ARGS) < 2 else os.path.join(home(), ARGS[1])
    import difflib
    fa = {os.path.relpath(p, a) for p in files(a)}; fb = {os.path.relpath(p, b) for p in files(b)}
    for f in sorted(fb - fa): print('+ nowy  ', f)
    for f in sorted(fa - fb): print('- usunięty', f)
    for f in sorted(fa & fb):
        try: x, y = rd(os.path.join(a, f)).split('\n'), rd(os.path.join(b, f)).split('\n')
        except Exception: continue
        if x != y:
            d = list(difflib.unified_diff(x, y, lineterm='', n=0)); plus = sum(1 for l in d if l.startswith('+') and not l.startswith('+++'))
            print(f'~ {f}  +{plus} -{sum(1 for l in d if l.startswith("-") and not l.startswith("---"))}')
            if '-v' in sys.argv: [print('   ', cut(l)) for l in d[2:30]]

def c_help():
    print(__doc__)
    for k, f in CMDS.items(): print(f'  {k:8} {(f.__doc__ or "").strip().splitlines()[0]}')

CMDS = {'state': c_state, 'map': c_map, 'find': c_find, 'show': c_show, 'i18n': c_i18n, 'syntax': c_syntax,
        'check': c_check, 'new': c_new, 'notes': c_notes, 'pack': c_pack, 'unpack': c_unpack, 'site': c_site,
        'diff': c_diff, 'wtyczki': c_wtyczki, 'help': c_help}
if __name__ == '__main__':
    import signal; signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    cmd = ARGS.pop(0) if ARGS else 'help'
    if cmd not in CMDS: print('Nieznane polecenie:', cmd); c_help(); sys.exit(1)
    r = CMDS[cmd]()
    if r is False: sys.exit(1)
