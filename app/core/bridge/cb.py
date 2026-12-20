#!/usr/bin/env python3
"""
cb.py — most Claude'a (czat w aplikacji Claude) do bota w aplikacji Craftmate (Mac). Wgrywa go aplikacja.

  cb.py wait [s]                       czekaj na zdarzenia dla Ciebie (jedna kolejka; max ~170 s na wywołanie)
  cb.py bot state                      co bot robi, po co, dla kogo + sytuacja (HP, pozycja, wrogowie, ekwipunek)
  cb.py bot say 'tekst'                powiedz na czacie jako <Claude> (jeden głos — bot i Ty mówicie tą samą kolejką)
  cb.py bot do '{"do":"dig","pos":[x,y,z]}' [--wait]          jedna prosta czynność (zadanie w mózgu bota)
  cb.py bot plan '{"goal":"...","steps":[...]}' | @plik.json [--wait]   plan z prostych czynności
  cb.py bot job '{"kind":"collect","args":{"count":32}}' [--wait]     gotowe zadanie
  cb.py bot query '{"q":"building"}'   model świata: block, area, find, buildings, building, rooms, changes,
                                       temp, places, chests, trails, forests, summary, detect
  cb.py bot jobs | cancel [id|all] | confirm yes|no
  cb.py bot send '{"op":...}'          dowolna operacja (lista: cb.py bot send '{"op":"?"}')
  cb.py bot view [top|side] [owner|bot|base|x,y,z] [r]     obrazek PNG świata (otwórz plik jak obrazek)
  cb.py events [n] [--all]             ostatnie zdarzenia bota
  cb.py report [godziny]               raport sesji do CraftmateBridge/sesje/
  cb.py status                         stan bota z pliku (bez pytania bota)
  cb.py dev                            tryb dewelopera: gdzie jest kod i co się przeładowuje
  cb.py stop-listening                 wyłącz wskaźnik „Claude słucha”

Folder mostu: $CLAUDE_BRIDGE albo ~/mnt/CraftmateBridge, ~/CraftmateBridge.
"""
import glob
import json
import os
import sys
import time
import uuid

# zdarzenia, które Cię budzą (reszta: cb.py events --all)
WAKE = {"chat", "gain", "todo", "view", "selftest", "think", "job_done", "bot_died", "bot_ready", "bot_kicked", "confirm_needed", "plugin_error", "reflex", "building"}


def bridge_dir():
    env = os.environ.get("CLAUDE_BRIDGE")
    if env:
        return env
    for p in ("~/mnt/CraftmateBridge", "~/CraftmateBridge"):
        p = os.path.expanduser(p)
        if os.path.isdir(os.path.join(p, "bot")):
            return p
    sys.exit("Nie znalazłem folderu CraftmateBridge – podłącz go do czatu (+ → Dodaj folder) i uruchom bota w aplikacji Craftmate")


B = bridge_dir()
BOT = os.path.join(B, "bot")
STATE = os.path.join(BOT, ".cb_stan.json")
FILES = {"bot": os.path.join(BOT, "events.jsonl")}


def load_state():
    try:
        with open(STATE) as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(s):
    with open(STATE, "w") as f:
        json.dump(s, f)


def touch_listening():
    with open(os.path.join(B, "listening"), "w") as f:
        f.write(str(int(time.time() * 1000)))


def send(payload, timeout=60, base=None):
    base = base or BOT
    if isinstance(payload, str):
        if payload.startswith("@"):
            with open(payload[1:], encoding="utf-8") as f:
                payload = f.read()
        obj = json.loads(payload)
    else:
        obj = payload
    rid = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    inbox = os.path.join(base, "inbox")
    tmp = os.path.join(inbox, rid + ".part")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False))
    os.replace(tmp, os.path.join(inbox, rid + ".json"))
    out = os.path.join(base, "outbox", rid + ".json")
    t0 = time.time()
    while time.time() - t0 < timeout:
        if os.path.exists(out):
            time.sleep(0.05)
            try:
                with open(out, encoding="utf-8") as f:
                    return f.read()
            except Exception:
                time.sleep(0.2)
                continue
        time.sleep(0.1)
    return json.dumps({"ok": False, "error": "TIMEOUT — bot nie odpowiedział (nie działa? gra w menu?)", "id": rid})


