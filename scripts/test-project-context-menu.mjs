import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import * as Vue from 'vue';
import { compileScript, parse } from 'vue/compiler-sfc';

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

const node = (type, text = '') => ({ type, text, children: [], props: {}, parent: null });
function remove(el) {
  if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
  el.parent = null;
}
const renderer = Vue.createRenderer({
  createElement: type => node(type), createText: text => node('text', text), createComment: () => node('comment'),
  patchProp: (el, key, _, value) => { el.props[key] = value; },
  setText: (el, text) => { el.text = text; },
  setElementText: (el, text) => { el.text = text; el.children = []; },
  parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1],
  remove,
  insert(el, parent, before) {
    remove(el);
    parent.children.splice(before ? parent.children.indexOf(before) : parent.children.length, 0, el);
    el.parent = parent;
  },
});
const stub = name => ({ inheritAttrs: false, setup: (_, { attrs, slots }) => () =>
  Vue.h(name, attrs, Object.values(slots).flatMap(slot => slot())),
});
const flat = el => [el, ...el.children.flatMap(flat)];
const preferences = load(read('preferences.ts'));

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
  };
  const components = new Set();
  function component(filename) {
    const source = read(`components/${filename}`);
    for (const [, name] of source.matchAll(/<(n-[\w-]+)/g)) components.add(name);
    const { descriptor } = parse(source, { filename });
    return load(compileScript(descriptor, { id: filename, inlineTemplate: true }).content, dependencies).default;
  }
  const library = component('Library.vue');
  const sidebar = component('ProjectSidebar.vue');
  const menu = component('ProjectContextMenu.vue');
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
