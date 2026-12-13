<script setup lang="ts">
import { computed, ref, watch, type Component } from "vue";
import { useMessage } from "naive-ui";
import {
  AppsOutline, ArrowForward, ChevronDown, ChevronUp, FilterOutline, FolderOpenOutline, FolderOutline,
  GitNetworkOutline, GridOutline, ListOutline, NewspaperOutline, SquareOutline, SwapVerticalOutline, TabletLandscapeOutline,
} from "@vicons/ionicons5";
import type { Project, RepoStatus, Vcs } from "../api";
import { CATALOG_SORT_FIELDS, sortCatalogRows, type CatalogSort, type CatalogSortField, type CatalogStatus } from "../catalogSort";
import { isLibraryView, LIBRARY_VIEWS, type LibraryView } from "../preferences";
import { useProjectStore } from "../stores/projects";
import { useSettingsStore } from "../stores/settings";
import { useUiText } from "../uiText";
import WorkbenchDropdown from "./WorkbenchDropdown.vue";

const { t, english } = useUiText();
const props = defineProps<{ active: boolean }>();
const emit = defineEmits<{
  open: [project: Project];
  add: [];
  acquire: [];
  projectContextMenu: [event: MouseEvent, project: Project];
}>();
const store = useProjectStore();
const settings = useSettingsStore();
const message = useMessage();
const query = ref("");
const filter = ref<Vcs | "all">("all");
const groupFilter = ref<string | null>(null);
type CatalogMenu = "type" | "group" | "view";
const openMenu = ref<CatalogMenu | null>(null);
watch(() => props.active, active => { if (!active) openMenu.value = null; });

function updateMenu(kind: CatalogMenu, show: boolean) {
  if (show) openMenu.value = kind;
  else if (openMenu.value === kind) openMenu.value = null;
}
const view = computed(() => settings.settings.ui.libraryView);
const isIconView = computed(() => view.value.endsWith("-icons"));

const layoutIcons: Record<LibraryView, Component> = {
  "large-icons": SquareOutline, "medium-icons": GridOutline, "small-icons": AppsOutline,
  list: ListOutline, details: NewspaperOutline, tiles: TabletLandscapeOutline,
};
const layoutLabels = computed<Record<LibraryView, string>>(() => ({
  "large-icons": t("大图标", "Large icons"),
  "medium-icons": t("中图标", "Medium icons"),
  "small-icons": t("小图标", "Small icons"),
  list: t("列表", "List"),
  details: t("详细信息", "Details"),
  tiles: t("平铺", "Tiles"),
}));

async function changeView(key: string | number) {
  if (!isLibraryView(key)) return;
  try {
    await settings.change(current => { current.ui.libraryView = key; });
  } catch (error) {
    message.error(`${t("无法保存仓库查看方式", "Could not save the repository view")}: ${String(error)}`);
  }
}

const sort = ref<CatalogSort | null>(null);
const collator = computed(() => new Intl.Collator(english.value ? "en" : "zh-CN", { numeric: true, sensitivity: "base" }));
const groupNames = computed(() => [...new Set(store.projects.map(project => project.group))].sort(collator.value.compare));
watch(groupNames, names => {
  if (groupFilter.value !== null && !names.includes(groupFilter.value)) groupFilter.value = null;
});
const typeChoices = ["all", "git", "svn"] as const;
const typeIcon = { all: FilterOutline, git: GitNetworkOutline, svn: FolderOpenOutline };
const typeLabel = (type: typeof typeChoices[number]) => type === "all" ? t("全部", "All") : type === "git" ? "Git" : "SVN";
const groupLabel = (name: string | null) => name === null ? t("全部分组", "All groups") : name || t("默认分组", "Default group");
const groupKey = (name: string | null) => name === null ? "all" : `group:${name}`;

const catalogMenus = computed(() => [
  {
    kind: "type", key: filter.value, label: typeLabel(filter.value), icon: typeIcon[filter.value],
    ariaLabel: `${t("仓库类型", "Repository type")}: ${typeLabel(filter.value)}`,
    options: typeChoices.map(key => ({ key, label: typeLabel(key), icon: typeIcon[key] })),
  },
  {
    kind: "group", key: groupKey(groupFilter.value), label: groupLabel(groupFilter.value), icon: FolderOutline,
    ariaLabel: `${t("仓库分组", "Repository group")}: ${groupLabel(groupFilter.value)}`,
    options: [null, ...groupNames.value].map(name => ({ key: groupKey(name), label: groupLabel(name), icon: FolderOutline })),
  },
  {
    kind: "view", key: view.value, label: t("查看", "View"), icon: layoutIcons[view.value],
    ariaLabel: `${t("查看", "View")}: ${layoutLabels.value[view.value]}`,
    options: LIBRARY_VIEWS.map(key => ({ key, label: layoutLabels.value[key], icon: layoutIcons[key] })),
  },
] as const);

