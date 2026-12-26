/*
 * Web Worker running official Rapfi 0.43.01 WASM (rapfi-single-simd128 + mix9svq NNUE).
 * Receives commands from rapfi_wasm.js and streams structured Multi-PV updates back.
 */
"use strict";

const N = 15;
const RULES = { freestyle: 0, standard: 1, renju: 4 };
const VALUE_MATE = 30000;
const MATE_THRESHOLD = VALUE_MATE - 500;

let inst = null;
let currentRule = null;
let activeJob = null;
let curBlock = null;
let blocksByDepth = new Map();

function coordToCell(x, ry) {
  return String.fromCharCode(97 + x) + String(N - ry);
}

function parseMovesStr(s) {
  const out = [];
  const toks = String(s || "").toLowerCase().match(/[a-o](?:1[0-5]|[1-9])/g) || [];
  for (const t of toks) {
    const x = t.charCodeAt(0) - 97;
    const y = parseInt(t.slice(1), 10) - 1;
    out.push([x, N - 1 - y]); // Rapfi uses y=0 top
  }
  return out;
}

function parseEval(raw) {
  const s = String(raw || "").trim();
  const m = s.match(/^([+-])M(\d+)$/i);
  if (m) {
    const plies = parseInt(m[2], 10);
    return { evalStr: m[1] + "M" + plies, mate: m[1] === "+" ? plies : -plies };
  }
  const n = parseInt(s, 10);
  if (!Number.isNaN(n)) {
    if (Math.abs(n) >= MATE_THRESHOLD) {
      const plies = Math.max(1, VALUE_MATE - Math.abs(n));
      return { evalStr: (n > 0 ? "+M" : "-M") + plies, mate: n > 0 ? plies : -plies };
    }
    return { evalStr: (n >= 0 ? "+" : "") + n, mate: null };
  }
  return { evalStr: s || "0", mate: null };
}

function emitLines(running, bestCoord) {
  if (!activeJob) return;
  let chosen = null;
  let maxDepth = -1;
  let maxFull = 0;
  for (const [, m] of blocksByDepth) {
    if (m.size > maxFull) maxFull = m.size;
  }
  for (const [d, m] of blocksByDepth) {
    if (m.size === maxFull && d > maxDepth) {
      maxDepth = d;
      chosen = m;
    }
  }
  const lines = [];
  if (chosen) {
    const keys = [...chosen.keys()].sort((a, b) => a - b);
    for (const k of keys) {
      const b = chosen.get(k);
      const pv = b.bestline || [];
      lines.push({
        move: pv[0] || bestCoord || "",
        eval: b.evalStr,
        mate: b.mate,
        winrate: b.winrate,
        pv,
        depth: b.depth,
        seldepth: b.seldepth,
        nodes: b.totalnodes || b.nodes || 0,
        time_ms: b.totaltime || 0,
        nps: b.speed || 0,
      });
    }
  }
  if (!lines.length && bestCoord) {
    lines.push({
      move: bestCoord, eval: "0", mate: null, winrate: 0.5,
      pv: [bestCoord], depth: 0, seldepth: 0, nodes: 0, time_ms: 0, nps: 0,
    });
  }
  self.postMessage({
    type: running ? "update" : "done",
    id: activeJob.id,
    kind: activeJob.kind,
    ok: true,
    running,
    move: bestCoord || (lines[0] ? lines[0].move : ""),
    lines,
  });
}

