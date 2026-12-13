import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import * as Vue from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';
import { flat, node, renderer, stub } from './vue-test-renderer.mjs';

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
function load(source, dependencies = {}) {
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } });
  const exports = {};
  new Function('exports', 'require', 'navigator', outputText)(exports, id => {
    assert.ok(id in dependencies, `Unexpected import: ${id}`);
    return dependencies[id];
  }, { userAgent: 'Windows' });
  return exports;
}

const preferences = load(read('preferences.ts'));

function component(filename, dependencies, components = new Set()) {
  const source = read(`components/${filename}`);
  for (const [, name] of source.matchAll(/<(n-[\w-]+)/g)) components.add(name);
  const { descriptor } = parse(source, { filename });
  return load(compileScript(descriptor, { id: filename, inlineTemplate: true }).content, dependencies).default;
}

test('each overview layout and working copy row opens the shared menu for the clicked repository', async t => {
  const git = { name: 'Git', path: 'C:/git', vcs: 'git', alias: '', group: '' };
  const svn = { name: 'SVN', path: 'C:/svn', vcs: 'svn', alias: '', group: '' };
  const projects = [git, svn];
  const projectStore = Vue.reactive({ projects, statuses: {}, filteredProjects: projects,
    groups: [['Default', projects]], selectedPath: svn.path, displayName: project => project.name,
  });
  const ui = Vue.reactive({ libraryView: 'list', motion: 'off' });
  const openCalls = [], pulls = [];
  const dependencies = {
    vue: { ...Vue, vModelText: {}, vModelSelect: {} },
    'naive-ui': { NDropdown: stub('n-dropdown'), NIcon: stub('n-icon'), useMessage: () => ({ error: assert.fail }) },
    '@vicons/ionicons5': new Proxy({}, { get: () => stub('icon') }),
    '../api': { api: { openIn: async (...args) => { openCalls.push(args); } } },
    '../catalogSort': load(read('catalogSort.ts')),
    '../preferences': preferences,
    '../stores/projects': { useProjectStore: () => projectStore },
    '../stores/settings': { useSettingsStore: () => ({ loaded: true, settings: { ui } }) },
    '../uiText': { useUiText: () => ({ t: zh => zh, english: Vue.ref(false) }) },
    './StatusBadge.vue': { __esModule: true, default: stub('status-badge') },
    './WorkbenchGroupField.vue': { __esModule: true, default: stub('workbench-group-field') },
  };
  const components = new Set();
  dependencies['./WorkbenchDropdown.vue'] = { __esModule: true, default: component('WorkbenchDropdown.vue', dependencies) };
  const library = component('Library.vue', dependencies, components);
  const sidebar = component('ProjectSidebar.vue', dependencies, components);
  const menu = component('ProjectContextMenu.vue', dependencies, components);
  const menuRef = Vue.ref(null);
  const open = (event, project) => menuRef.value.open(event, project);
  const app = renderer.createApp({ render: () => [
    Vue.h(library, { active: true, onProjectContextMenu: open }),
    Vue.h(sidebar, { onProjectContextMenu: open }),
    Vue.h(menu, { ref: menuRef, onPullProject: p => pulls.push(p.path) }),
  ] });
  for (const name of components) app.component(name, stub(name));
  const root = node('root');
  app.mount(root);
  t.after(() => app.unmount());

  const dropdown = () => flat(root).find(el => el.type === 'n-dropdown' && el.props.trigger === 'manual').props;
  async function rightClick(row) {
    let prevented = false;
    row.props.onContextmenu({ clientX: 12, clientY: 34, preventDefault: () => { prevented = true; } });
    await Vue.nextTick();
    assert.ok(prevented);
    assert.deepEqual([dropdown().show, dropdown().x, dropdown().y], [true, 12, 34]);
  }
  const keys = () => dropdown().options.map(option => option.key);
  const sidebarRows = () => flat(root).filter(el => el.props.class?.includes('proj-item'));
  await rightClick(sidebarRows()[0]);
  const gitOptions = keys();
  assert.ok(gitOptions.includes('gitGui') && gitOptions.includes('gitBash'));
  for (const view of preferences.LIBRARY_VIEWS) {
    ui.libraryView = view;
    await Vue.nextTick();
    const item = flat(root).find(el => el.props.onContextmenu &&
      (view === 'details' ? el.type === 'tr' : el.props.class === 'repo-item'));
    await rightClick(item);
    assert.deepEqual(keys(), gitOptions);
    dropdown().onSelect('gitGui');
    await Vue.nextTick();
    assert.equal(dropdown().show, false);
    assert.deepEqual(openCalls.at(-1), [git.path, 'gitGui']);
  }
  assert.equal(openCalls.length, preferences.LIBRARY_VIEWS.length);
  assert.equal(projectStore.selectedPath, svn.path);

  const svnOptions = gitOptions.filter(key => key !== 'gitGui');
  const overviewRows = flat(root).filter(el => el.props.class === 'repo-item');
  await rightClick(overviewRows[1]);
  assert.deepEqual(keys(), svnOptions);
  dropdown().onSelect('gitBash');
  assert.deepEqual(openCalls.at(-1), [svn.path, 'gitBash']);

  await rightClick(sidebarRows()[0]);
  dropdown().onSelect('pull');
  await rightClick(sidebarRows()[1]);
  assert.deepEqual(keys(), svnOptions);
  dropdown().onSelect('pull');
  assert.deepEqual(pulls, [git.path, svn.path]);
});