function selectMenu(kind: CatalogMenu, key: string) {
  if (kind === "view") void changeView(key);
  else if (kind === "type" && (key === "all" || key === "git" || key === "svn")) filter.value = key;
  else if (kind === "group") {
    if (key === "all") groupFilter.value = null;
    else if (key.startsWith("group:") && groupNames.value.includes(key.slice(6))) {
      groupFilter.value = key.slice(6);
    }
  }
}

const sortLabels = computed<Record<CatalogSortField, string>>(() => ({
  name: t("名称", "Name"), vcs: t("类型", "Type"), status: t("状态", "Status"), group: t("分组", "Group"), path: t("路径", "Path"),
}));

function changeSort(field: CatalogSortField) {
  sort.value = { field, direction: sortDirection(field) === "ascending" ? "descending" : "ascending" };
}
function sortDirection(field: CatalogSortField) {
  return sort.value?.field === field ? sort.value.direction : undefined;
}
function sortIcon(field: CatalogSortField) {
  const direction = sortDirection(field);
  return direction === "ascending" ? ChevronUp : direction === "descending" ? ChevronDown : SwapVerticalOutline;
}
function sortLabel(field: CatalogSortField) {
  const direction = sortDirection(field);
  const label = sortLabels.value[field];
  if (!direction) return label;
  return label + (direction === "ascending" ? t("，升序", ", ascending") : t("，降序", ", descending"));
}

function statusKind(status?: RepoStatus): CatalogStatus {
  if (!status) return "pending";
  if (status.error) return "unreadable";
  if (status.conflict_count) return "conflicts";
  return status.clean ? "clean" : "modified";
}
const statusLabels = computed(() => ({
  pending: t("待检查", "Pending"), unreadable: t("读取失败", "Unreadable"),
  conflicts: t("有冲突", "Conflicts"), clean: t("干净", "Clean"), modified: t("有变更", "Modified"),
}));
const filtered = computed(() => {
  const keyword = query.value.toLowerCase();
  return store.projects.filter(p =>
    (filter.value === "all" || p.vcs === filter.value) &&
    (groupFilter.value === null || p.group === groupFilter.value) &&
    `${p.alias} ${p.name} ${p.path} ${p.group}`.toLowerCase().includes(keyword),
  ).map(project => {
    const state = statusKind(store.statuses[project.path]);
    return { project, name: store.displayName(project), vcs: project.vcs.toUpperCase(), state, status: statusLabels.value[state] };
  });
});
const rows = computed(() => sortCatalogRows(filtered.value, sort.value, collator.value));
const statusValues = computed(() => Object.values(store.statuses));
const changedCount = computed(() => statusValues.value.filter(s => !s.error && !s.clean).length);
const conflictCount = computed(() => statusValues.value.filter(s => s.conflict_count > 0).length);
const search = ref<HTMLInputElement>();
const filtersActive = computed(() => Boolean(query.value.trim()) || filter.value !== "all" || groupFilter.value !== null);
function clearFilters() {
  query.value = "";
  filter.value = "all";
  groupFilter.value = null;
  search.value?.focus();
}
</script>