def wants(ev, src, show_all):
    if show_all:
        return True
    t = ev.get("type")
    if t not in WAKE:
        return False
    if t == "job_done":  # wynik Twoich zadań + każda porażka; udane zadania bota z szybkich komend — bez budzenia
        return ev.get("by") == "sonnet" or not ev.get("ok")
    if t == "reflex":  # tylko groźne odruchy (walka to codzienność)
        return ev.get("kind") in ("lawa", "tonę", "uciekam", "creeper")
    return True


def read_new(state, show_all):
    evs = []
    for key, path in FILES.items():
        if not os.path.exists(path):
            state[key] = 0
            continue
        size = os.path.getsize(path)
        off = state.get(key)
        if off is None or off > size:
            off = size if off is None else 0
        if size == off:
            state[key] = off
            continue
        with open(path, "rb") as f:
            f.seek(off)
            chunk = f.read()
        nl = chunk.rfind(b"\n")
        if nl < 0:
            continue
        state[key] = off + nl + 1
        for line in chunk[: nl + 1].decode("utf-8", "replace").splitlines():
            try:
                ev = json.loads(line)
            except Exception:
                continue
            if wants(ev, key, show_all):
                evs.append(ev)
    evs.sort(key=lambda e: e.get("t", 0))
    return evs


def short(ev):
    """Zdarzenie w skrócie (mniej tokenów)."""
    e = {k: v for k, v in ev.items() if k not in ("seq", "source")}
    e["t"] = time.strftime("%H:%M:%S", time.localtime(ev.get("t", 0) / 1000))
    if e.get("type") == "chat":
        st = e.pop("state", None) or {}
        e["bot"] = st.get("text")
        sit = e.pop("situation", None) or {}
        e["sit"] = {k: sit.get(k) for k in ("pos", "hp", "food", "night", "enemies", "in_building") if k in sit}
        e["inv"] = sit.get("inv")
    return e


def wait(seconds, show_all):
    state = load_state()
    if not state:
        read_new(state, show_all)  # pierwszy raz: pomiń stare
    save_state(state)
    t0 = time.time()
    last = 0
    while time.time() - t0 < seconds:
        if time.time() - last > 10:
            touch_listening()
            last = time.time()
        evs = read_new(state, show_all)
        save_state(state)
        if evs:
            for ev in evs:
                print(json.dumps(short(ev), ensure_ascii=False))
            return
        time.sleep(0.4)
    print("TIMEOUT (brak zdarzeń) — wywołaj wait ponownie")


