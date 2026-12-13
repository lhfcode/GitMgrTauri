<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { CloseCircleOutline, CopyOutline, SearchOutline, Star, StarOutline } from "@vicons/ionicons5";
import { NDropdown, useMessage } from "naive-ui";
import { api } from "../api";
import {
  filterGitCommands, GIT_COMMAND_COUNT, GIT_COMMAND_GROUPS, GIT_REFERENCE_VERSION, gitCommandName,
} from "../gitCommandReference";
import { useSettingsStore } from "../stores/settings";
import { useUiText } from "../uiText";

const { t } = useUiText();
const message = useMessage();
const settingsStore = useSettingsStore();
const query = ref("");
const searchInput = ref<HTMLInputElement>();
function clearSearch() {
  query.value = "";
  searchInput.value?.focus();
}
const tab = ref("all");
const favoriteNames = computed(() => new Set(settingsStore.settings.ui.gitCommandFavorites));
const favoriteCount = computed(() => GIT_COMMAND_GROUPS.reduce((total, group) =>
  total + group.commands.filter(([name]) => favoriteNames.value.has(name)).length, 0));
const tabs = computed(() => [
  { id: "all", label: t("全部命令", "All commands"), count: GIT_COMMAND_COUNT },
  { id: "favorites", label: t("我的收藏", "My favorites"), count: favoriteCount.value },
]);
const tabIsFavorites = computed(() => tab.value === "favorites");
const activeTab = computed(() => tabs.value.find(item => item.id === tab.value) ?? tabs.value[0]);
const groups = computed(() => filterGitCommands(
  query.value,
  "",
  tabIsFavorites.value ? favoriteNames.value : undefined,
));
const resultCount = computed(() => groups.value.reduce((total, group) => total + group.commands.length, 0));

async function onTabKeydown(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const index = tabs.value.findIndex(item => item.id === tab.value);
  const length = tabs.value.length;
  let next: number;
  switch (event.key) {
    case "ArrowLeft": next = (index + length - 1) % length; break;
    case "ArrowRight": next = (index + 1) % length; break;
    case "Home": next = 0; break;
    case "End": next = length - 1; break;
    default: return;
  }
  event.preventDefault();
  const list = event.currentTarget as HTMLElement;
  tab.value = tabs.value[next].id;
  await nextTick();
  list.querySelector<HTMLElement>(`#git-command-tab-${tab.value}`)?.focus();
}

const menuOpen = ref(false);
const menu = ref<{ name: string; x: number; y: number } | null>(null);
const savingFavorites = ref(new Set<string>());
function favoriteAction(name: string) {
  return favoriteNames.value.has(name)
    ? t("取消收藏", "Remove from favorites") : t("加入收藏", "Add to favorites");
}
const favoriteOptions = computed(() => menu.value ? [{
  key: "favorite", label: favoriteAction(menu.value.name),
  disabled: savingFavorites.value.has(menu.value.name),
}] : []);

function showFavoriteMenu(event: MouseEvent, name: string) {
  menu.value = { name, x: event.clientX, y: event.clientY };
  menuOpen.value = true;
}

function closeFavoriteMenu() { menuOpen.value = false; }
watch([tab, query], closeFavoriteMenu);

function selectFavoriteAction() {
  if (!menuOpen.value) return;
  const name = menu.value?.name;
  closeFavoriteMenu();
  if (name) void toggleFavorite(name);
}

async function toggleFavorite(name: string) {
  if (savingFavorites.value.has(name)) return;
  savingFavorites.value.add(name);
  const add = !favoriteNames.value.has(name);
  try {
    await settingsStore.change(current => {
      const names = current.ui.gitCommandFavorites;
      current.ui.gitCommandFavorites = add
        ? [...new Set([...names, name])] : names.filter(item => item !== name);
    });
    message.success(add ? t("已加入收藏", "Added to favorites") : t("已取消收藏", "Removed from favorites"));
  } catch (error) {
    message.error(t(`无法保存收藏：${error}`, `Could not save favorites: ${error}`));
  } finally {
    savingFavorites.value.delete(name);
  }
}

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    message.success(t(`已复制 ${command}`, `Copied ${command}`));
  } catch {
    message.error(t("无法访问剪贴板，请手动选中命令复制。", "Cannot access the clipboard. Select the command text and copy it manually."));
  }
}

async function runGitHelp(topic: string) {
  try {
    await api.openGitHelp(topic);
  } catch (error) {
    message.error(t(`无法打开 Git 帮助：${error}`, `Could not open Git help: ${error}`));
  }
}
</script>

