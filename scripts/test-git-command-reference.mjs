import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import * as Vue from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { flat, node, renderer, stub } from './vue-test-renderer.mjs';

const { outputText } = ts.transpileModule(readFileSync(new URL('../src/gitCommandReference.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
});
const catalog =
  await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
const { filterGitCommands, GIT_COMMAND_COUNT, GIT_COMMAND_GROUPS, gitCommandName } = catalog;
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

test('favorites filter preserves catalog groups and narrows search results without changing usages', () => {
  const favorites = new Set(['fetch', 'status', 'unknown']);
  assert.deepEqual(new Set(names(filterGitCommands('', '', favorites))), new Set(['fetch', 'status']));
  assert.deepEqual(filterGitCommands('', '', new Set()), []);
  assert.deepEqual(filterGitCommands('git fetch --unshallow', '', favorites), filterGitCommands('git fetch --unshallow'));
  assert.deepEqual(filterGitCommands('git log', '', favorites), []);
});

const filename = 'GitCommandReference.vue';
const source = readFileSync(new URL(`../src/components/${filename}`, import.meta.url), 'utf8');
const { descriptor } = parse(source, { filename });
const { content } = compileScript(descriptor, { id: 'git-reference', inlineTemplate: true });
const { outputText: componentCode } = ts.transpileModule(content, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} });

function mountReference(t, ui) {
  const writes = [];
  const errors = [];
  const settings = Vue.reactive({ ui: { motion: 'off', ...ui } });
  const exports = {};
  const modules = {
    vue: { ...Vue, vModelText: {} },
    'naive-ui': { NDropdown: stub('n-dropdown'), useMessage: () => ({ success() {}, error: message => errors.push(message) }) },
    '@vicons/ionicons5': new Proxy({}, { get: () => stub('icon') }),
    '../api': { api: {} },
    '../gitCommandReference': catalog,
    '../stores/settings': { useSettingsStore: () => ({ settings, async change(edit) {
      const next = JSON.parse(JSON.stringify(settings));
      edit(next);
      writes.push(next.ui);
      settings.ui = next.ui;
    } }) },
    '../uiText': { useUiText: () => ({ t: (_, en) => en }) },
  };
  new Function('exports', 'require', componentCode)(exports, id => {
    assert.ok(id in modules, `Unexpected import: ${id}`);
    return modules[id];
  });
  const root = node('root');
  const app = renderer.createApp(exports.default);
  app.mount(root);
  t.after(() => app.unmount());
  const find = predicate => flat(root).find(predicate);
  const tab = key => find(el => el.props.id === `git-command-tab-${key}`);
  const rows = () => flat(root).filter(el => el.props.class === 'reference-item');
  const rowName = el => flat(el).find(child => child.type === 'code').text;
  const dropdown = () => find(el => el.type === 'n-dropdown').props;
  return {
    writes, errors, rows: () => rows().map(rowName), dropdown,
    tabIds: () => flat(root).filter(el => el.props.role === 'tab').map(el => el.props.id),
    async selectTab(id) {
      tab(id).props.onClick();
      await Vue.nextTick();
      assert.equal(tab(id).props['aria-selected'], true);
      assert.equal(find(el => el.props.role === 'tabpanel').props['aria-labelledby'], `git-command-tab-${id}`);
    },
    async search(query) {
      find(el => el.props.type === 'search').props['onUpdate:modelValue'](query);
      await Vue.nextTick();
    },
    async rightClick(command) {
      let prevented = false;
      rows().find(el => rowName(el) === command).props.onContextmenu({
        clientX: 30, clientY: 60, preventDefault: () => { prevented = true; },
      });
      await Vue.nextTick();
      assert.ok(prevented);
      assert.deepEqual([dropdown().show, dropdown().x, dropdown().y], [true, 30, 60]);
    },
  };
}

test('only All commands and My favorites tabs are shown, with search and right-click favorites', async t => {
  const ui = mountReference(t, { gitCommandFavorites: ['status'] });
  assert.deepEqual(ui.tabIds(), ['git-command-tab-all', 'git-command-tab-favorites']);
  assert.equal(ui.rows().length, GIT_COMMAND_COUNT);
  await ui.selectTab('favorites');
  assert.deepEqual(ui.rows(), ['git status']);
  await ui.selectTab('all');
  assert.equal(ui.rows().length, GIT_COMMAND_COUNT);

  await ui.rightClick('git fetch');
  assert.equal(ui.dropdown().options[0].label, 'Add to favorites');
  ui.dropdown().onSelect('favorite');
  await Vue.nextTick();
  assert.equal(ui.dropdown().show, false);
  assert.deepEqual(ui.writes[0].gitCommandFavorites, ['status', 'fetch']);
  await ui.selectTab('favorites');
  assert.deepEqual(new Set(ui.rows()), new Set(['git fetch', 'git status']));
  await ui.search('--unshallow');
  assert.deepEqual(ui.rows(), ['git fetch']);

  await ui.rightClick('git fetch');
  assert.equal(ui.dropdown().options[0].label, 'Remove from favorites');
  ui.dropdown().onSelect('favorite');
  await Vue.nextTick();
  assert.deepEqual(ui.rows(), []);
  assert.deepEqual(ui.writes.at(-1).gitCommandFavorites, ['status']);
  assert.deepEqual(ui.errors, []);
  await ui.search('');
  assert.deepEqual(ui.rows(), ['git status']);
});