def arg_json(i, default=None):
    if len(sys.argv) <= i:
        return default
    a = sys.argv[i]
    if a.startswith("@"):
        with open(a[1:], encoding="utf-8") as f:
            return json.load(f)
    return json.loads(a)


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    cmd = sys.argv[1]
    if cmd != "stop-listening":
        try:
            touch_listening()  # każde użycie = Claude jest przy grze (bot nie mówi wtedy „nie mam głowy do rozmowy”)
        except Exception:
            pass
    waitflag = "--wait" in sys.argv
    if waitflag:
        sys.argv.remove("--wait")
    if cmd == "bot":
        sub = sys.argv[2] if len(sys.argv) > 2 else "state"
        if sub == "send":
            print(send(arg_json(3), float(sys.argv[4]) if len(sys.argv) > 4 else 60))
        elif sub == "say":
            print(send({"op": "say", "text": sys.argv[3]}, 20))
        elif sub == "state":
            print(send({"op": "state"}, 20))
        elif sub in ("do", "plan", "job"):
            q = arg_json(3, {})
            q["op"] = sub
            if waitflag:
                q["wait"] = 55000
            print(send(q, 62))
        elif sub == "query":
            print(send(dict(arg_json(3, {}), op="query"), 30))
        elif sub == "jobs":
            print(send({"op": "jobs"}, 20))
        elif sub == "cancel":
            a = sys.argv[3] if len(sys.argv) > 3 else "all"
            print(send({"op": "cancel", "id": int(a) if a.isdigit() else "all"}, 20))
        elif sub == "confirm":
            print(send({"op": "confirm", "yes": (sys.argv[3] if len(sys.argv) > 3 else "yes") in ("yes", "tak")}, 20))
        elif sub == "view":
            mode = sys.argv[3] if len(sys.argv) > 3 else "top"
            at = sys.argv[4] if len(sys.argv) > 4 else "owner"
            if "," in at:
                at = [int(float(v)) for v in at.split(",")]
            r = int(sys.argv[5]) if len(sys.argv) > 5 else (32 if mode == "top" else 16)
            print(send({"op": "view", "mode": mode, "at": at, "r": r}, 60))
        elif sub == "js":
            print(send({"op": "js", "code": sys.argv[3]}, 60))
        else:
            print(send({"op": sub}, 30))
    elif cmd == "wait":
        nums = [a for a in sys.argv[2:] if a.replace(".", "").isdigit()]
        wait(float(nums[0]) if nums else 165, "--all" in sys.argv)
    elif cmd == "events":
        n = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else 20
        p = FILES["bot"]
        lines = open(p, encoding="utf-8", errors="replace").readlines() if os.path.exists(p) else []
        out = []
        for l in reversed(lines):
            try:
                e = json.loads(l)
            except Exception:
                continue
            if "--all" in sys.argv or wants(e, "bot", False):
                out.append(json.dumps(short(e), ensure_ascii=False))
            if len(out) >= n:
                break
        print("\n".join(reversed(out)))
    elif cmd == "dev":
        kod = os.path.join(B, "kod")
        if os.path.isdir(kod):
            print("Tryb dewelopera WŁĄCZONY. Kod: " + kod)
            print("  core/v2/lib/*.js  – rdzeń bota (po zapisie bot przeładuje się sam, gdy nic nie robi)")
            print("  core/v2/plugins/*.js, wtyczki/ (" + os.path.join(B, "wtyczki") + ") – wtyczki, wczytywane od razu")
            print("  core/*.js – myśliciel, most, łączenie (przeładowanie: cb.py bot restart)")
            print("  ui/ – okno aplikacji (przeładowuje się samo)")
            print("Przed zmianą: node --check plik.js. Po zmianie sprawdź log: tail -20 " + os.path.join(BOT, "bot-log.txt"))
        else:
            print("Tryb dewelopera wyłączony – Piotrek włącza go w aplikacji: Zachowanie → Tryb dewelopera.")
    elif cmd == "status":
        with open(os.path.join(BOT, "status.json"), encoding="utf-8") as f:
            st = json.load(f)
        st["_age_s"] = round(time.time() - st.get("t", 0) / 1000, 1)
        print(json.dumps(st, ensure_ascii=False))
    elif cmd == "report":
        hours = float(sys.argv[2]) if len(sys.argv) > 2 else 6
        since = (time.time() - hours * 3600) * 1000
        evs = []
        p = FILES["bot"]
        if os.path.exists(p):
            for line in open(p, encoding="utf-8", errors="replace"):
                try:
                    e = json.loads(line)
                except Exception:
                    continue
                if e.get("t", 0) >= since:
                    evs.append(e)
        ts = lambda e: time.strftime("%H:%M:%S", time.localtime(e.get("t", 0) / 1000))
        out = ["# Raport sesji " + time.strftime("%Y-%m-%d %H:%M"), "", "## Rozmowa"]
        for e in evs:
            if e.get("type") == "chat":
                out.append(f"- {ts(e)} **{e.get('player')}**: {e.get('text')}" + (" _(szybka komenda)_" if e.get("handled") else ""))
            elif e.get("type") == "bot_say":
                out.append(f"- {ts(e)} _Claude_: {e.get('text')}")
        out += ["", "## Zadania, śmierci, odruchy"]
        for e in evs:
            if e.get("type") in ("job_done", "bot_died", "reflex", "think", "bot_kicked", "building", "confirm_needed"):
                d = {k: v for k, v in e.items() if k not in ("seq", "t", "source", "type", "situation")}
                out.append(f"- {ts(e)} {e['type']}: {json.dumps(d, ensure_ascii=False)[:220]}")
        out += ["", "## Błędy z logu bota"]
        lp = os.path.join(BOT, "bot-log.txt")
        if os.path.exists(lp):
            errs = [l.rstrip() for l in open(lp, encoding="utf-8", errors="replace") if any(k in l for k in ("Błąd", "błąd", "uncaught", "unhandled", "Wyrzucony"))]
            out += ["- " + l[:200] for l in errs[-40:]] or ["- brak"]
        out += ["", "## Do ulepszenia", "- "]
        os.makedirs(os.path.join(B, "sesje"), exist_ok=True)
        fn = os.path.join(B, "sesje", time.strftime("%Y-%m-%d_%H%M") + ".md")
        with open(fn, "w", encoding="utf-8") as f:
            f.write("\n".join(out) + "\n")
        print("Zapisano:", fn)
    elif cmd == "stop-listening":
        with open(os.path.join(B, "listening"), "w") as f:
            f.write("0")
        try:
            os.utime(os.path.join(B, "listening"), (0, 0))
        except Exception:
            pass
        print("OK")
    else:
        print(__doc__)


if __name__ == "__main__":
    main()