test('overview uses matching dropdown menus for type, group, and view, and combines filters', async t => {
  const project = (name, vcs, group) => ({ name, vcs, group, path: `C:/${name}`, alias: '' });
  const projectStore = Vue.reactive({
    projects: [
      project('Personal', 'git', ''),
      project('Web app', 'git', 'Team 2'),
      project('Web archive', 'svn', 'Team 2'),
      project('API', 'git', 'Team 2'),
      project('Tools', 'git', 'Team 10'),
      project('All named', 'git', 'all'),
    ],
    statuses: {},
    displayName: p => p.name,
  });
  const ui = Vue.reactive({ libraryView: 'list', motion: 'off' });
  const dependencies = {
    vue: { ...Vue, vModelText: {} },
    'naive-ui': { NDropdown: stub('n-dropdown'), useMessage: () => ({ error: assert.fail }) },
    '@vicons/ionicons5': new Proxy({}, { get: () => stub('icon') }),
    '../catalogSort': load(read('catalogSort.ts')),
    '../preferences': preferences,
    '../stores/projects': { useProjectStore: () => projectStore },
    '../stores/settings': { useSettingsStore: () => ({ loaded: true, settings: { ui }, async change(edit) { edit({ ui }); } }) },
    '../uiText': { useUiText: () => ({ t: (_, en) => en, english: Vue.ref(true) }) },
  };
  dependencies['./WorkbenchDropdown.vue'] = { __esModule: true, default: component('WorkbenchDropdown.vue', dependencies) };
  const library = component('Library.vue', dependencies);
  const root = node('root');
  const app = renderer.createApp(library, { active: true });
  app.mount(root);
  t.after(() => app.unmount());

  const find = predicate => flat(root).find(predicate);
  const menu = kind => find(el => el.props.id === `catalog-${kind}-menu`);
  const trigger = kind => find(el => el.props.id === `catalog-${kind}-menu-trigger`);
  const values = kind => menu(kind).props.options.map(el => el.key);
  const names = () => flat(root).filter(el => el.props.class === 'repo-name').map(el => el.text);
  const changeShow = (kind, show) => menu(kind).props['onUpdate:show'](show);
  async function select(kind, key) {
    const option = menu(kind).props.options.find(item => item.key === key);
    assert.ok(option);
    menu(kind).props.onSelect(key);
    await Vue.nextTick();
    assert.equal(menu(kind).props.show, false);
    assert.equal(menu(kind).props.value, key);
    assert.deepEqual(menu(kind).props['node-props'](option), { role: 'menuitemradio', 'aria-checked': 'true', 'aria-label': option.ariaLabel });
  }
  async function search(value) {
    find(el => el.props['aria-label'] === 'Search repositories').props['onUpdate:modelValue'](value);
    await Vue.nextTick();
  }

  const kinds = ['type', 'group', 'view'];
  assert.deepEqual(menu('type').parent.children.filter(el => el.type === 'n-dropdown').map(el => el.props.id), kinds.map(kind => `catalog-${kind}-menu`));
  for (const kind of kinds) {
    assert.equal(menu(kind).type, 'n-dropdown');
    assert.equal(menu(kind).props.class, 'workbench-dropdown-menu');
    assert.equal(menu(kind).props.placement, 'bottom-end');
    assert.ok(trigger(kind).props.class.includes('workbench-dropdown-trigger'));
  }
  assert.deepEqual(values('type'), ['all', 'git', 'svn']);
  assert.deepEqual(values('group'), ['all', 'group:', 'group:all', 'group:Team 2', 'group:Team 10']);
  assert.deepEqual(values('view'), preferences.LIBRARY_VIEWS);
  assert.equal(names().length, 6);

  changeShow('type', true);
  await Vue.nextTick();
  assert.equal(trigger('type').props['aria-expanded'], true);
  changeShow('group', true);
  changeShow('type', false);
  await Vue.nextTick();
  assert.equal(trigger('type').props['aria-expanded'], false);
  assert.equal(trigger('group').props['aria-controls'], 'catalog-group-menu');
  let stopped = false;
  for (const handler of [trigger('group').props.onKeydown].flat()) {
    handler({ key: 'Escape', preventDefault() {}, stopPropagation() { stopped = true; } });
  }
  await Vue.nextTick();
  assert.equal(stopped, true);
  assert.equal(trigger('group').props['aria-expanded'], false);
  await select('group', 'group:Team 2');
  assert.deepEqual(names(), ['Web app', 'Web archive', 'API']);
  await select('type', 'git');
  assert.deepEqual(names(), ['Web app', 'API']);
  await search('web');
  assert.deepEqual(names(), ['Web app']);
  await select('view', 'details');
  assert.deepEqual(names(), ['Web app']);
  await search('');
  await select('group', 'group:');
  assert.deepEqual(names(), ['Personal']);
  await select('group', 'group:all');
  assert.deepEqual(names(), ['All named']);
  projectStore.projects.pop();
  await Vue.nextTick();
  assert.deepEqual(values('group'), ['all', 'group:', 'group:Team 2', 'group:Team 10']);
  assert.equal(menu('group').props.value, 'all');
  assert.deepEqual(names(), ['Personal', 'Web app', 'API', 'Tools']);
});
