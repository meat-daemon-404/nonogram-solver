import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const runs = line => line.match(/#+/g)?.map(run => run.length).join(' ') ?? '0';

function runSolver(root, input, output) {
  execFileSync(process.execPath, [fileURLToPath(new URL('./main.ts', import.meta.url))], {
    cwd: root,
    stdio: 'pipe',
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

test('malformed puzzles fail with their ID before the batch writes any answers', t => {
  const root = mkdtempSync(join(tmpdir(), 'nonogram-invalid-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, 'input');
  const output = join(root, 'output');
  for (const id of ['a-valid', 'b-invalid']) mkdirSync(join(input, id), { recursive: true });
  writeFileSync(join(input, 'a-valid', 'puzzle.txt'), '1 1\n1\n1\n');
  const cases = [
    ['1\n1\n1', 'dimensions'],
    ['81 1\n81\n' + '1\n'.repeat(81), 'dimensions'],
    ['1 1\n1', 'clue lines'],
    ['1 1\n1\n1\n0', 'clue lines'],
    ['1 1\nX\n1', 'row 1'],
    ['1 1\n1\n-1', 'column 1'],
    ['2 1\n0 1\n0\n1', 'row 1'],
    ['2 1\n1 1\n1\n1', 'row 1'],
    ['1 2\n1\n1\n1 1', 'column 1'],
    ['1 1\n1\n0', 'totals'],
  ];
  for (const [text, reason] of cases) {
    writeFileSync(join(input, 'b-invalid', 'puzzle.txt'), text);
    assert.throws(() => runSolver(root, input, output), error => {
      assert.notEqual(error.status, 0);
      assert.match(error.stderr.toString(), /b-invalid.*puzzle\.txt/);
      assert.ok(error.stderr.toString().includes(reason), text);
      return true;
    }, text);
    assert.equal(existsSync(output), false, text);
  }
});
