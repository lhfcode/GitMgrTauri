import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/catalogSort.ts', import.meta.url), 'utf8');
const ctx = { exports: {} };
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, ctx);
const { sortCatalogRows } = ctx.exports;
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const row = (name, path, vcs, group, state) => ({ name, project: { path, vcs, group }, state });
const rows = Object.freeze([
  row('Repo10', 'C:/Source/2', 'svn', 'Team2', 'clean'),
  row('Beta', 'C:/Source/10', 'git', '', 'pending'),
  row('Repo2', 'C:/Source/3', 'git', 'Team10', 'conflicts'),
  row('Delta', 'C:/Source/1', 'svn', 'Team2', 'unreadable'),
  row('Alpha', 'C:/Source/4', 'git', '  ', 'modified'),
]);
const names = (field, direction = 'ascending') =>
  Array.from(sortCatalogRows(rows, { field, direction }, collator), item => item.name);

test('catalog preserves registration order until sorted and never sorts the source array in place', () => {
  assert.equal(sortCatalogRows(rows, null, collator), rows);
  assert.deepEqual(names('name'), ['Alpha', 'Beta', 'Delta', 'Repo2', 'Repo10']);
  assert.deepEqual(names('name', 'descending'), ['Repo10', 'Repo2', 'Delta', 'Beta', 'Alpha']);
  assert.deepEqual(rows.map(item => item.name), ['Repo10', 'Beta', 'Repo2', 'Delta', 'Alpha']);
});

test('catalog supports type, status, group and path with predictable tie-breaking', () => {
  assert.deepEqual(names('vcs'), ['Alpha', 'Beta', 'Repo2', 'Delta', 'Repo10']);
  assert.deepEqual(names('vcs', 'descending'), ['Delta', 'Repo10', 'Alpha', 'Beta', 'Repo2']);
  assert.deepEqual(names('status'), ['Repo2', 'Delta', 'Alpha', 'Beta', 'Repo10']);
  assert.deepEqual(names('status', 'descending'), ['Repo10', 'Beta', 'Alpha', 'Delta', 'Repo2']);
  assert.deepEqual(names('group'), ['Delta', 'Repo10', 'Repo2', 'Alpha', 'Beta']);
  assert.deepEqual(names('group', 'descending'), ['Repo2', 'Delta', 'Repo10', 'Alpha', 'Beta']);
  assert.deepEqual(names('path'), ['Delta', 'Repo10', 'Repo2', 'Alpha', 'Beta']);
  assert.deepEqual(names('path', 'descending'), ['Beta', 'Alpha', 'Repo2', 'Repo10', 'Delta']);
});
