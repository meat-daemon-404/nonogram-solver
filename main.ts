// Nonogram solver: DP line solving to a fixed point + full probing + DFS backtracking.
// Deterministic: all budgets are counted in work units (line solves / search nodes);
// the wall clock is never read. Single self-contained file, no dependencies.
// Run: node /bot/main.ts   (reads $MAKEFUN_INPUT_DIR or /input, writes $MAKEFUN_OUTPUT_DIR or /output)
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Anchor to this file's own directory (never process.cwd()).
const SELF_DIR: string = fileURLToPath(new URL('.', import.meta.url));
void SELF_DIR;

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

const STUCK = 0;
const SOLVED = 1;
const CONTRADICTION = 2;

// ---- global work budget (line-solve calls), counted deterministically ----
let workUsed = 0;
let WORK_CAP = 600000;
// Per-puzzle work ceiling, set by solve() from the puzzle's size tier.
let workLimit = Infinity;
const overBudget = (): boolean => workUsed >= Math.min(WORK_CAP, workLimit);

// Scratch buffers for the line DP (max line length 70, clues <= 70).
const MAXN = 80;
const MAXK = 80;
const pref = new Uint8Array((MAXN + 1) * (MAXK + 1));
const suff = new Uint8Array((MAXN + 1) * (MAXK + 1));
const cnt = new Uint32Array((MAXN + 1) * (MAXK + 1));
const blockedPref = new Int32Array(MAXN + 1);
const lineSt = new Int8Array(MAXN);
const lineOut = new Int8Array(MAXN);
const enumAssign = new Int8Array(MAXN);
const enumPlacementsOut: Int8Array[] = [];

interface Puzzle {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
}

// Solve one line in place.
// st: length n, values UNKNOWN/FILLED/EMPTY. out: forced values (UNKNOWN where free).
// Returns false on contradiction.
function solveLine(clues: number[], st: Int8Array, n: number, out: Int8Array): boolean {
  workUsed++;
  const k = clues.length;
  const S = k + 1;
  // blocked prefix: blockedPref[i] = # EMPTY cells in st[0..i)
  blockedPref[0] = 0;
  for (let i = 0; i < n; i++) blockedPref[i + 1] = blockedPref[i] + (st[i] === EMPTY ? 1 : 0);
  const blockOk = (a: number, b: number): boolean => blockedPref[b] - blockedPref[a] === 0;

  for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) pref[i * S + j] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) suff[i * S + j] = 0;
  pref[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= k; j++) {
      let v = 0;
      if (st[i - 1] !== FILLED) v = pref[(i - 1) * S + j];
      if (j > 0) {
        const c = clues[j - 1]!;
        const s = i - c;
        if (s >= 0 && blockOk(s, i)) {
          if (s === 0 ? pref[j - 1] : (st[s - 1] !== FILLED && pref[(s - 1) * S + (j - 1)])) v = 1;
        }
      }
      pref[i * S + j] = v;
    }
  }
  if (!pref[n * S + k]) return false;
  suff[n * S + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = k; j >= 0; j--) {
      let v = 0;
      if (st[i] !== FILLED) v = suff[(i + 1) * S + j];
      if (j < k) {
        const c = clues[j]!;
        const e = i + c;
        if (e <= n && blockOk(i, e)) {
          if (e === n ? suff[n * S + (j + 1)] : (st[e] !== FILLED && suff[(e + 1) * S + (j + 1)])) v = 1;
        }
      }
      suff[i * S + j] = v;
    }
  }
  for (let p = 0; p < n; p++) {
    let canEmpty = false;
    if (st[p] !== FILLED) {
      for (let j = 0; j <= k; j++) {
        if (pref[p * S + j] && suff[(p + 1) * S + j]) { canEmpty = true; break; }
      }
    }
    let canFill = false;
    if (!canEmpty) {
      // still need canFill to detect contradiction; but if canEmpty is false and
      // the line is feasible, the cell must be filled. pref[n][k] guarantees
      // feasibility, so canFill is true. Skip the search.
      canFill = true;
    } else {
      for (let j = 0; j < k && !canFill; j++) {
        const c = clues[j]!;
        const sMin = Math.max(0, p - c + 1);
        const sMax = Math.min(p, n - c);
        for (let s = sMin; s <= sMax; s++) {
          const e = s + c;
          if (!blockOk(s, e)) continue;
          const preOk = s === 0 ? !!pref[j] : (st[s - 1] !== FILLED && !!pref[(s - 1) * S + j]);
          if (!preOk) continue;
          const sufOk = e === n ? !!suff[n * S + (j + 1)] : (st[e] !== FILLED && !!suff[(e + 1) * S + (j + 1)]);
          if (sufOk) { canFill = true; break; }
        }
      }
    }
    if (!canEmpty && !canFill) return false;
    out[p] = !canEmpty ? FILLED : !canFill ? EMPTY : UNKNOWN;
  }
  return true;
}

  // Count consistent placements of a line, capped at cap+1 (so a return of
  // cap+1 means "more than cap"). Fills the shared `cnt` table and
  // `blockedPref` for the line's current state; call enumPlacements right
  // after, before any other DP call reuses the scratch.
