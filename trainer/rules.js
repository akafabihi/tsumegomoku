// Rule engine for gomoku (standard, freestyle) and renju, for the puzzle trainer.
//
// Board: an Int8Array of n*n cells, index v = y*n + x, with 0 = empty, 1 = black, 2 = white.
// y = 0 is the bottom row (row 1 in our notation "h8"), x = 0 is column a.
//
// Rules:
//   freestyle: five or more in a row wins, for both colours.
//   standard : exactly five wins, for both colours; six or more is allowed but does not win.
//   renju    : White wins with five or more. Black wins only with exactly five.
//              Black may not play an overline (6+), a double four or a double three,
//              unless the move makes an exact five, which always wins.
//
// The double-three test follows the international renju rules: a three counts only if it can
// become a straight four (a four with two winning points) by a move that is itself not
// forbidden. That makes the test recursive, as in Rapfi.
//
// Works in the browser (window.Rules) and in Node (module.exports).
(function (root) {
  "use strict";

  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

  const inside = (n, x, y) => x >= 0 && y >= 0 && x < n && y < n;

  // Length of the run of colour c through (x, y) along (dx, dy). (x, y) must hold c.
  function runLen(b, n, x, y, dx, dy, c) {
    let len = 1, i = x + dx, j = y + dy;
    while (inside(n, i, j) && b[j * n + i] === c) { len++; i += dx; j += dy; }
    i = x - dx; j = y - dy;
    while (inside(n, i, j) && b[j * n + i] === c) { len++; i -= dx; j -= dy; }
    return len;
  }

  // Does the stone of colour c that stands on (x, y) win under this rule?
  function isWin(b, n, x, y, c, rule) {
    for (const [dx, dy] of DIRS) {
      const len = runLen(b, n, x, y, dx, dy, c);
      if (rule === "freestyle" && len >= 5) return true;
      if (rule === "standard" && len === 5) return true;
      if (rule === "renju" && (c === WHITE ? len >= 5 : len === 5)) return true;
    }
    return false;
  }

  // Would colour c win by playing the empty point (x, y)?
  function winsAt(b, n, x, y, c, rule) {
    const v = y * n + x;
    if (b[v] !== EMPTY) return false;
    b[v] = c;
    const w = isWin(b, n, x, y, c, rule);
    b[v] = EMPTY;
    return w;
  }

  // ---------- renju, Black only ----------

  // With a black stone on p = (x, y): the points q on the line (dx, dy) where one more black stone
  // makes an exact five that contains p. Returns their offsets k (q = p + k * dir).
  function fivePointsInDir(b, n, x, y, dx, dy) {
    const ks = [];
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const qx = x + k * dx, qy = y + k * dy;
      if (!inside(n, qx, qy)) continue;
      const q = qy * n + qx;
      if (b[q] !== EMPTY) continue;
      b[q] = BLACK;
      if (runLen(b, n, x, y, dx, dy, BLACK) === 5) ks.push(k);
      b[q] = EMPTY;
    }
    return ks;
  }

  // Number of fours that the black stone on p forms along one line. A straight four has two
  // winning points exactly 5 apart and counts as one four. Any other pair of winning points on
  // the same line belongs to two different fours (for example X.XpX.X), which is a double four.
  function foursInDir(b, n, x, y, dx, dy) {
    const ks = fivePointsInDir(b, n, x, y, dx, dy);
    if (ks.length === 2 && Math.abs(ks[0] - ks[1]) === 5) return 1;
    return ks.length;
  }

  // With a black stone on p: is the run of black through p along the line a straight four,
  // that is 4 stones with an empty point at each end, where each end gives an exact five?
  function isStraightFour(b, n, x, y, dx, dy) {
    if (runLen(b, n, x, y, dx, dy, BLACK) !== 4) return false;
    let i = x, j = y;
    while (inside(n, i + dx, j + dy) && b[(j + dy) * n + i + dx] === BLACK) { i += dx; j += dy; }
    const ax = i + dx, ay = j + dy;            // point after the run
    i = x; j = y;
    while (inside(n, i - dx, j - dy) && b[(j - dy) * n + i - dx] === BLACK) { i -= dx; j -= dy; }
    const bx = i - dx, by = j - dy;            // point before the run
    const endOk = (ex, ey, ox, oy) =>
      inside(n, ex, ey) && b[ey * n + ex] === EMPTY &&
      !(inside(n, ox, oy) && b[oy * n + ox] === BLACK); // a black stone beyond would make six
    return endOk(ax, ay, ax + dx, ay + dy) && endOk(bx, by, bx - dx, by - dy);
  }

  // With a black stone on p: does p form a real three along the line? That is, is there an
  // empty point q on the line such that black on q makes a straight four through p, and q is
  // not itself a forbidden point?
  function isRealThreeInDir(b, n, x, y, dx, dy) {
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const qx = x + k * dx, qy = y + k * dy;
      if (!inside(n, qx, qy)) continue;
      const q = qy * n + qx;
      if (b[q] !== EMPTY) continue;
      b[q] = BLACK;
      const straight = isStraightFour(b, n, x, y, dx, dy);
      // As in Rapfi: a point that already makes five in another line does not complete a three.
      // This only matters when Black has a five on the board, so it never changes real play.
      const five = straight && DIRS.some(([ex, ey]) => runLen(b, n, qx, qy, ex, ey, BLACK) === 5);
      b[q] = EMPTY;
      if (straight && !five && !isForbidden(b, n, qx, qy)) return true;
    }
    return false;
  }

  // Is the empty point (x, y) forbidden for Black under renju rules?
  function isForbidden(b, n, x, y) {
    const v = y * n + x;
    if (b[v] !== EMPTY) return false;
    b[v] = BLACK;
    let result = false;
    try {
      let five = false, overline = false;
      for (const [dx, dy] of DIRS) {
        const len = runLen(b, n, x, y, dx, dy, BLACK);
        if (len === 5) five = true;
        else if (len >= 6) overline = true;
      }
      if (five) return (result = false);       // an exact five always wins
      if (overline) return (result = true);

      let fours = 0;
      const hasFour = [false, false, false, false];
      DIRS.forEach(([dx, dy], d) => {
        const f = foursInDir(b, n, x, y, dx, dy);
        fours += f;
        hasFour[d] = f > 0;
      });
      if (fours >= 2) return (result = true);

      let threes = 0;
      for (let d = 0; d < 4 && threes < 2; d++) {
        if (hasFour[d]) continue;               // a line with a four is a four, not a three
        const [dx, dy] = DIRS[d];
        if (isRealThreeInDir(b, n, x, y, dx, dy)) threes++;
      }
      return (result = threes >= 2);
    } finally {
      b[v] = EMPTY;
    }
  }

  // All forbidden points for Black on this board.
  function forbiddenPoints(b, n) {
    const out = [];
    for (let v = 0; v < n * n; v++) {
      if (b[v] === EMPTY && isForbidden(b, n, v % n, (v / n) | 0)) out.push(v);
    }
    return out;
  }

  // Can colour c legally play (x, y) under this rule? (Occupied points are never legal.)
  function isLegal(b, n, x, y, c, rule) {
    if (b[y * n + x] !== EMPTY) return false;
    return !(rule === "renju" && c === BLACK && isForbidden(b, n, x, y));
  }

  // ---------- notation ----------
  const colName = (x) => String.fromCharCode(97 + x);         // boards up to 26 wide
  const cellName = (n, v) => colName(v % n) + (((v / n) | 0) + 1);
  function parseCell(n, s) {
    const m = /^([a-z])(\d+)$/i.exec(s.trim());
    if (!m) return -1;
    const x = m[1].toLowerCase().charCodeAt(0) - 97, y = parseInt(m[2], 10) - 1;
    return inside(n, x, y) ? y * n + x : -1;
  }

  const api = {
    EMPTY, BLACK, WHITE, DIRS,
    runLen, isWin, winsAt, isForbidden, forbiddenPoints, isLegal,
    foursInDir, isRealThreeInDir, cellName, parseCell,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof window !== "undefined" ? window : globalThis);