<template>
  <main class="surface" aria-labelledby="catalog-heading">
    <div class="page-inner">
      <header class="page-title">
        <h1 id="catalog-heading">{{ t('仓库总览', 'Overview') }}</h1>
        <div class="page-actions">
          <button @click="emit('acquire')">{{ t('↓ 获取 GitHub 资源', '↓ Get GitHub resources') }}</button>
          <button class="primary" @click="emit('add')">{{ t('＋ 添加 / 扫描', '＋ Add / Scan') }}</button>
        </div>
      </header>
      <section class="panel catalog-panel" :aria-label="t('仓库目录', 'Repository library')">
        <ul class="catalog-summary" :aria-label="t('仓库统计', 'Repository counts')">
          <li>{{ t('已登记仓库', 'Registered') }} <strong>{{ store.projects.length }}</strong></li>
          <li>{{ t('有本地变更', 'Local changes') }} <strong :class="{ 'has-changes': changedCount }">{{ changedCount }}</strong></li>
          <li>{{ t('存在冲突', 'With conflicts') }} <strong :class="{ 'has-conflicts': conflictCount }">{{ conflictCount }}</strong></li>
        </ul>
        <div class="catalog-tools">
          <input
            ref="search"
            v-model="query"
            :placeholder="t('按名称、分组或路径搜索', 'Search by name, group or path')"
            :aria-label="t('搜索仓库', 'Search repositories')"
          />
          <div class="catalog-menu-controls">
            <WorkbenchDropdown
              v-for="menu in catalogMenus"
              :key="menu.kind"
              :menu-id="`catalog-${menu.kind}-menu`"
              :show="openMenu === menu.kind"
              :options="menu.options"
              :value="menu.key"
              :label="menu.label"
              :accessible-label="menu.ariaLabel"
              :icon="menu.icon"
              :scrollable="menu.kind === 'group'"
              :disabled="menu.kind === 'view' && !settings.loaded"
              @update:show="show => updateMenu(menu.kind, show)"
              @select="key => selectMenu(menu.kind, key)"
            />
          </div>
        </div>
        <p class="catalog-results" role="status">
          {{ filtersActive ? t(`匹配 ${rows.length} / ${store.projects.length} 个仓库`, `Matching ${rows.length} of ${store.projects.length} repositories`) : "" }}
        </p>
        <template v-if="rows.length">
          <div v-if="view !== 'details'" class="catalog-sort" role="group" :aria-label="t('仓库排序', 'Sort repositories')">
            <span aria-hidden="true">{{ t('排序', 'Sort by') }}</span>
            <button v-for="field in CATALOG_SORT_FIELDS" :key="field" type="button" class="catalog-sort-button"
              :data-sort-field="field" :aria-pressed="Boolean(sortDirection(field))" :aria-label="sortLabel(field)"
              @click="changeSort(field)">
              <span>{{ sortLabels[field] }}</span><component :is="sortIcon(field)" aria-hidden="true" />
            </button>
          </div>
          <div v-if="view === 'details'" class="catalog-details" :data-view="view">
            <table :aria-label="t('仓库详细信息', 'Repository details')">
              <thead>
                <tr>
                  <th v-for="field in CATALOG_SORT_FIELDS" :key="field" scope="col" :aria-sort="sortDirection(field)">
                    <button type="button" class="catalog-sort-button" :data-sort-field="field" @click="changeSort(field)">
                      <span>{{ sortLabels[field] }}</span><component :is="sortIcon(field)" aria-hidden="true" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in rows"
                  :key="row.project.path"
                  @contextmenu.prevent="emit('projectContextMenu', $event, row.project)"
                >
                  <td>
                    <button class="repo-details-link" :title="row.name" @click="emit('open', row.project)">
                      <component :is="row.project.vcs === 'git' ? GitNetworkOutline : FolderOpenOutline" aria-hidden="true" />
                      <span class="repo-name">{{ row.name }}</span>
                    </button>
                  </td>
                  <td>{{ row.vcs }}</td>
                  <td><span class="repo-state" :data-state="row.state">{{ row.status }}</span></td>
                  <td :title="row.project.group">{{ row.project.group || '—' }}</td>
                  <td :title="row.project.path">{{ row.project.path }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="catalog" :data-view="view">
            <button
              v-for="row in rows"
              :key="row.project.path"
              class="repo-item"
              :title="`${row.name}\n${row.project.path}\n${row.vcs} · ${row.status}`"
              :aria-label="`${row.name} · ${row.vcs} · ${row.status} · ${row.project.path}`"
              @click="emit('open', row.project)"
              @contextmenu.prevent="emit('projectContextMenu', $event, row.project)"
            >
              <span class="repo-icon" aria-hidden="true">
                <component :is="row.project.vcs === 'git' ? GitNetworkOutline : FolderOpenOutline" />
                <span v-if="isIconView" class="repo-state repo-icon-state" :data-state="row.state" />
              </span>
              <span class="repo-label">
                <b class="repo-name">{{ row.name }}</b>
                <small v-if="!isIconView" class="repo-path">{{ row.project.path }}</small>
              </span>
              <span v-if="!isIconView" class="repo-meta">
                <span class="repo-type">{{ row.vcs }}</span>
                <span class="repo-state" :data-state="row.state">{{ row.status }}</span>
              </span>
              <ArrowForward v-if="view === 'list'" class="repo-arrow" aria-hidden="true" />
            </button>
          </div>
        </template>
        <div v-else class="welcome">
          <FolderOpenOutline class="workbench-empty-icon" aria-hidden="true" />
          <h2>{{ store.projects.length ? t('没有匹配的仓库', 'No matching repositories') : t('从第一个仓库开始', 'Start with a repository') }}</h2>
          <p>
            {{ store.projects.length
              ? t('换一个关键词，或切换仓库类型或分组。', 'Try a different keyword, repository type, or group.')
              : t('添加已有的 Git / SVN 工作副本，或从 GitHub 克隆。克隆完成后会自动出现在这里。', 'Add a Git / SVN working copy or clone from GitHub. Cloned repositories appear here automatically.') }}
          </p>
          <button v-if="!store.projects.length" @click="emit('add')">
            {{ t('选择本地仓库', 'Select local repository') }}
          </button>
          <button v-else-if="filtersActive" @click="clearFilters">{{ t('清除筛选', 'Clear filters') }}</button>
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.catalog-panel { padding-block-start: 0; }
.catalog-summary {
  display: flex; flex-wrap: wrap; gap: 6px 20px;
  list-style: none; margin: 0 calc(-1 * var(--workbench-panel-pad));
  padding: 10px var(--workbench-panel-pad); border-bottom: 1px solid var(--edge);
  color: var(--muted); font-size: calc(12px * var(--ui-font-scale));
}
.catalog-summary li { display: inline-flex; align-items: baseline; gap: 7px; }
.catalog-summary strong { color: var(--ink); font-size: 1.15em; font-variant-numeric: tabular-nums; }
.catalog-summary strong.has-changes { color: var(--ui-ui-warning); }
.catalog-summary strong.has-conflicts { color: var(--ui-danger); }
.catalog-tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 10px; }
.catalog-panel .catalog-results { font-size: calc(12px * var(--ui-font-scale)); margin: 0; }
.catalog-results:not(:empty) { padding-bottom: 8px; }
.catalog-tools input { flex: 1 1 12rem; }
.catalog-menu-controls { display: flex; gap: 8px; min-width: 0; max-width: 100%; }
:deep(#catalog-group-menu-trigger) { flex: 0 1 auto; min-width: 0; }
:deep(#catalog-group-menu-trigger span) { max-width: 12em; }

.catalog-sort { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; color: var(--muted); font-size: calc(12px * var(--ui-font-scale)); }
.catalog-sort > span { margin-inline-end: 2px; }
.catalog-sort-button { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; font: inherit; white-space: nowrap; }
.catalog-sort-button svg { flex: none; width: 12px; height: 12px; opacity: .65; }
.catalog-sort-button[aria-pressed="true"], .catalog-details th[aria-sort] .catalog-sort-button { background: var(--ui-accent-soft); color: var(--sea); }
.catalog-sort-button[aria-pressed="true"] svg, .catalog-details th[aria-sort] .catalog-sort-button svg { opacity: 1; }

.catalog { display: grid; gap: 8px; }
.repo-item {
  display: flex; align-items: center; gap: 10px; min-width: 0;
  padding: 8px 10px; text-align: start; border-color: var(--edge);
}
.repo-item:hover, .repo-item:focus-visible { background: var(--ui-hover); }
.repo-icon {
  position: relative; flex: none; display: grid; place-items: center;
  width: var(--repo-icon-size, 32px); height: var(--repo-icon-size, 32px);
  background: var(--ui-accent-soft); color: var(--sea); border-radius: 8px;
}
.repo-icon > svg { width: 58%; height: 58%; }
.repo-label { flex: 1; min-width: 0; }
.repo-name, .repo-path { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.repo-name { font-size: calc(14px * var(--ui-font-scale)); font-weight: 650; }
.repo-path { color: var(--muted); margin-top: 2px; }
.repo-type, .repo-state { color: var(--muted); white-space: nowrap; font-size: calc(12px * var(--ui-font-scale)); }
.repo-type { font-family: Consolas, monospace; }
.repo-state[data-state="unreadable"], .repo-state[data-state="conflicts"] { color: var(--ui-danger); }
.repo-state[data-state="modified"] { color: var(--ui-ui-warning); }
.repo-state[data-state="clean"] { color: var(--ui-good); }
.repo-state::before {
  content: ""; display: inline-block; width: 6px; height: 6px; margin-inline-end: 5px;
  border-radius: 50%; background: currentColor; vertical-align: .1em;
}
.repo-meta { display: flex; align-items: center; gap: 10px; }
.repo-arrow { width: 15px; height: 15px; flex: none; color: var(--muted); }

.catalog[data-view="list"] { gap: 2px; }
.catalog[data-view="list"] .repo-item { border-color: transparent; border-top-color: var(--edge); }
.catalog[data-view="list"] .repo-item:hover, .catalog[data-view="list"] .repo-item:focus-visible { border-color: var(--sea); }
.catalog[data-view="list"] .repo-type { min-width: 2.4em; }
.catalog[data-view="list"] .repo-state { min-width: 5.2em; }

.catalog[data-view$="-icons"], .catalog[data-view="tiles"] {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--catalog-item-width)), 1fr));
}
.catalog[data-view="large-icons"] { --catalog-item-width: 150px; --repo-icon-size: 72px; }
.catalog[data-view="medium-icons"] { --catalog-item-width: 118px; --repo-icon-size: 50px; }
.catalog[data-view="small-icons"] { --catalog-item-width: 95px; --repo-icon-size: 30px; }
.catalog[data-view$="-icons"] .repo-item { flex-direction: column; gap: 7px; padding: 11px 6px; text-align: center; }
.catalog[data-view$="-icons"] .repo-label { width: 100%; }
.catalog[data-view="small-icons"] .repo-name { font-size: calc(12px * var(--ui-font-scale)); }
.repo-icon-state {
  position: absolute; inset: auto -2px -2px auto; width: 9px; height: 9px;
  border: 2px solid var(--ui-panel); border-radius: 50%; background: currentColor;
}
.repo-icon-state::before { content: none; }
.catalog[data-view="tiles"] { --catalog-item-width: 230px; --repo-icon-size: 46px; }
.catalog[data-view="tiles"] .repo-item {
  display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 10px; row-gap: 4px;
  padding: 10px; background: var(--ui-panel-muted);
}
.catalog[data-view="tiles"] .repo-item:hover, .catalog[data-view="tiles"] .repo-item:focus-visible { background: var(--ui-hover); }
.catalog[data-view="tiles"] .repo-icon { grid-row: span 2; }
.catalog[data-view="tiles"] .repo-meta { grid-column: 2; }