function countPlacements(clues: number[], st: Int8Array, n: number, cap: number): number {
  workUsed++;
  const k = clues.length;
  const S = k + 1;
  const LIM = cap + 1;
  blockedPref[0] = 0;
  for (let i = 0; i < n; i++) blockedPref[i + 1] = blockedPref[i] + (st[i] === EMPTY ? 1 : 0);
  const blockOk = (a: number, b: number): boolean => blockedPref[b] - blockedPref[a] === 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= k; j++) cnt[i * S + j] = 0;
  cnt[0] = 1;
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= k; j++) {
      let v = 0;
      if (st[i - 1] !== FILLED) v += cnt[(i - 1) * S + j];
      if (j > 0) {
        const c = clues[j - 1]!;
        const s = i - c;
        if (s >= 0 && blockOk(s, i)) {
          if (s === 0) v += cnt[j - 1];
          else if (st[s - 1] !== FILLED) v += cnt[(s - 1) * S + (j - 1)];
        }
      }
      cnt[i * S + j] = v > LIM ? LIM : v;
    }
  }
  return cnt[n * S + k]!;
}

// Enumerate up to `cap` placements of the line, using the `cnt` table left
// by countPlacements for the same line. Returns the placements as full line
// states (Int8Array, FILLED/EMPTY only). Deterministic order: empty cell
// before a block ending here.
function enumPlacements(clues: number[], st: Int8Array, n: number, cap: number): Int8Array[] {
  const k = clues.length;
  const S = k + 1;
  enumPlacementsOut.length = 0;
  const blockOk = (a: number, b: number): boolean => blockedPref[b] - blockedPref[a] === 0;
  const gen = (i: number, j: number): void => {
    if (enumPlacementsOut.length >= cap) return;
    if (j === 0) {
      for (let t = 0; t < i; t++) enumAssign[t] = EMPTY;
      enumPlacementsOut.push(enumAssign.slice(0, n));
      return;
    }
    // Branch A: cell i-1 empty.
    if (st[i - 1] !== FILLED && cnt[(i - 1) * S + j]) {
      enumAssign[i - 1] = EMPTY;
      gen(i - 1, j);
      if (enumPlacementsOut.length >= cap) return;
    }
    // Branch B: clue j-1 ends at i.
    const c = clues[j - 1]!;
    const s = i - c;
    if (s >= 0 && blockOk(s, i)) {
      const ways = s === 0 ? cnt[j - 1]! : (st[s - 1] !== FILLED ? cnt[(s - 1) * S + (j - 1)]! : 0);
      if (ways > 0) {
        for (let t = s; t < i; t++) enumAssign[t] = FILLED;
        if (s > 0) enumAssign[s - 1] = EMPTY;
        gen(s > 0 ? s - 1 : 0, j - 1);
      }
    }
  };
  if (cnt[n * S + k]) gen(n, k);
  return enumPlacementsOut;
}

class Solver {  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
  grid: Int8Array;
  queue: number[];
  inQ: Uint8Array;
  nodes: number;
  nodeCap: number;
  exhausted: boolean;

  constructor(p: Puzzle, nodeCap: number) {
    this.w = p.w; this.h = p.h; this.rows = p.rows; this.cols = p.cols;
    this.grid = new Int8Array(p.w * p.h);
    this.queue = [];
    this.inQ = new Uint8Array(p.w + p.h);
    this.nodes = 0;
    this.nodeCap = nodeCap;
    this.exhausted = false;
  }

