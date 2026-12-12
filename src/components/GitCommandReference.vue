<script setup lang="ts">
import { computed, ref } from "vue";
import { CopyOutline, SearchOutline } from "@vicons/ionicons5";
import { useMessage } from "naive-ui";
import { api } from "../api";
import {
  filterGitCommands, GIT_COMMAND_COUNT, GIT_COMMAND_GROUPS, GIT_REFERENCE_VERSION, gitCommandName,
} from "../gitCommandReference";
import { useUiText } from "../uiText";

const { t } = useUiText();
const message = useMessage();
const query = ref("");
const category = ref("");
const groups = computed(() => filterGitCommands(query.value, category.value));
const resultCount = computed(() => groups.value.reduce((total, group) => total + group.commands.length, 0));
const filtered = computed(() => Boolean(query.value.trim() || category.value));

function clearFilters() {
  query.value = "";
  category.value = "";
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
  <main class="surface git-reference" aria-labelledby="git-reference-title">
    <div class="page-inner">
      <header class="page-title">
        <div>
          <small>GIT REFERENCE</small>
          <h1 id="git-reference-title">{{ t('Git 命令汇总', 'Git command reference') }}</h1>
          <p>{{ t('按分类查阅 Git 子命令和常用用法。示例仅供复制，Run 只运行帮助命令。', 'Browse Git subcommands and common usages by category. Examples can be copied; Run only opens Git help.') }}</p>
        </div>
        <span class="reference-version">Git {{ GIT_REFERENCE_VERSION }}</span>
      </header>

      <div class="panel reference-tools">
        <label class="reference-search">
          <SearchOutline aria-hidden="true" />
          <input v-model="query" type="search" :aria-label="t('搜索 Git 命令', 'Search Git commands')"
            :placeholder="t('搜索命令、参数或用途，例如 --unshallow', 'Search commands, options, or descriptions, e.g. --unshallow')" />
        </label>
        <select v-model="category" :aria-label="t('筛选命令分类', 'Filter by command category')">
          <option value="">{{ t('全部分类', 'All categories') }}</option>
          <option v-for="group in GIT_COMMAND_GROUPS" :key="group.id" :value="group.id">
            {{ t(group.label[0], group.label[1]) }} ({{ group.commands.length }})
          </option>
        </select>
        <button v-if="filtered" type="button" @click="clearFilters">{{ t('清除筛选', 'Clear filters') }}</button>
      </div>
      <p class="reference-meta" role="status">
        {{ t(`匹配 ${resultCount} / ${GIT_COMMAND_COUNT} 条目录命令`, `Matching ${resultCount} of ${GIT_COMMAND_COUNT} catalog commands`) }}
      </p>

      <section v-for="group in groups" :key="group.id" class="panel reference-group" :aria-labelledby="`git-reference-${group.id}`">
        <header>
          <h2 :id="`git-reference-${group.id}`">{{ t(group.label[0], group.label[1]) }}</h2>
          <span>{{ group.commands.length }}</span>
        </header>
        <ul class="reference-commands">
          <li v-for="{ name, zh, en, usages, expandUsages } in group.commands" :key="name" class="reference-item">
            <div class="reference-command">
              <code>{{ gitCommandName(name) }}</code>
              <span>{{ t(zh, en) }}</span>
              <button type="button" :title="t('复制命令名称', 'Copy command name')"
                :aria-label="t(`复制 ${gitCommandName(name)}`, `Copy ${gitCommandName(name)}`)" @click="copyCommand(gitCommandName(name))">
                <CopyOutline aria-hidden="true" />
              </button>
            </div>
            <details v-if="usages.length" :key="query.trim()" :open="expandUsages" class="reference-usages">
              <summary>{{ t('常用用法', 'Common usages') }} ({{ usages.length }})</summary>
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
      <div v-if="!groups.length" class="welcome">
        <h2>{{ t('未找到匹配的命令', 'No matching commands') }}</h2>
        <p>{{ t('试试其他关键词，或切换分类。', 'Try a different search term or category.') }}</p>
      </div>
      <p class="reference-note">
        {{ t('目录统计的是子命令，不是参数组合；用法只列常见示例，不含自定义别名或第三方扩展。可在终端使用', 'The catalog counts subcommands, not option combinations. Examples are selective and exclude custom aliases and third-party extensions. Use') }}
        <code>git help &lt;{{ t('命令名', 'command') }}&gt;</code> {{ t('查看本机 Git 版本的完整参数说明。', 'in a terminal for the full option reference for your installed Git version.') }}
      </p>
    </div>
  </main>
</template>

<style scoped>
.git-reference .page-title { flex-wrap: wrap; align-items: flex-start; }
.reference-version {
  border: 1px solid var(--edge); border-radius: 999px; background: var(--ui-panel);
  padding: 4px 10px; white-space: nowrap; font: 600 calc(12px * var(--ui-font-scale))/1.4 Consolas, monospace; color: var(--muted);
}
.reference-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px; }
.reference-search { position: relative; flex: 1 1 16rem; min-width: 0; }
.reference-search svg {
  pointer-events: none; position: absolute; inset-inline-start: 10px; inset-block-start: 50%;
  transform: translateY(-50%); width: 16px; height: 16px; color: var(--muted);
}
.git-reference .reference-search input { width: 100%; padding-inline-start: 34px; }
.reference-tools select { max-width: 100%; }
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
.reference-usages summary {
  width: fit-content; padding: 3px 6px; border-radius: 4px; cursor: pointer; font-size: calc(12px * var(--ui-font-scale));
}
.reference-usages summary:hover { color: var(--sea); background: var(--ui-hover); }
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
.reference-command .reference-run { font-size: calc(11px * var(--ui-font-scale)); }
.reference-command svg { width: 16px; height: 16px; }
.git-reference .reference-note { font-size: calc(12px * var(--ui-font-scale)); margin: 16px 0 0; }
@media (max-width: 740px) {
  .reference-command { grid-template-columns: minmax(0, 1fr) auto; row-gap: 2px; }
  .reference-command span { grid-row: 2; grid-column: 1; }
  .reference-command > button, .reference-actions { grid-row: 1 / span 2; grid-column: 2; }
}
</style>
