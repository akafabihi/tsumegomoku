#!/usr/bin/env python3
"""
serve_trainer.py - local web server for the gomoku/renju puzzle trainer, with native Rapfi.

It serves the trainer folder (trainer.html, puzzles.js, rules.js) and answers these engine requests:

    GET /api/think?rule=standard&moves=h8f8i6&nodes=1000000   (or &ms=1500)
        -> {"ok": true, "move": "g8", "eval": "+M5", "mate": 5, "winrate": 1.0,
            "pv": ["g8", "f7", ...], "depth": 26, "nodes": 123456, "time_ms": 1490}
    GET /api/analyse?rule=standard&moves=h8f8i6&nodes=0&lines=3   -> {"ok": true, "id": 7}
        starts a search with 3 best lines, up to `nodes` (0 = until /api/stop)
    GET /api/status?id=7   -> {"running": true, "lines": [{move, eval, mate, winrate, pv, depth, ...}]}
    GET /api/stop

    GET  /api/progress   -> the saved progress, {"progress": {...}, "favorites": [...]}, or {} if none
    POST /api/progress   (JSON body of the same form) -> saves it to trainer/progress.json
        The page keeps your results and favourite puzzles in this file, so they survive clearing
        the browser and can be copied to another machine.

`moves` is the whole game from the empty board, Black first. The answer is for the side to move.
`mate` is in plies from the side to move: positive means the side to move makes five, negative
means it is mated, null means no forced result was found in the time given.

The engine is the native Rapfi release with its NNUE network (shared_assets/rapfi_release), driven
through the Engine class of shared_assets/rapfi_engine, the same code the puzzle pipeline uses.
One Rapfi process per rule is started on first use and kept. Requests are answered one at a time.

Run from the m,n,k Research folder:
    python3 15,15,5/gomoku-renju-training/code/serve_trainer.py [--port 8765] [--threads 8] [--hash 1G]
Everything stays on this machine: the server listens on 127.0.0.1 only.
"""

import argparse
import importlib.machinery
import importlib.util
import json
import os
import threading
import time
import types
import urllib.parse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
TRAINER_DIR = os.path.abspath(os.path.join(HERE, "trainer"))
PROGRESS_FILE = os.path.join(TRAINER_DIR, "progress.json")
PROGRESS_LOCK = threading.Lock()
RESULTS = ("solved", "retried", "failed")


def clean_progress(obj):
    """Keep only well-formed entries: puzzle key (src or id) -> result, and favourite puzzle keys."""
    if not isinstance(obj, dict):
        raise ValueError("progress must be a JSON object")
    prog = obj.get("progress") or {}
    favs = obj.get("favorites") or []
    if not isinstance(prog, dict) or not isinstance(favs, list):
        raise ValueError("progress must have a 'progress' object and a 'favorites' list")
    key_ok = lambda s: isinstance(s, str) and 1 <= len(s) <= 64 and all(c.isalnum() or c in "_-" for c in s)
    prog = {str(k): v for k, v in prog.items() if key_ok(str(k)) and v in RESULTS}
    favs = sorted({str(f) for f in favs if key_ok(str(f))})
    return {"version": 2, "progress": prog, "favorites": favs}
WRAPPER = os.path.abspath(os.path.join(HERE, "engine", "rapfi_engine"))

# Load shared_assets/rapfi_engine (a script without .py) as a module, to reuse its Engine class.
_loader = importlib.machinery.SourceFileLoader("rapfi_engine", WRAPPER)
_spec = importlib.util.spec_from_loader("rapfi_engine", _loader)
rapfi = importlib.util.module_from_spec(_spec)
_loader.exec_module(rapfi)

N = 15
MAX_MS = 30000


BIG = 2_000_000_000


def rec_out(rec, best=None):
    """One Rapfi line for the page, from the side to move's view."""
    pv = rec["pv"].split()
    if best and (not pv or pv[0] != best):  # the last INFO block can belong to an earlier best move
        pv = [best]
    return {"move": pv[0] if pv else best, "eval": rapfi.fmt_eval(rec),
            "mate": rec["mate_in_plies"] if rec["is_mate"] else None, "winrate": rec["winrate"],
            "pv": pv, "depth": rec["depth"], "seldepth": rec["seldepth"], "nodes": rec["nodes"],
            "time_ms": rec["time_ms"], "nps": rec["nps"]}


