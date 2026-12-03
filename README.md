# nonogram-solver

A deterministic nonogram solver: DP line solving to a fixed point, full probing (try each unknown cell both ways), and DFS backtracking with line-placement branching. All budgets are counted in work units (line solves / search nodes) — the wall clock is never read — so two runs produce byte-identical output.

Run: `node main.ts` (reads `$MAKEFUN_INPUT_DIR` or `/input`, writes `$MAKEFUN_OUTPUT_DIR` or `/output`).
