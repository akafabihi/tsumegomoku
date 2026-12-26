# Tsumegomoku

Offline-first 15×15 Gomoku & Renju tactical puzzle trainer and analysis board, powered by **Rapfi 0.43.01** (mix9svq NNUE) and **Pela 7.9** (standalone WebAssembly).

## Quick start

### 1. Run with live Rapfi (recommended, Linux)
```bash
python3 serve.py
```
Then open:
- **Puzzle Trainer:** `http://127.0.0.1:8765/trainer.html`
- **Analysis & Play vs Pela 7.9:** `http://127.0.0.1:8765/gomoku_board.html`

Options: `--port 8765`, `--threads 8`, `--hash 1G`.

### 2. Pure offline / static hosting (no server required)
Open `trainer/trainer.html` or `trainer/gomoku_board.html` directly in your browser (or deploy on GitHub Pages — `index.html` redirects to `trainer/trainer.html`).
- All verified VCF/VCT puzzles work 100% offline.
- Playing vs **Pela 7.9 (WASM)** and browsing `.txt`/`.csv` game trees work 100% offline.

## Contents
- `trainer/trainer.html` — Lichess-style dark/light Gomoku & Renju puzzle trainer
- `trainer/gomoku_board.html` — Play vs Pela 7.9 (WASM), live Rapfi analysis, and multi-file Game / Opening Book Tree explorer
- `trainer/puzzles.js` — Verified exact VCF/VCT puzzles
- `trainer/pela.wasm` & `trainer/pela_wasm_b64.js` — Standalone Pela 7.9 WebAssembly engine
- `serve.py` — Local HTTP server exposing live Rapfi analysis and `trainer/progress.json` sync
- `engine/` — Rapfi 0.43.01 binaries, configs, and mix9svq NNUE weights