function onStdout(line) {
  const s = String(line || "").trim();
  if (!s) return;

  if (s.startsWith("INFO ")) {
    const rest = s.slice(5);
    if (rest.startsWith("PV ")) {
      const val = rest.slice(3).trim();
      if (val === "DONE") {
        if (curBlock && curBlock.pvIdx != null) {
          const d = curBlock.depth || 0;
          if (!blocksByDepth.has(d)) blocksByDepth.set(d, new Map());
          blocksByDepth.get(d).set(curBlock.pvIdx, curBlock);
          emitLines(true, null);
        }
        curBlock = null;
      } else {
        curBlock = { pvIdx: parseInt(val, 10) || 0, depth: 0, seldepth: 0, nodes: 0, totalnodes: 0, totaltime: 0, speed: 0, evalStr: "0", mate: null, winrate: 0.5, bestline: [] };
      }
      return;
    }
    if (!curBlock) return;
    const sp = rest.indexOf(" ");
    if (sp < 0) return;
    const key = rest.slice(0, sp), val = rest.slice(sp + 1).trim();
    if (key === "DEPTH") curBlock.depth = parseInt(val, 10) || 0;
    else if (key === "SELDEPTH") curBlock.seldepth = parseInt(val, 10) || 0;
    else if (key === "NODES") curBlock.nodes = parseInt(val, 10) || 0;
    else if (key === "TOTALNODES") curBlock.totalnodes = parseInt(val, 10) || 0;
    else if (key === "TOTALTIME") curBlock.totaltime = parseInt(val, 10) || 0;
    else if (key === "SPEED") curBlock.speed = parseInt(val, 10) || 0;
    else if (key === "WINRATE") curBlock.winrate = parseFloat(val) || 0.5;
    else if (key === "EVAL") {
      const pe = parseEval(val);
      curBlock.evalStr = pe.evalStr;
      curBlock.mate = pe.mate;
    } else if (key === "BESTLINE") {
      const pairs = val.match(/\d+,\d+/g) || [];
      curBlock.bestline = pairs.map((pr) => {
        const [x, ry] = pr.split(",").map(Number);
        return coordToCell(x, ry);
      });
    }
    return;
  }

  // Final move output: "x,y"
  const m = s.match(/^(\d+),(\d+)$/);
  if (m && activeJob) {
    const bestCell = coordToCell(parseInt(m[1], 10), parseInt(m[2], 10));
    emitLines(false, bestCell);
    activeJob = null;
  }
}

self.onerror = (msg, src, line) => {
  self.postMessage({ type: "error", error: `${msg || "worker error"} (${src || ""}:${line || 0})` });
};
self.onunhandledrejection = (e) => {
  self.postMessage({ type: "error", error: String(e && e.reason ? e.reason : e) });
};

function initEngine(wasmDir) {
  self.postMessage({ type: "status", text: "Loading Rapfi WASM…" });
  try {
    self.importScripts(wasmDir + "rapfi-single-simd128.js");
  } catch (err) {
    self.postMessage({ type: "error", error: "importScripts failed: " + String(err) });
    return;
  }
  if (typeof self.Rapfi !== "function") {
    self.postMessage({ type: "error", error: "Rapfi factory missing after importScripts" });
    return;
  }
  self.Rapfi({
    locateFile: (url) => wasmDir + (/^rapfi.*\.data$/.test(url) ? "rapfi.data" : url),
    onReceiveStdout: onStdout,
    onReceiveStderr: (e) => self.postMessage({ type: "stderr", text: String(e) }),
    onExit: (code) => self.postMessage({ type: "exit", code }),
    setStatus: (st) => {
      if (st) self.postMessage({ type: "status", text: st });
    },
  }).then((instance) => {
    inst = instance;
    inst.sendCommand("START 15");
    inst.sendCommand("INFO max_memory 67108864");
    inst.sendCommand("INFO show_detail 3");
    self.postMessage({ type: "ready" });
  }).catch((err) => {
    self.postMessage({ type: "error", error: String(err) });
  });
}

function runSearch(msg) {
  if (!inst) {
    self.postMessage({ type: "done", id: msg.id, kind: msg.kind, ok: false, error: "Rapfi WASM not ready" });
    return;
  }
  activeJob = { id: msg.id, kind: msg.kind };
  curBlock = null;
  blocksByDepth = new Map();

  const ruleId = RULES[msg.rule] != null ? RULES[msg.rule] : 1;
  if (currentRule !== ruleId) {
    inst.sendCommand("INFO rule " + ruleId);
    currentRule = ruleId;
  }

  const maxNodes = msg.nodes != null ? msg.nodes : 0;
  const maxMs = msg.ms != null ? msg.ms : (maxNodes > 0 ? 600000 : 30000);
  inst.sendCommand("INFO max_node " + maxNodes);
  inst.sendCommand("INFO timeout_turn " + maxMs);
  inst.sendCommand("INFO time_left " + Math.max(maxMs * 20, 600000));

  const coords = parseMovesStr(msg.moves);
  const sideToMove = coords.length % 2;
  const boardLines = ["YXBOARD"];
  for (let i = 0; i < coords.length; i++) {
    const [x, ry] = coords[i];
    const who = (i % 2 === sideToMove) ? 1 : 2;
    boardLines.push(`${x},${ry},${who}`);
  }
  boardLines.push("DONE");
  inst.sendCommand(boardLines.join("\n"));

  const lines = Math.max(1, Math.min(10, msg.lines || 1));
  inst.sendCommand("YXNBEST " + lines);
}

self.onmessage = (e) => {
  const msg = e.data || {};
  if (msg.type === "init") {
    initEngine(msg.wasmDir || "wasm/");
  } else if (msg.type === "search") {
    runSearch(msg);
  }
};