<template>
  <main class="surface git-reference" aria-labelledby="git-reference-title" @keydown.esc="closeFavoriteMenu">
    <div class="page-inner">
      <header class="page-title">
        <div>
          <small>GIT REFERENCE</small>
          <h1 id="git-reference-title">{{ t('Git 命令汇总', 'Git command reference') }}</h1>
          <p>{{ t('按分类查阅 Git 子命令和常用用法。示例仅供复制，Run 只运行帮助命令。', 'Browse Git subcommands and common usages by category. Examples can be copied; Run only opens Git help.') }}</p>
        </div>
        <span class="reference-version">Git {{ GIT_REFERENCE_VERSION }}</span>
      </header>

      <div class="reference-tabs" role="tablist" :aria-label="t('命令视图', 'Command views')" @keydown="onTabKeydown">
        <button v-for="item in tabs" :id="`git-command-tab-${item.id}`" :key="item.id" type="button" role="tab"
          :aria-selected="tab === item.id" :tabindex="tab === item.id ? 0 : -1" aria-controls="git-command-panel"
          @click="tab = item.id">
          <Star v-if="item.id === 'favorites'" aria-hidden="true" />
          {{ item.label }}<span v-if="item.id === 'favorites'" class="reference-tab-count">{{ item.count }}</span>
        </button>
      </div>

      <div class="panel reference-tools">
        <div class="reference-search">
          <SearchOutline class="reference-search-icon" aria-hidden="true" />
          <input ref="searchInput" v-model="query" type="search" :aria-label="t('搜索 Git 命令', 'Search Git commands')"
            :placeholder="t('搜索命令、参数或用途，例如 --unshallow', 'Search commands, options, or descriptions, e.g. --unshallow')"
            @keydown.esc.prevent="clearSearch" />
          <button v-if="query" type="button" class="reference-search-clear"
            :aria-label="t('清空搜索','Clear search')" @click="clearSearch"><CloseCircleOutline aria-hidden="true" /></button>
        </div>
        <button v-if="query" type="button" @click="query = ''">{{ t('清除搜索', 'Clear search') }}</button>
      </div>
      <div id="git-command-panel" role="tabpanel" :aria-labelledby="`git-command-tab-${tab}`" tabindex="0">
        <p class="reference-meta" role="status">
          {{ t(`匹配 ${resultCount} / ${activeTab.count} 条命令`, `Matching ${resultCount} of ${activeTab.count} commands`) }}
        </p>

        <section v-for="group in groups" :key="group.id" class="panel reference-group" :aria-labelledby="`git-reference-${group.id}`">
          <header>
            <h2 :id="`git-reference-${group.id}`">{{ t(group.label[0], group.label[1]) }}</h2>
            <span>{{ group.commands.length }}</span>
          </header>
          <ul class="reference-commands">
            <li v-for="{ name, zh, en, usages, expandUsages } in group.commands" :key="name" class="reference-item"
              @contextmenu.prevent="showFavoriteMenu($event, name)">
              <div class="reference-command">
                <code>{{ gitCommandName(name) }}</code>
                <span>{{ t(zh, en) }}</span>
                <div class="reference-actions">
                  <button type="button" class="reference-favorite" :class="{ 'is-favorite': favoriteNames.has(name) }"
                    :title="favoriteAction(name)" :aria-label="`${favoriteAction(name)} · ${gitCommandName(name)}`"
                    :disabled="savingFavorites.has(name)" @click="toggleFavorite(name)">
                    <component :is="favoriteNames.has(name) ? Star : StarOutline" aria-hidden="true" />
                  </button>
                  <button type="button" :title="t('复制命令名称', 'Copy command name')"
                    :aria-label="t(`复制 ${gitCommandName(name)}`, `Copy ${gitCommandName(name)}`)" @click="copyCommand(gitCommandName(name))">
                    <CopyOutline aria-hidden="true" />
                  </button>
                </div>
              </div>
              <details v-if="usages.length" :key="query.trim()" :open="expandUsages" class="reference-usages">
                <summary class="workbench-disclosure">{{ t('常用用法', 'Common usages') }} ({{ usages.length }})</summary>
                <ul>
                  <li v-for="[args, usageZh, usageEn] in usages" :key="args" class="reference-command reference-usage">
                    <code>{{ gitCommandName(name) }} {{ args }}</code>
                    <span>{{ t(usageZh, usageEn) }}</span>
                    <button type="button" :title="t('复制完整命令', 'Copy full command')"
                      :aria-label="t(`复制 ${gitCommandName(name)} ${args}`, `Copy ${gitCommandName(name)} ${args}`)"
                      @click="copyCommand(`${gitCommandName(name)} ${args}`)">
                      <CopyOutline aria-hidden="true" />
                    </button>
                  </li>
                  <li class="reference-command reference-usage">
                    <code>git help {{ name }}</code>
                    <span>{{ t('完整参数说明', 'Full option reference') }}</span>
                    <div class="reference-actions">
                      <button type="button" class="reference-run" :title="t('在终端运行帮助命令', 'Run help in a terminal')"
                        :aria-label="t(`运行 git help ${name}`, `Run git help ${name}`)" @click="runGitHelp(name)">Run</button>
                      <button type="button" :title="t('复制帮助命令', 'Copy help command')"
                        :aria-label="t(`复制 git help ${name}`, `Copy git help ${name}`)" @click="copyCommand(`git help ${name}`)">
                        <CopyOutline aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                </ul>
              </details>
            </li>
          </ul>
        </section>
        <div v-if="tabIsFavorites && !favoriteCount" class="welcome">
          <h2>{{ t('暂无收藏', 'No favorites yet') }}</h2>
          <p>{{ t('右键点击任意命令，选择「加入收藏」，也可以点击命令旁的星标。', 'Right-click a command and choose Add to favorites, or select the star beside it.') }}</p>
        </div>
        <div v-else-if="!groups.length" class="welcome">
          <h2>{{ t('未找到匹配的命令', 'No matching commands') }}</h2>
          <p>{{ t('试试其他关键词。', 'Try a different search term.') }}</p>
        </div>
      </div>
      <p class="reference-note">
        {{ t('目录统计的是子命令，不是参数组合；用法只列常见示例，不含自定义别名或第三方扩展。可在终端使用', 'The catalog counts subcommands, not option combinations. Examples are selective and exclude custom aliases and third-party extensions. Use') }}
        <code>git help &lt;{{ t('命令名', 'command') }}&gt;</code> {{ t('查看本机 Git 版本的完整参数说明。', 'in a terminal for the full option reference for your installed Git version.') }}
      </p>
      <n-dropdown trigger="manual" :show="menuOpen" :options="favoriteOptions" :x="menu?.x ?? 0" :y="menu?.y ?? 0"
        placement="bottom-start" :animated="settingsStore.settings.ui.motion !== 'off'"
        @select="selectFavoriteAction" @clickoutside="closeFavoriteMenu" />
    </div>
  </main>
