import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const { outputText } = ts.transpileModule(readFileSync(new URL('../src/gitCommandReference.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const { filterGitCommands, GIT_COMMAND_COUNT, GIT_COMMAND_GROUPS, gitCommandName } =
  await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
const commands = groups => groups.flatMap(group => group.commands);
const names = groups => commands(groups).map(command => command.name);

test('Git command reference has nine documented command groups and no duplicate names', () => {
  const allNames = commands(GIT_COMMAND_GROUPS).map(([name]) => name);
  assert.deepEqual(GIT_COMMAND_GROUPS.map(group => group.commands.length), [48, 12, 17, 10, 20, 25, 5, 6, 19]);
  assert.equal(new Set(allNames).size, GIT_COMMAND_COUNT);
  assert.deepEqual(names(filterGitCommands(' ')), allNames);
  for (const name of ['stage', 'survey', 'svn', 'receive-pack', 'upload-archive', 'credential-store']) {
    assert.ok(allNames.includes(name));
  }
});

test('Git command reference searches names and bilingual descriptions and combines category filters', () => {
  assert.deepEqual(names(filterGitCommands('  GIT   LOG ')), ['log']);
  assert.deepEqual(names(filterGitCommands('git-shell')), ['shell']);
  assert.ok(names(filterGitCommands('暂存')).includes('add'));
  assert.ok(names(filterGitCommands('modify directly', 'plumbing-write')).includes('update-index'));
  assert.deepEqual(names(filterGitCommands('git revert', 'inspection')), []);
  assert.deepEqual(names(filterGitCommands('a-nonexistent-git-command')), []);
});

test('Git command reference formats standalone programs and dashed helpers correctly', () => {
  assert.equal(gitCommandName('status'), 'git status');
  assert.equal(gitCommandName('gitk'), 'gitk');
  assert.equal(gitCommandName('scalar'), 'scalar');
  assert.equal(gitCommandName('sh-setup'), 'git-sh-setup');
});

test('fetch --unshallow is discoverable and copyable as a complete usage', () => {
  for (const query of ['git fetch --unshallow', 'GIT-FETCH   --UNSHALLOW', 'fetch --unshallow', '--unshallow']) {
    const results = commands(filterGitCommands(query));
    assert.deepEqual(results.map(command => command.name), ['fetch']);
    const [result] = results;
    assert.equal(result.expandUsages, true);
    assert.deepEqual(result.usages.map(([args]) => args), ['--unshallow']);
    assert.equal(`${gitCommandName(result.name)} ${result.usages[0][0]}`, 'git fetch --unshallow');
  }
  assert.deepEqual(filterGitCommands('--unshallow', 'inspection'), []);
  assert.ok(names(filterGitCommands('补齐浅克隆')).includes('fetch'));
  assert.deepEqual(commands(filterGitCommands('git fetch --depth 50'))[0].usages.map(([args]) => args), ['--depth=50']);
  assert.deepEqual(filterGitCommands('git fetch --not-a-real-option'), []);
});

test('the base command catalog stays grouped and examples can be expanded via command search', () => {
  const all = commands(filterGitCommands(''));
  const fetch = all.find(command => command.name === 'fetch');
  assert.equal(all.length, GIT_COMMAND_COUNT);
  assert.equal(fetch.expandUsages, false);
  assert.ok(fetch.usages.length > 1);
  const match = commands(filterGitCommands('git fetch')).find(command => command.name === 'fetch');
  assert.equal(match.expandUsages, true);
  assert.deepEqual(match.usages, fetch.usages);
});
