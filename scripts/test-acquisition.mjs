import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const { outputText } = ts.transpileModule(readFileSync(new URL('../src/acquisition.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { cloneCommandPreview } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
const task = { kind: 'clone', repo: 'alice/repo', depth: 0, complete: false };

test('clone command preview matches the selected branch scope and depth', () => {
  assert.deepEqual(cloneCommandPreview({ ...task, depth: 1 }), ['git clone --depth 1 -- <repo-url>']);
  assert.deepEqual(cloneCommandPreview({ ...task, depth: 25, complete: true }), [
    'git clone --depth 25 -- <repo-url>',
    'git fetch --unshallow -- <repo-url>',
  ]);
  assert.deepEqual(cloneCommandPreview({ ...task, singleBranch: true }), ['git clone --single-branch -- <repo-url>']);
  assert.deepEqual(cloneCommandPreview(task), ['git clone -- <repo-url>']);
});

test('clearing the depth field does not preview a full clone', () => {
  assert.deepEqual(cloneCommandPreview({ ...task, depth: '' }), ['git clone --depth <depth> -- <repo-url>']);
});