</template>

<style scoped>
.git-reference .page-title { flex-wrap: wrap; align-items: flex-start; }
.reference-version {
  border: 1px solid var(--edge); border-radius: 999px; background: var(--ui-panel);
  padding: 4px 10px; white-space: nowrap; font: 600 calc(12px * var(--ui-font-scale))/1.4 Consolas, monospace; color: var(--muted);
}
.reference-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.git-reference .reference-tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; }
.git-reference .reference-tabs button[aria-selected="true"] { background: var(--ui-accent-soft); border-color: var(--sea); color: var(--sea); }
.reference-tabs svg { width: 14px; height: 14px; }
.reference-tab-count { min-width: 1em; text-align: center; color: var(--muted); }
.reference-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px; }
.reference-search { position: relative; flex: 1 1 16rem; min-width: 0; }
.reference-search-icon {
  pointer-events: none; position: absolute; inset-inline-start: 10px; inset-block-start: 50%;
  transform: translateY(-50%); width: 16px; height: 16px; color: var(--muted);
}
.git-reference .reference-search input { appearance: none; width: 100%; padding-inline: 34px; }
.reference-search input::-webkit-search-cancel-button { display: none; }
.git-reference .reference-search-clear {
  position: absolute; inset-inline-end: 5px; inset-block-start: 50%; transform: translateY(-50%);
  display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; background: transparent; color: var(--muted);
}
.reference-search-clear svg { width: 16px; height: 16px; }
.git-reference .reference-meta { font-size: calc(12px * var(--ui-font-scale)); margin: 10px 0 12px; }
.reference-group { padding: 0; margin-bottom: 14px; }
.reference-group header {
  display: flex; align-items: center; gap: 10px; padding: 12px 15px;
  border-radius: 9px 9px 0 0; background: var(--ui-panel-muted);
}
.reference-group header span { color: var(--muted); font-size: calc(12px * var(--ui-font-scale)); }
.reference-commands, .reference-usages ul { list-style: none; margin: 0; }
.reference-commands { padding: 0 14px; }
.reference-item + .reference-item { border-top: 1px solid var(--edge); }
.reference-usages { margin: 0 0 8px; color: var(--muted); }
.reference-usages summary { font-size: calc(12px * var(--ui-font-scale)); }
.reference-usages ul {
  margin-top: 4px; padding: 0 8px; border-radius: 6px; background: var(--ui-panel-muted);
}
.reference-usage + .reference-usage { border-top: 1px solid var(--edge); }
.reference-command {
  display: grid; grid-template-columns: minmax(0, min(38%, 13rem)) minmax(0, 1fr) auto;
  align-items: center; gap: 8px 14px; padding: 6px 0;
}
.reference-command code { color: var(--sea); font: 600 calc(13px * var(--ui-font-scale))/1.45 Consolas, monospace; overflow-wrap: anywhere; }
.reference-command span { color: var(--muted); line-height: 1.5; overflow-wrap: anywhere; }
.git-reference .reference-command button { display: grid; place-items: center; padding: 0; width: 30px; height: 30px; }
.reference-actions { display: flex; gap: 8px; }
.git-reference .reference-favorite.is-favorite { color: var(--ui-ui-warning); }
.reference-command .reference-run { font-size: calc(11px * var(--ui-font-scale)); }
.reference-command svg { width: 16px; height: 16px; }
.git-reference .reference-note { font-size: calc(12px * var(--ui-font-scale)); margin: 16px 0 0; }
@media (max-width: 740px) {
  .reference-command { grid-template-columns: minmax(0, 1fr) auto; row-gap: 2px; }
  .reference-command span { grid-row: 2; grid-column: 1; }
  .reference-command > button, .reference-actions { grid-row: 1 / span 2; grid-column: 2; }
}
</style>
