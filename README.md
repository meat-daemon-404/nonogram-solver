# nonogram-solver

A deterministic nonogram solver: DP line solving to a fixed point, full probing (try each unknown cell both ways), and DFS backtracking with line-placement branching. All budgets are counted in work units (line solves / search nodes) — the wall clock is never read — so two runs produce byte-identical output.

Run: `node main.ts` (reads `$MAKEFUN_INPUT_DIR` or `/input`, writes `$MAKEFUN_OUTPUT_DIR` or `/output`).

Each input subdirectory is a puzzle ID and must contain `puzzle.txt`. Loose files at the input root are ignored. The first line gives the width and height separated by whitespace. Next come the row clues, then the column clues, one line each. Use `0` for an empty line. The solver writes `<id>/solution.txt` under the output root.

Run the CLI regression tests with `node --test main.test.mjs` on Node.js 24.