  // Propagate `grid` in place, seeding the queue with `dirty` line ids
  // (id < h: row id; else column id - h). Returns STUCK/SOLVED/CONTRADICTION.
  propagate(grid: Int8Array, dirty: number[]): number {
    const { w, h } = this;
    let qh = 0;
    const q = this.queue;
    const inQ = this.inQ;
    inQ.fill(0);
    q.length = 0;
    for (const d of dirty) {
      if (!inQ[d]) { inQ[d] = 1; q.push(d); }
    }
    while (qh < q.length) {
      const id = q[qh++]!;
      inQ[id] = 0;
      const isRow = id < h;
      const idx = isRow ? id : id - h;
      const clues = isRow ? this.rows[idx]! : this.cols[idx]!;
      const n = isRow ? w : h;
      let unknowns = 0;
      for (let t = 0; t < n; t++) {
        lineSt[t] = grid[isRow ? idx * w + t : t * w + idx]!;
        if (lineSt[t] === UNKNOWN) unknowns++;
      }
      if (unknowns === 0) {
        // Crossing lines or a guess may have filled the last cells since this
        // line was checked. Validate the runs without spending a DP solve.
        let run = 0, j = 0;
        for (let t = 0; t <= n; t++) {
          if (t < n && lineSt[t] === FILLED) run++;
          else if (run > 0) {
            if (run !== clues[j++]) return CONTRADICTION;
            run = 0;
          }
        }
        if (j !== clues.length) return CONTRADICTION;
        continue;
      }
      if (!solveLine(clues, lineSt, n, lineOut)) return CONTRADICTION;
      for (let t = 0; t < n; t++) {
        const v = lineOut[t]!;
        if (v === UNKNOWN || lineSt[t] === v) continue;
        const cell = isRow ? idx * w + t : t * w + idx;
        grid[cell] = v;
        const other = isRow ? h + t : t;
        if (!inQ[other]) { inQ[other] = 1; q.push(other); }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return STUCK;
    return SOLVED;
  }

  allLines(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.h + this.w; i++) out.push(i);
    return out;
  }

  // Full probing to a fixed point. Grid must already be propagated.
  // Returns STUCK/SOLVED/CONTRADICTION; mutates grid.
  // Cells are probed in tightness order (smallest min(row,col) unknown
  // count first): forced assignments come sooner and cascade sooner than
  // in plain scan order. A forced assignment does NOT restart the scan:
  // the outer pass loop re-probes earlier cells on the next pass.
  probe(grid: Int8Array, probeCap: number): number {
    let probes = 0;
    let passes = 0;
    const { w, h } = this;
    for (;;) {
      if (++passes > 12) return STUCK;
      // Order unknown cells by tightness.
      const rowUnk = new Int32Array(h);
      const colUnk = new Int32Array(w);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) if (grid[y * w + x] === UNKNOWN) { rowUnk[y]++; colUnk[x]++; }
      }
      const cells: number[] = [];
      for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) cells.push(i);
      cells.sort((a, b) => {
        const ta = Math.min(rowUnk[(a / w) | 0]!, colUnk[a % w]!);
        const tb = Math.min(rowUnk[(b / w) | 0]!, colUnk[b % w]!);
        return ta !== tb ? ta - tb : a - b;
      });
      let progress = false;
      for (const cell of cells) {
        if (grid[cell] !== UNKNOWN) continue;
        if (probes >= probeCap || overBudget()) return STUCK;
        const r = cell / this.w | 0;
        const c = cell % this.w;
        for (const val of [FILLED, EMPTY]) {
          probes++;
          const trial = grid.slice();
          trial[cell] = val;
          const s = this.propagate(trial, [r, this.h + c]);
          if (s === CONTRADICTION) {
            grid[cell] = val === FILLED ? EMPTY : FILLED;
            const s2 = this.propagate(grid, [r, this.h + c]);
            if (s2 === SOLVED) return SOLVED;
            if (s2 === CONTRADICTION) return CONTRADICTION;
            progress = true;
            break;
          }
          if (s === SOLVED) {
            grid.set(trial);
            return SOLVED;
          }
        }
      }
      if (!progress) return STUCK;
    }
  }

  // DFS with line-placement branching. Grid must already be propagated.
  // Returns a solved grid or null.
  dfs(grid: Int8Array, depth: number): Int8Array | null {
    if (this.exhausted || overBudget()) { this.exhausted = true; return null; }
    if (this.nodes >= this.nodeCap) { this.exhausted = true; return null; }
    this.nodes++;
    const { w, h } = this;
    // Unknown counts per line; collect the tightest few lines as candidates.
    const rowUnk = new Int32Array(h);
    const colUnk = new Int32Array(w);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) if (grid[y * w + x] === UNKNOWN) { rowUnk[y]++; colUnk[x]++; }
    }
    let totalUnk = 0;
    for (let y = 0; y < h; y++) totalUnk += rowUnk[y]!;
    if (totalUnk === 0) return grid;
    // Candidate lines: up to 6 with the fewest unknowns.
    const cand: number[] = []; // line ids
    const candUnk: number[] = [];
    const consider = (id: number, unk: number): void => {
      if (unk === 0) return;
      let pos = cand.length;
      for (let i = 0; i < cand.length; i++) {
        if (unk < candUnk[i]!) { pos = i; break; }
      }
      if (pos >= 6) return;
      cand.splice(pos, 0, id);
      candUnk.splice(pos, 0, unk);
      if (cand.length > 6) { cand.pop(); candUnk.pop(); }
    };
    for (let y = 0; y < h; y++) consider(y, rowUnk[y]!);
    for (let x = 0; x < w; x++) consider(h + x, colUnk[x]!);
    // Pick the candidate line with the fewest consistent placements.
    const PLACEMENT_CAP = 64;
    let bestId = -1;
    let bestCount = PLACEMENT_CAP + 1;
    let bestUnk = 1e9;
    for (const id of cand) {
      const isRow = id < h;
      const idx = isRow ? id : id - h;
      const clues = isRow ? this.rows[idx]! : this.cols[idx]!;
      const n = isRow ? w : h;
      for (let t = 0; t < n; t++) lineSt[t] = grid[isRow ? idx * w + t : t * w + idx]!;
      const c = countPlacements(clues, lineSt, n, PLACEMENT_CAP);
      const unk = isRow ? rowUnk[idx]! : colUnk[idx]!;
      if (c < bestCount || (c === bestCount && unk < bestUnk)) {
        bestCount = c; bestId = id; bestUnk = unk;
      }
    }
    if (bestCount <= PLACEMENT_CAP) {
      // Branch on this line's placements.
      const isRow = bestId < h;
      const idx = isRow ? bestId : bestId - h;
      const clues = isRow ? this.rows[idx]! : this.cols[idx]!;
      const n = isRow ? w : h;
      for (let t = 0; t < n; t++) lineSt[t] = grid[isRow ? idx * w + t : t * w + idx]!;
      countPlacements(clues, lineSt, n, PLACEMENT_CAP);
      const placements = enumPlacements(clues, lineSt, n, PLACEMENT_CAP).slice();
      for (const pl of placements) {
        const trial = grid.slice();
        const dirty: number[] = [];
        for (let t = 0; t < n; t++) {
          const cell = isRow ? idx * w + t : t * w + idx;
          if (trial[cell] !== pl[t]) {
            trial[cell] = pl[t]!;
            dirty.push(isRow ? h + t : t);
          }
        }
        const s = this.propagate(trial, dirty);
        if (s === CONTRADICTION) continue;
        if (s === SOLVED) return trial;
        const res = this.dfs(trial, depth + 1);
        if (res) return res;
        if (this.exhausted) return null;
      }
      return null;
    }
    // Fallback: every tight line has many placements; branch on one cell.
    const id = cand[0]!;
    const isRow = id < h;
    const idx = isRow ? id : id - h;
    let cell = -1;
    if (isRow) {
      for (let x = 0; x < w; x++) if (grid[idx * w + x] === UNKNOWN) { cell = idx * w + x; break; }
    } else {
      for (let y = 0; y < h; y++) if (grid[y * w + idx] === UNKNOWN) { cell = y * w + idx; break; }
    }
    const r = cell / w | 0;
    const c = cell % w;
    for (const val of [FILLED, EMPTY]) {
      const trial = grid.slice();
      trial[cell] = val;
      const s = this.propagate(trial, [r, h + c]);
      if (s === CONTRADICTION) continue;
      if (s === SOLVED) return trial;
      const res = this.dfs(trial, depth + 1);
      if (res) return res;
      if (this.exhausted) return null;
    }
    return null;
  }

  solve(): Int8Array {
    const grid = this.grid;
    // This puzzle's work allowance, by size tier: easy puzzles need little,
    // hard ones get a bounded share so one puzzle cannot eat the run.
    const cells = grid.length;
    workLimit = workUsed + 100000;
    const all = this.allLines();
    let s = this.propagate(grid, all);
    if (s !== STUCK) return grid;
    // Probing phase: cap scales with puzzle size.
    const probeCap = 3000 + grid.length;
    s = this.probe(grid, probeCap);
    if (s !== STUCK) return grid;
    // DFS only when probing got close: with hundreds of unknowns left and
    // weak line propagation, blind cell branching cannot finish in budget
    // (100k DFS nodes failed on a 44x43 with 1642 unknowns left). Skip it
    // and keep the partial grid rather than burning the run's time.
    let unk = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unk++;
    if (unk > 400) return grid;
    // DFS phase. Node cap scales with size; workLimit (set at the top of
    // solve) bounds the total effort per puzzle so one hard puzzle cannot
    // eat the whole run's budget.
    this.nodeCap = cells <= 800 ? 4000 : 6000;
    const res = this.dfs(grid, 0);
    if (res) return res;
    return grid; // partial grid: still a valid-format answer (0 points for this puzzle)
  }
}

