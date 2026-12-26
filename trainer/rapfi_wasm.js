/*
 * Browser client for Rapfi 0.43.01 WASM (rapfi_worker.js).
 * Drop-in fallback for trainer.html when local serve.py is not running (e.g. GitHub Pages).
 */
(() => {
  "use strict";

  const SCRIPT_DIR = new URL(".", (document.currentScript && document.currentScript.src) || location.href).href;
  let worker = null;
  let ready = false;
  let loading = false;
  let nextId = 1;
  let activeJob = null;
  let onStatusCb = null;
  let readyWaiters = [];
  const jobs = new Map();

  function spawnWorker() {
    if (worker) {
      try { worker.terminate(); } catch {}
      worker = null;
    }
    ready = false;
    loading = true;
    worker = new Worker(SCRIPT_DIR + "rapfi_worker.js");
    worker.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "status") {
        if (onStatusCb) onStatusCb({ ready: false, text: m.text });
      } else if (m.type === "ready") {
        ready = true;
        loading = false;
        if (onStatusCb) onStatusCb({ ready: true, text: "Rapfi WASM ready" });
        const ws = readyWaiters.splice(0);
        ws.forEach((fn) => fn(true));
      } else if (m.type === "error") {
        loading = false;
        if (onStatusCb) onStatusCb({ ready: false, text: "Rapfi WASM failed: " + m.error });
        const ws = readyWaiters.splice(0);
        ws.forEach((fn) => fn(false));
      } else if (m.type === "update" || m.type === "done") {
        const j = jobs.get(m.id);
        if (!j) return;
        j.running = !!m.running;
        j.lines = m.lines || [];
        j.move = m.move || (j.lines[0] ? j.lines[0].move : "");
        j.ok = m.ok !== false;
        j.error = m.error || null;
        if (m.type === "done") {
          if (activeJob && activeJob.id === m.id) activeJob = null;
          if (j.resolve) {
            const top = j.lines[0] || { move: j.move, eval: "0", mate: null, winrate: 0.5, pv: [j.move], depth: 0, seldepth: 0, nodes: 0, time_ms: 0, nps: 0 };
            j.resolve(j.ok ? { ok: true, ...top, move: j.move || top.move } : { ok: false, error: j.error || "search failed" });
            j.resolve = null;
          }
        }
      }
    };
    worker.onerror = (err) => {
      loading = false;
      console.error("[RapfiWasm] worker error:", err);
      const detail = err && err.message ? err.message : (err && err.filename ? err.filename : "check browser console");
      if (onStatusCb) onStatusCb({ ready: false, text: "Rapfi WASM error: " + detail });
      const ws = readyWaiters.splice(0);
      ws.forEach((fn) => fn(false));
    };
    worker.postMessage({ type: "init", wasmDir: SCRIPT_DIR + "wasm/" });
  }

  function ensureReady() {
    if (ready) return Promise.resolve(true);
    if (!loading && !worker) spawnWorker();
    return new Promise((resolve) => readyWaiters.push(resolve));
  }

  function stop() {
    if (activeJob) {
      const j = jobs.get(activeJob.id);
      if (j) {
        j.running = false;
        if (j.resolve) {
          j.resolve({ ok: false, error: "stopped" });
          j.resolve = null;
        }
      }
      activeJob = null;
      // Single-threaded WASM blocks inside search; terminate & respawn cleanly (same as Gomocalc)
      spawnWorker();
    }
    return Promise.resolve({ ok: true });
  }

  async function think({ rule = "standard", moves = "", ms = 1500, nodes = 0 }) {
    if (activeJob) stop();
    const ok = await ensureReady();
    if (!ok) return { ok: false, error: "Rapfi WASM unavailable" };
    const id = nextId++;
    return new Promise((resolve) => {
      const job = { id, kind: "think", running: true, lines: [], move: "", ok: true, resolve };
      jobs.set(id, job);
      activeJob = job;
      worker.postMessage({ type: "search", id, kind: "think", rule, moves, ms, nodes, lines: 1 });
    });
  }

  async function analyse({ rule = "standard", moves = "", nodes = 0, lines = 3 }) {
    if (activeJob) stop();
    const ok = await ensureReady();
    if (!ok) return { ok: false, error: "Rapfi WASM unavailable" };
    const id = nextId++;
    const job = { id, kind: "analyse", running: true, lines: [], move: "", ok: true, resolve: null };
    jobs.set(id, job);
    activeJob = job;
    // Cap browser WASM "unlimited" analysis at 30s per position so it doesn't spin forever
    const ms = nodes > 0 ? 600000 : 30000;
    worker.postMessage({ type: "search", id, kind: "analyse", rule, moves, ms, nodes, lines });
    return { ok: true, id };
  }

  function status(id) {
    const j = jobs.get(id);
    if (!j) return Promise.resolve({ ok: false, error: "unknown search" });
    return Promise.resolve({ ok: j.ok, running: j.running, lines: j.lines });
  }

  function init(cb) {
    onStatusCb = cb || null;
    if (location.protocol === "file:") {
      if (onStatusCb) onStatusCb({ ready: false, text: "Open via HTTP/GitHub Pages for Rapfi WASM" });
      return Promise.resolve(false);
    }
    return ensureReady();
  }

  window.RapfiWasm = {
    init,
    isReady: () => ready,
    think,
    analyse,
    status,
    stop,
  };
})();