.catalog-details { overflow-x: auto; border: 1px solid var(--edge); border-radius: 8px; }
.catalog-details table { width: 100%; min-width: 540px; table-layout: fixed; border-collapse: collapse; font-size: calc(13px * var(--ui-font-scale)); }
.catalog-details th, .catalog-details td {
  padding: 8px 10px; text-align: start; border-bottom: 1px solid var(--edge);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.catalog-details th { padding: 0; background: var(--ui-panel-muted); color: var(--muted); font-weight: 650; }
.catalog-details th .catalog-sort-button { display: flex; width: 100%; padding: 8px; border: 0; border-radius: 0; background: transparent; color: inherit; }
.catalog-details th .catalog-sort-button:hover { background: var(--ui-hover); color: var(--sea); }
.catalog-details th .catalog-sort-button:focus-visible { outline-offset: -2px; }
.catalog-details th .catalog-sort-button span { overflow: hidden; text-overflow: ellipsis; }
.catalog-details th:nth-child(1) { width: 24%; }
.catalog-details th:nth-child(2) { width: 5em; }
.catalog-details th:nth-child(3) { width: 6em; }
.catalog-details th:nth-child(4) { width: 13%; }
.catalog-details td:not(:first-child) { color: var(--muted); }
.catalog-details td:first-child { padding: 2px 4px; }
.catalog-details tr:last-child td { border-bottom: 0; }
.catalog-details tbody tr:hover, .catalog-details tbody tr:focus-within { background: var(--ui-hover); }
.repo-details-link {
  display: flex; align-items: center; gap: 7px; width: 100%; min-width: 0;
  border: 0; padding: 6px; background: none;
}
.repo-details-link:focus-visible { outline-offset: -2px; }
.repo-details-link svg { width: 16px; height: 16px; flex: none; color: var(--sea); }
</style>