function readPuzzle(path: string): Puzzle {
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  const invalid = (why: string) => new Error(`${path}: ${why}`);
  const positive = (s: string) => /^\d+$/.test(s) && Number(s) > 0;
  const dims = lines[0]!.trim().split(/\s+/);
  const w = Number(dims[0]), h = Number(dims[1]);
  if (dims.length !== 2 || !dims.every(positive) || w > MAXN || h > MAXN) {
    throw invalid(`expected two dimensions between 1 and ${MAXN}`);
  }
  if (lines.length !== 1 + h + w) throw invalid(`expected ${h + w} clue lines, got ${lines.length - 1}`);

  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  function clue(line: string, length: number, label: string): number[] {
    const text = line.trim();
    if (text === '0') return [];
    const tokens = text.split(/\s+/);
    if (!tokens.every(positive)) throw invalid(`${label}: expected positive integers or a single 0`);
    const runs = tokens.map(Number);
    if (sum(runs) + runs.length - 1 > length) throw invalid(`${label}: runs and gaps exceed line length`);
    return runs;
  }
  const rows = lines.slice(1, 1 + h).map((line, i) => clue(line, w, `row ${i + 1}`));
  const cols = lines.slice(1 + h).map((line, i) => clue(line, h, `column ${i + 1}`));
  if (sum(rows.map(sum)) !== sum(cols.map(sum))) throw invalid('row and column totals differ');
  return { w, h, rows, cols };
}

function gridText(p: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.h; y++) {
    let row = '';
    for (let x = 0; x < p.w; x++) row += grid[y * p.w + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// Solve smallest first: easy puzzles bank their points before the hard
// ones spend the shared work budget. Order is by cell count, ties by id,
// so it is deterministic.
// Loose files are not puzzle IDs. Keep directory symlinks usable as before.
const ids = readdirSync(I, { withFileTypes: true })
  .filter(entry => entry.isDirectory() ||
    (entry.isSymbolicLink() && statSync(join(I, entry.name), { throwIfNoEntry: false })?.isDirectory()))
  .map(entry => entry.name)
  .sort();
const puzzles = ids.map((id) => ({ id, puzzle: readPuzzle(join(I, id, 'puzzle.txt')) }));
puzzles.sort((a, b) => (a.puzzle.w * a.puzzle.h - b.puzzle.w * b.puzzle.h) || (a.id < b.id ? -1 : 1));
for (const { id, puzzle } of puzzles) {
  const solver = new Solver(puzzle, 0);
  const grid = solver.solve();
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
