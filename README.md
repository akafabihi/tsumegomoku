# Tsumegomoku

15×15 Gomoku & Renju tactical puzzle trainer powered by **Rapfi 0.43.01** (`mix9svq` NNUE) — runs **directly in the browser via WebAssembly** on GitHub Pages, or with **native multi-threaded Rapfi** locally via `serve.py`.

## Quick start

### 1. Browser / GitHub Pages (Rapfi WASM — zero install)
Deploy this repository with GitHub Pages (or run `python3 -m http.server 8000` in the repo root) and open `index.html`.
- Automatically loads **Rapfi 0.43.01 WASM** (`rapfi-single-simd128` + `mix9svq` NNUE) in a Web Worker for wrong-move refutations and live Multi-PV analysis.

### 2. Local native Rapfi (multi-threaded, fastest)
```bash
python3 serve.py
```
Then open `http://127.0.0.1:8765/trainer.html`. Automatically uses native Rapfi (8 threads) and syncs progress to `trainer/progress.json`.

## Contents
- `index.html` — Redirects to `trainer/trainer.html`
- `trainer/trainer.html` — Lichess-style dark/light Gomoku & Renju puzzle trainer
- `trainer/puzzles.js` — Verified exact VCF/VCT puzzles
- `trainer/rules.js` — Freestyle / Standard / Renju rules
- `trainer/rapfi_wasm.js` & `trainer/rapfi_worker.js` — Browser Rapfi WASM Web Worker client
- `trainer/wasm/` — Rapfi 0.43.01 WASM binaries (`single-simd128`, `multi-simd128`) & `rapfi.data` (`mix9svq` NNUE)
- `serve.py` & `engine/` — Local HTTP server + native Linux Rapfi binaries
