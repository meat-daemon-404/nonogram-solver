import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const runs = line => line.match(/#+/g)?.map(run => run.length).join(' ') ?? '0';

function runSolver(root, input, output) {
  execFileSync(process.execPath, [fileURLToPath(new URL('./main.ts', import.meta.url))], {
    cwd: root,
    env: { ...process.env, MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: output },
  });
}

test('completed lines must satisfy their clues, including after a guess', t => {
  const root = mkdtempSync(join(tmpdir(), 'nonogram-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, 'input');
  const rows = ['2', '1', '1', '1 1'];
  const cols = ['1', '1', '1', '3'];
  const puzzles = [
    [rows, cols],
    [cols, rows],
    [['0', '3'], ['1', '1', '1']],
  ];
  for (const [id, [r, c]] of puzzles.entries()) {
    const dir = join(input, String(id));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'puzzle.txt'), [c.length + ' ' + r.length, ...r, ...c, ''].join('\n'));
  }
  function solve(output) {
    runSolver(root, input, output);
    return puzzles.map((_, id) => readFileSync(join(output, String(id), 'solution.txt'), 'utf8'));
  }
  const answers = solve(join(root, 'first'));
  assert.deepEqual(solve(join(root, 'second')), answers);
  for (const [id, [r, c]] of puzzles.entries()) {
    const grid = answers[id].trimEnd().split('\n');
    assert.equal(grid.length, r.length);
    assert.ok(grid.every(line => line.length === c.length && /^[.#]+$/.test(line)));
    assert.deepEqual(grid.map(runs), r);
    assert.deepEqual(c.map((_, x) => runs(grid.map(line => line[x]).join(''))), c);
  }
});

test('batch input accepts whitespace-separated dimensions and ignores loose files', t => {
  const root = mkdtempSync(join(tmpdir(), 'nonogram-input-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, 'input');
  const puzzles = [
    ['spaces', '3   2\n0\n3\n1\n1\n1\n'],
    ['tabs', '3\t2\r\n0\r\n3\r\n1\r\n1\r\n1\r\n'],
  ];
  for (const [id, text] of puzzles) {
    mkdirSync(join(input, id), { recursive: true });
    writeFileSync(join(input, id, 'puzzle.txt'), text);
  }
  function check(output) {
    runSolver(root, input, output);
    for (const [id] of puzzles) {
      assert.equal(readFileSync(join(output, id, 'solution.txt'), 'utf8'), '...\n###\n');
    }
  }
  check(join(root, 'plain'));
  writeFileSync(join(input, 'README.txt'), 'Batch notes');
  check(join(root, 'with-notes'));
});