class Engines:
    """One Rapfi process per rule. Only one search runs at a time: a new request first stops a
    running analysis."""

    def __init__(self, threads, hash_bytes):
        self.threads, self.hash = threads, hash_bytes
        self.engines = {}
        self.lock = threading.Lock()       # held for the whole of one search
        self.ana = None                    # the running or last analysis (dict), see analyse()
        self.ana_engine = None
        self.ana_thread = None
        self.ana_id = 0

    def get(self, rule):
        if rule not in self.engines:
            args = types.SimpleNamespace(
                n=N, rule=rule, threads=self.threads, hash=self.hash, nodes=BIG,
                time=0, depth=0, nnue=True, verbose=False, binary=None)
            self.engines[rule] = rapfi.Engine(args)
        return self.engines[rule]

    @staticmethod
    def position(moves):
        cells = rapfi.parse_moves(moves, N) if moves else []
        return [(c, i % 2) for i, c in enumerate(cells)], len(cells) % 2  # stones, side (0 = Black)

    def stop_analysis(self):
        t = self.ana_thread
        # Repeat YXSTOP: one sent before Rapfi has started searching would be lost.
        while t and t.is_alive():
            self.ana_engine.send("YXSTOP")
            t.join(0.2)

    def think(self, rule, moves, nodes=None, ms=None):
        """One move for the side to move, limited by nodes or by milliseconds."""
        stones, side = self.position(moves)
        self.stop_analysis()
        with self.lock:
            eng = self.get(rule)
            eng.sync()
            eng.send(f"INFO TIMEOUT_TURN {ms if ms else BIG}")
            best, blocks = eng.search(stones, side, 1, nodes=nodes if nodes else BIG)
        out = {"ok": True, "move": rapfi.cell(*best), "eval": None, "mate": None, "winrate": None,
               "pv": [rapfi.cell(*best)], "depth": 0, "nodes": 0, "time_ms": 0}
        if blocks:
            out.update(rec_out(rapfi.block_to_record(blocks[-1], N), out["move"]))
        return out

    def analyse(self, rule, moves, nodes, lines):
        """Start an analysis with `lines` best lines, up to `nodes` (0 = until stopped).
        Returns its id. The page reads progress with status(id)."""
        stones, side = self.position(moves)
        self.stop_analysis()
        self.ana_id += 1
        ana = {"id": self.ana_id, "moves": moves, "running": True, "lines": {}, "best": None,
               "error": None, "nodes_limit": nodes}
        self.ana = ana
        eng = self.get(rule)
        self.ana_engine = eng

        def on_block(block):
            rec = rapfi.block_to_record(block, N)
            ana["lines"][block["pv_index"]] = rec_out(rec)

        def run():
            with self.lock:
                try:
                    eng.sync()
                    eng.send(f"INFO TIMEOUT_TURN {BIG}")
                    best, _ = eng.search(stones, side, lines, on_block=on_block, nodes=nodes if nodes else BIG)
                    ana["best"] = rapfi.cell(*best)
                except Exception as e:
                    ana["error"] = str(e)
                finally:
                    ana["running"] = False

        self.ana_thread = threading.Thread(target=run, daemon=True)
        self.ana_thread.start()
        return ana["id"]

    def status(self, aid):
        a = self.ana
        if not a or a["id"] != aid:
            return {"ok": False, "error": "no such analysis"}
        lines = [a["lines"][k] for k in sorted(a["lines"])]
        return {"ok": True, "id": a["id"], "running": a["running"], "best": a["best"],
                "error": a["error"], "lines": lines}

    def close(self):
        self.stop_analysis()
        for e in self.engines.values():
            e.close()


class Handler(SimpleHTTPRequestHandler):
    engines = None

    def log_message(self, fmt, *args):
        pass  # keep the terminal quiet

    def end_headers(self):
        # puzzles.js changes after every puzzle run, so the browser must not keep an old copy
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if urllib.parse.urlparse(self.path).path != "/api/progress":
            return self.send_json({"ok": False, "error": "unknown request"}, 404)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if n > 1_000_000:
                raise ValueError("progress file too large")
            data = clean_progress(json.loads(self.rfile.read(n) or b"{}"))
            data["saved"] = time.strftime("%Y-%m-%d %H:%M:%S")
            with PROGRESS_LOCK:  # write a temporary file, then rename it, so the file is never half-written
                tmp = PROGRESS_FILE + ".tmp"
                with open(tmp, "w") as f:
                    json.dump(data, f, indent=1)
                    f.write("\n")
                os.replace(tmp, PROGRESS_FILE)
            return self.send_json({"ok": True, "file": PROGRESS_FILE, "saved": data["saved"]})
        except Exception as e:
            return self.send_json({"ok": False, "error": str(e)}, 400)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if url.path == "/api/ping":
            return self.send_json({"ok": True, "engine": "rapfi"})
        if url.path == "/api/progress":
            with PROGRESS_LOCK:
                try:
                    with open(PROGRESS_FILE) as f:
                        data = clean_progress(json.load(f))
                except FileNotFoundError:
                    data = {}
                except Exception as e:
                    return self.send_json({"ok": False, "error": f"progress.json could not be read: {e}"}, 500)
            return self.send_json({"ok": True, "file": PROGRESS_FILE, **data})
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        try:
            rule = q.get("rule", "standard")
            if rule not in ("standard", "renju", "freestyle"):
                raise ValueError(f"unknown rule {rule}")
            moves = q.get("moves", "")
            if url.path == "/api/think":
                nodes = int(q["nodes"]) if q.get("nodes") else None
                ms = max(100, min(MAX_MS, int(q["ms"]))) if q.get("ms") and not nodes else None
                return self.send_json(self.engines.think(rule, moves, nodes=nodes, ms=ms or (None if nodes else 1500)))
            if url.path == "/api/analyse":
                nodes = max(0, int(q.get("nodes", "0")))
                lines = max(1, min(10, int(q.get("lines", "1"))))
                return self.send_json({"ok": True, "id": self.engines.analyse(rule, moves, nodes, lines)})
            if url.path == "/api/status":
                return self.send_json(self.engines.status(int(q.get("id", "0"))))
            if url.path == "/api/stop":
                self.engines.stop_analysis()
                return self.send_json({"ok": True})
        except Exception as e:  # report the problem to the page instead of dropping the request
            return self.send_json({"ok": False, "error": str(e)}, 400)
        return super().do_GET()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--hash", type=rapfi.parse_bytes, default=rapfi.parse_bytes("1G"))
    args = ap.parse_args()
    Handler.engines = Engines(args.threads, args.hash)
    server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=TRAINER_DIR))
    print(f"Trainer at http://127.0.0.1:{args.port}/trainer.html (Rapfi, {args.threads} threads)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        Handler.engines.close()


if __name__ == "__main__":
    main()
