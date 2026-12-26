# Tsumegomoku

**Tsumegomoku** (inspired by Go's *tsumego* and chess tactics trainers) is a 15x15 Gomoku and Renju tactical puzzle trainer focused on exact forced-win calculation. Every puzzle asks you to find the unique fastest forcing sequence (VCF: Victory by Continuous Fours, or VCT: Victory by Continuous Threats) against optimal defense, with every solution tree verified mathematically and cross-checked by **Rapfi 0.43.01** (`mix9svq` NNUE). It runs directly in your browser via WebAssembly (GitHub Pages / static HTTP) or with native multi-threaded Rapfi locally via `serve.py`.

In **Standard Gomoku**, both Black and White win by making an exact line of five stones (overlines of six or more do not count as a win). **Renju** balances Black's strong first-move advantage by forbidding Black from playing double-threes (3-3), double-fours (4-4), and overlines (6+), while White has no restrictions. Standard Gomoku puzzles are live now; Renju puzzles are supported in the trainer UI and rule engine, with the curated Renju puzzle set currently pending.

## Quick start

### 1. Browser / GitHub Pages (Rapfi WASM, zero install)
Deploy this repository with GitHub Pages (or run `python3 -m http.server 8000` in the repo root) and open `/` (`index.html`).
- Automatically loads **Rapfi 0.43.01 WASM** (`rapfi-single-simd128` + `mix9svq` NNUE) in a Web Worker for wrong-move refutations and live Multi-PV analysis.

### 2. Local native Rapfi (multi-threaded, fastest)
```bash
python3 serve.py
```
Then open `http://127.0.0.1:8765/`. It automatically uses native Rapfi (8 threads) and syncs your results to `trainer/progress.json`.

## Contents
- `index.html`: Lichess-style dark/light Gomoku & Renju puzzle trainer (desktop and mobile)
- `trainer/puzzles.js`: verified exact VCF/VCT puzzles
- `trainer/rules.js`: Freestyle, Standard, and Renju rules
- `trainer/rapfi_wasm.js` & `trainer/rapfi_worker.js`: browser Rapfi WASM Web Worker client
- `trainer/wasm/`: Rapfi 0.43.01 WASM binaries (`single-simd128`, `multi-simd128`) and `rapfi.data` (`mix9svq` NNUE)
- `serve.py` & `engine/`: local HTTP server and native Linux Rapfi binaries

## To-Do
- Opening trainer and interactive opening book explorer
- Curated Renju tactical puzzle set
- Documentation of the self-play and puzzle generation pipeline

## Acknowledgements & Credits

This project relies heavily on the work of the Gomoku/Renju engine community:

- **Rapfi** (by Haobin Duan / dblue, [github.com/dotb1ue](https://github.com/dotb1ue), and contributors; see `engine/rapfi_release/AUTHORS`, GPL-3.0):
  - The **Rapfi 0.43.01** engine and **mix9svq NNUE** networks (`Rapfi/eval/mix9svqnnue.cpp` and `mix9svq*.bin.lz4`) power puzzle generation, cross-checking, live Multi-PV analysis, and browser WASM refutations (including the Emscripten WASM build and `gomoku-calculator` worker protocol).
  - Exact VCF/VCT puzzle verification and solution-tree generation are built directly on Rapfi's core board, pattern, and move-generation implementation (`Rapfi/game/board.cpp`, `Rapfi/game/pattern.cpp`, and `Rapfi/game/movegen.cpp`, including Renju forbidden-point detection).
- **Pela 7.9** (by Petr Lastovicka, from **Piskvork** `source/pbrain/`):
  - Used during asymmetric self-play and puzzle-tree dataset generation to produce realistic, human-like tactical positions.

## License

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)** (or later, FSF-compatible). See [LICENSE](LICENSE) for the full license text.
