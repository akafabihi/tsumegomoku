# Tsumegomoku

Offline-first 15×15 Gomoku & Renju tactical puzzle trainer, powered by **Rapfi 0.43.01** (mix9svq NNUE).

## Quick start

### 1. Run with live Rapfi (recommended, Linux)
```bash
python3 serve.py
```
Then open `http://127.0.0.1:8765/trainer.html`.

Options: `--port 8765`, `--threads 8`, `--hash 1G`.

### 2. Pure offline / static hosting (no server required)
Open `trainer/trainer.html` directly in your browser (or deploy on GitHub Pages — `index.html` redirects to `trainer/trainer.html`). All verified VCF/VCT puzzles work 100% offline.

## Contents
- `trainer/trainer.html` — Lichess-style dark/light Gomoku & Renju puzzle trainer
- `trainer/puzzles.js` — Verified exact VCF/VCT puzzles
- `trainer/rules.js` — Freestyle / Standard / Renju rules
- `serve.py` — Local HTTP server exposing live Rapfi analysis and `trainer/progress.json` sync
- `engine/` — Rapfi 0.43.01 binaries, configs, and mix9svq NNUE weights
