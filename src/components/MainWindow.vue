<script setup lang="ts">
/**
 * 主窗口内容：左侧项目列表 + 右侧详情（概览/变更/冲突/历史）
 * 在 NMessageProvider 内部渲染，负责把 message API 暴露到 window.$message
 */
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  CodeSlashOutline,
  FolderOpenOutline,
  GitNetworkOutline,
  RefreshOutline,
  TerminalOutline,
  CloudDownloadOutline,
  GlobeOutline,
} from "@vicons/ionicons5";
import { api, type Project } from "../api";
import { useProjectStore } from "../stores/projects";
import { useSettingsStore } from "../stores/settings";
import { createPoller } from "../polling";
import Library from "./Library.vue";
import Acquisition from "./Acquisition.vue";
import GitCommandReference from "./GitCommandReference.vue";
import "../workbench.css";
import ProjectSidebar from "./ProjectSidebar.vue";
import ProjectContextMenu from "./ProjectContextMenu.vue";
import StatusBadge from "./StatusBadge.vue";
import ScanDialog from "./ScanDialog.vue";
import SettingsPage from "./SettingsPage.vue";
import AppSidebar from "./AppSidebar.vue";
import { paletteHint, PROJECT_LIST_WIDTH, shortcutAction, type Section, type SettingsCategory } from "../preferences";
import { useSidebarResize } from "../useSidebarResize";
import { useUiText } from "../uiText";
import BatchUpdateDialog from "./BatchUpdateDialog.vue";
import CommandPalette from "./CommandPalette.vue";
import OverviewTab from "./tabs/OverviewTab.vue";
import ChangesTab from "./tabs/ChangesTab.vue";
import ConflictTab from "./tabs/ConflictTab.vue";
import HistoryTab from "./tabs/HistoryTab.vue";

const section = ref<Section>("home");
const projectContextMenu = ref<InstanceType<typeof ProjectContextMenu> | null>(null);
watch(section, () => projectContextMenu.value?.close());

function openProjectContextMenu(event: MouseEvent, project: Project) {
  projectContextMenu.value?.open(event, project);
}

const settingsJump = ref<{ category?: SettingsCategory }>({});
const settingsVisited = ref(false);
const { t } = useUiText();
function openSettings(category?: SettingsCategory) {
  settingsVisited.value = true;
  section.value = "settings";
  // A fresh request also handles selecting the same category after scrolling away.
  settingsJump.value = { category };
}
function navigate(next: Section) {
  if (next === "settings") openSettings();
  else section.value = next;
}
const acquiring = ref(false);
const message = useMessage();
// 供所有子组件（对话框等）以 window.$message 方式调用
window.$message = message;

const projectStore = useProjectStore();
const settingsStore = useSettingsStore();

const activeTab = ref("overview");
const addShow = ref(false);

const batchShow = ref(false);
const batchTargets = ref<Project[]>([]);

const refreshing = ref(false);
const projectList = ref<HTMLElement>();
const {
  width: listWidth, minWidth: listMinWidth, maxWidth: listMaxWidth, resizing: resizingList,
  startResize, moveResize, finishResize, cancelResize, resizeWithKey, resetWidth,
} = useSidebarResize(projectList, () => settingsStore.settings.ui.projectListWidth, () => section.value !== "studio",
  width => settingsStore.change(s => { s.ui.projectListWidth = width; }).catch(error => {
    message.error(`${t("无法保存列表宽度", "Could not save the list width")}: ${String(error)}`);
  }),
  // Reserve 360 px for details plus the 8 px divider when the window allows it.
  { limits: PROJECT_LIST_WIDTH, fit: available => available - 368 },
);
const paletteShow = ref(false);
const dragOver = ref(false);
const updating = ref(new Set<string>());
const refreshPoll = createPoller(refreshAll, e => message.error(String(e)));
const updatePoll = createPoller(runAutoPull, e => message.error(String(e)));
let disposed = false;
let unlistenDrag: (() => void) | null = null;

const configReady = ref(false);
const configLoading = ref(false);
const configError = ref("");
async function initialize() {
  if (configLoading.value || configReady.value) return;
  configLoading.value = true;
  configError.value = "";
  try {
    await projectStore.load();
    await settingsStore.load();
    navigate(settingsStore.settings.ui.startupPage);
    configReady.value = true;
    void settingsStore.loadWallpaper();
  } catch (e) {
    configError.value = String(e);
    return;
  } finally {
    configLoading.value = false;
  }
  if (disposed) return;
  window.addEventListener("keydown", onHotkey);
  void setupDragDrop();
  setupAutoRefresh();
  setupAutoPull();
  await refreshAll();
}
onMounted(initialize);

/** 拖拽文件夹批量添加仓库 */
async function setupDragDrop() {
  try {
    const stop = await getCurrentWebviewWindow().onDragDropEvent((event) => {
      if (disposed) return;
      if (event.payload.type === "over") {
        dragOver.value = true;
      } else if (event.payload.type === "drop") {
        dragOver.value = false;
        void handleDropPaths(event.payload.paths);
      } else {
        dragOver.value = false;
      }
    });
    if (disposed) stop(); else unlistenDrag = stop;
  } catch {
    // 拖拽监听不可用时忽略
  }
}

async function handleDropPaths(paths: string[]) {
  if (!paths.length || disposed) return;
  try {
    const hits = await api.detectManyVcs(paths);
    if (disposed) return;
    const candidates: Project[] = [];
    for (const hit of hits) {
      if (!hit || (hit.vcs !== "git" && hit.vcs !== "svn")) continue;
      const { root: path, vcs } = hit;
      candidates.push({ path, vcs, name: path.split(/[\\/]/).filter(Boolean).pop() || path,
        alias: "", color: "", group: "", auto_update: false });
    }
    if (!candidates.length) { message.warning("拖入的内容中没有发现 Git 或 SVN 仓库"); return; }
    const { added, duplicates } = await projectStore.addProjects(candidates);
    if (disposed) return;
    const skipped = paths.length - candidates.length;
    const counts = [duplicates ? `重复 ${duplicates} 项` : "", skipped ? `未识别 ${skipped} 项` : ""].filter(Boolean).join("，");
    if (added) message.success(`已添加 ${added} 个项目${counts ? `（${counts}）` : ""}`);
    else message.info(`未新增项目（${counts}）`);
  } catch (e) { if (!disposed) message.error(String(e)); }
}

function onHotkey(e: KeyboardEvent) {
  if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select,[role="textbox"],[role="dialog"]'))) return;
  const action = shortcutAction(settingsStore.settings.ui.shortcuts, e);
  if (!action) return;
  e.preventDefault();
  if (action === "palette") paletteShow.value = true;
  else if (action === "refresh") void refreshAll();
  else navigate(action);
}

function toggleSidebar() {
  void settingsStore.change(s => { s.ui.appearance.compactNav = !s.ui.appearance.compactNav; })
    .catch(e => message.error(String(e)));
}

function saveSidebarWidth(width: number) {
  return settingsStore.change(s => { s.ui.appearance.sidebarWidth = width; })
    .catch(e => { message.error(String(e)); });
}

/** 定时自动拉取：仅对开启了「自动更新」的仓库执行 */
function setupAutoPull() {
  updatePoll(configReady.value && !disposed ? settingsStore.settings.auto_update_interval_mins * 60_000 : 0);
}

async function runAutoPull() {
  const targets = projectStore.projects.filter((p) => p.auto_update);
  if (targets.length === 0) return;
  for (const p of targets) {
    if (disposed || !settingsStore.settings.auto_update_interval_mins) break;
    if (updating.value.has(p.path) || !projectStore.projects.some(x => x.path === p.path && x.auto_update)) continue;
    updating.value.add(p.path);
    try {
      const r = await api.pull(p.path, p.vcs);
      if (r.record_warning) message.warning(`${p.name} 更新已完成，但更新时间未保存：${r.record_warning}`);
      await api
        .appendAutoLog({
          time: new Date().toISOString(),
          kind: "auto",
          project: p.name,
          path: p.path,
          ok: r.ok,
          has_conflict: r.has_conflict,
          summary: r.output.slice(0, 200),
        })
        .catch(e => message.warning(`${p.name} 的更新日志未保存：${String(e)}`));
      if (r.has_conflict) {
        message.warning(`${p.name} 自动拉取出现冲突，请手动处理`);
      }
    } catch (e) {
      await api
        .appendAutoLog({
          time: new Date().toISOString(),
          kind: "auto",
          project: p.name,
          path: p.path,
          ok: false,
          has_conflict: false,
          summary: String(e).slice(0, 200),
        })
        .catch(e => message.warning(`${p.name} 的更新日志未保存：${String(e)}`));
    } finally {
      updating.value.delete(p.path);
      await projectStore.refreshStatus(p.path);
    }
  }
}

function setupAutoRefresh() {
  refreshPoll(configReady.value && !disposed ? settingsStore.settings.auto_refresh_secs * 1000 : 0);
}

// 设置变化后重建定时器
watch(
  () => settingsStore.settings.auto_refresh_secs,
  () => setupAutoRefresh(),
);
watch(
  () => settingsStore.settings.auto_update_interval_mins,
  () => setupAutoPull(),
);

onUnmounted(() => {
  disposed = true;
  window.removeEventListener("keydown", onHotkey);
  refreshPoll(0);
  updatePoll(0);
  if (unlistenDrag) unlistenDrag();
});

async function refreshAll() {
  if (refreshing.value) return;
  refreshing.value = true;
  try { await projectStore.refreshAll(); } finally { refreshing.value = false; }
}

const project = computed(() => projectStore.selectedProject);
const status = computed(() =>
  project.value ? projectStore.statuses[project.value.path] : null,
);
const remoteUrl = computed(() =>
  project.value ? projectStore.remoteUrls[project.value.path] || "" : "",
);

function openRemote() {
  const p = project.value;
  if (!p) return;
  api
    .openRepoHome(p.path, p.vcs)
    .catch((e) => message.error(String(e)));
}

function openDir() {
  const p = project.value;
  if (!p) return;
  api
    .openIn(p.path, "explorer")
    .catch((e) => message.error(String(e)));
}

async function pullProject(p: Project, navigate = false) {
  if (updating.value.has(p.path)) return;
  updating.value.add(p.path);
  try {
    const r = await api.pull(p.path, p.vcs);
    if (r.record_warning) message.warning(`${p.name} 更新已完成，但更新时间未保存：${r.record_warning}`);
    if (r.has_conflict) {
      message.warning(`${p.name} 更新出现冲突，请到冲突页处理`);
      if (navigate && project.value?.path === p.path) activeTab.value = "conflict";
    } else if (r.ok) {
      message.success("更新完成");
    } else {
      message.error("更新失败");
    }
  } catch (e) {
    message.error(String(e));
  } finally {
    updating.value.delete(p.path);
    void projectStore.refreshStatus(p.path);
  }
}

function startBatchUpdate() {
  if (!projectStore.batchSelection.length) return;
  batchTargets.value = [...projectStore.batchSelection];
  batchShow.value = true;
}

function onPullOne(p: Project) { void pullProject(p); }

function gotoConflict() {
  activeTab.value = "conflict";
}

/** 命令面板打开指定项目 */
function paletteOpenProject(p: Project) {
  section.value = "studio";
  projectStore.batchMode = false;
  projectStore.select(p.path);
}
</script>

<template>
  <div v-if="!configReady" style="padding: 24px">
    <n-alert v-if="configError" type="error" title="无法加载配置，已暂停项目操作">
      <p>{{ configError }}</p>
      <p>请检查文件内容或访问权限，修复后重新读取。GitMgr 不会用空清单覆盖原文件。</p>
      <n-button @click="initialize">重新读取</n-button>
    </n-alert>
    <span v-else>正在读取配置…</span>
  </div>
  <div v-else class="shell">
    <AppSidebar :section="section" :compact="settingsStore.settings.ui.appearance.compactNav"
      :width="settingsStore.settings.ui.appearance.sidebarWidth" :save-width="saveSidebarWidth"
      :busy="acquiring" :shortcut="paletteHint(settingsStore.settings.ui.shortcuts)"
      @navigate="navigate" @category="openSettings" @toggle="toggleSidebar" @palette="paletteShow = true" />
    <div class="shell-body" :style="settingsStore.wallpaper ? { '--wallpaper': 'url(' + settingsStore.wallpaper + ')' } : undefined">
  <Library v-show="section === 'home'" :active="section === 'home'" class="shell-pane"
    @open="paletteOpenProject" @add="addShow = true" @acquire="navigate('acquire')"
    @project-context-menu="openProjectContextMenu" />
  <Acquisition v-show="section === 'acquire'" :active="section === 'acquire'" class="shell-pane" @busy="acquiring = $event" @open="paletteOpenProject" />
  <GitCommandReference v-if="section === 'git-commands'" class="shell-pane" />
  <SettingsPage v-if="settingsVisited" v-show="section === 'settings'" :jump="settingsJump" :active="section === 'settings'" />
  <div v-show="section === 'studio'" class="studio shell-pane" :class="{ 'is-resizing': resizingList }">
    <aside id="studio-project-list" ref="projectList" class="studio-list" :style="{ width: listWidth + 'px' }"
      :aria-label="t('工作副本列表', 'Working copy list')">
      <ProjectSidebar
        @refresh-all="refreshAll"
        @open-add="addShow = true"
        @open-palette="paletteShow = true"
        @batch-update="startBatchUpdate"
        @project-context-menu="openProjectContextMenu"
      />
    </aside>
    <div class="studio-resizer" role="separator" aria-orientation="vertical" aria-controls="studio-project-list" tabindex="0"
      :aria-label="t('调整工作副本列表宽度', 'Resize working copy list')"
      :aria-valuemin="listMinWidth" :aria-valuemax="listMaxWidth" :aria-valuenow="listWidth"
      :title="t('拖动调整宽度，双击恢复默认', 'Drag to resize; double-click to reset')"
      @pointerdown="startResize" @pointermove="moveResize" @pointerup="finishResize"
      @pointercancel="cancelResize" @lostpointercapture="cancelResize" @keydown="resizeWithKey" @dblclick="resetWidth" />

    <div class="studio-detail">
      <template v-if="project">
        <!-- 项目头部 -->
        <div class="proj-header">
          <div class="proj-title">
            <span class="proj-name">{{ project.name }}</span>
            <StatusBadge :status="status" />
            <n-tag size="small" :bordered="false" round>
              {{ project.vcs === "git" ? "Git" : "SVN" }}
            </n-tag>
          </div>
          <div
            class="proj-path"
            :title="t('点击在资源管理器中打开','Open in File Explorer')"
            @click="openDir"
          >
            <n-icon :component="FolderOpenOutline" size="12" />
            <span class="proj-path-text">{{ project.path }}</span>
          </div>
          <div
            v-if="remoteUrl"
            class="proj-remote"
            :title="'点击在浏览器打开：' + remoteUrl"
            @click="openRemote"
          >
            <n-icon :component="GlobeOutline" size="12" />
            <span class="proj-remote-text">{{ remoteUrl }}</span>
          </div>
          <div class="proj-actions">
            <n-space size="small">
              <n-button size="small" :loading="refreshing" @click="refreshAll">
                <template #icon><n-icon :component="RefreshOutline" /></template>
                {{ t('刷新', 'Refresh') }}
              </n-button>
              <n-button size="small" type="primary" :loading="updating.has(project.path)" @click="pullProject(project, true)">
                <template #icon><n-icon :component="CloudDownloadOutline" /></template>
                {{ t('更新', 'Update') }} ({{ project.vcs === "git" ? "pull" : "update" }})
              </n-button>
              <n-button
                size="small"
                @click="api.openIn(project.path, 'explorer').catch((e) => message.error(String(e)))"
              >
                <template #icon><n-icon :component="FolderOpenOutline" /></template>
                {{ t('目录', 'Folder') }}
              </n-button>
              <n-button
                size="small"
                @click="api.openIn(project.path, 'vscode').catch((e) => message.error(String(e)))"
              >
                <template #icon><n-icon :component="CodeSlashOutline" /></template>
                VS Code
              </n-button>
              <n-button
                size="small"
                @click="api.openIn(project.path, 'terminal').catch((e) => message.error(String(e)))"
              >
                <template #icon><n-icon :component="TerminalOutline" /></template>
                {{ t('终端', 'Terminal') }}
              </n-button>
              <n-button
                size="small"
                :title="t('在浏览器中打开仓库页面','Open repository in browser')"
                @click="api.openRepoHome(project.path, project.vcs).catch((e) => message.error(String(e)))"
              >
                <template #icon><n-icon :component="GlobeOutline" /></template>
                {{ t('浏览器', 'Browser') }}
              </n-button>
            </n-space>
          </div>
        </div>

        <!-- Tab 区域 -->
        <n-tabs
          v-model:value="activeTab"
          type="line"
          size="medium"
          style="flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0 16px"
          pane-wrapper-style="flex: 1; min-height: 0;"
          pane-style="height: 100%; overflow: hidden;"
        >
          <n-tab-pane name="overview" :tab="t('概览','Overview')">
            <OverviewTab :project="project" @goto="(t: string) => (activeTab = t)" />
          </n-tab-pane>
          <n-tab-pane name="changes" :tab="t('变更','Changes')">
            <ChangesTab :project="project" @goto-conflict="gotoConflict" />
          </n-tab-pane>
          <n-tab-pane name="conflict" :tab="t('冲突','Conflicts')">
            <ConflictTab :project="project" />
          </n-tab-pane>
          <n-tab-pane name="history" :tab="t('历史','History')">
            <HistoryTab :project="project" :active="section === 'studio' && activeTab === 'history'" />
          </n-tab-pane>
        </n-tabs>
      </template>

      <section v-else class="empty-main" aria-labelledby="studio-empty-heading">
        <GitNetworkOutline class="workbench-empty-icon" aria-hidden="true" />
        <h2 id="studio-empty-heading">{{ projectStore.projects.length ? t('选择一个工作副本', 'Select a working copy') : t('还没有工作副本', 'No working copies yet') }}</h2>
        <p v-if="projectStore.projects.length">{{ t('在左侧选择仓库，查看它的分支、变更和提交历史。', 'Choose a repository from the list to see its branch, changes, and commit history.') }}</p>
        <p v-else>{{ t('添加已有的 Git 或 SVN 工作副本，即可在这里管理它。', 'Add an existing Git or SVN working copy to manage it here.') }}</p>
        <button v-if="!projectStore.projects.length" class="workbench-button primary" @click="addShow = true">{{ t('添加项目', 'Add repository') }}</button>
      </section>
    </div>
  </div></div></div>

  <!-- 拖拽遮罩 -->
  <div v-if="dragOver" class="drag-mask">
    <div class="drag-hint">松开鼠标，批量添加仓库（自动向上定位仓库根）</div>
  </div>

  <template v-if="configReady">
  <ProjectContextMenu ref="projectContextMenu" @pull-project="onPullOne" />
  <ScanDialog v-model:show="addShow" />
  <BatchUpdateDialog v-model:show="batchShow" :projects="batchTargets" />
  <CommandPalette
    v-model:show="paletteShow"
    @open-add="addShow = true"
    @open-settings="navigate('settings')"
    @batch-update="startBatchUpdate"
    @refresh-all="refreshAll"
    @pull-project="onPullOne"
    @open-project="paletteOpenProject"
  />
  </template>
</template>

<style>
body { font-size: calc(14px * var(--ui-font-scale)); }
.proj-header {
  flex: none;
  padding: 14px 16px 0;
}
.proj-title {
  display: flex;
  align-items: center;
  gap: 10px;
}
.proj-title .proj-name {
  font-size: calc(17px * var(--ui-font-scale));
  font-weight: 700;
}
.proj-path {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-size: calc(12px * var(--ui-font-scale));
  margin-top: 3px;
  cursor: pointer;
  max-width: 100%;
  overflow: hidden;
}
.proj-path:hover {
  color: var(--sea);
}
.proj-path-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.proj-remote {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  font-size: calc(12px * var(--ui-font-scale));
  margin-top: 2px;
  cursor: pointer;
  max-width: 100%;
  overflow: hidden;
}
.proj-remote:hover {
  color: var(--sea);
}
.proj-remote-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.proj-actions {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.palette-btn {
  flex: none;
}
.drag-mask {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: rgba(0, 120, 212, 0.15);
  border: 3px dashed var(--sea);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.drag-hint {
  background: var(--ui-panel);
  padding: 24px 40px;
  border-radius: 10px;
  font-size: calc(16px * var(--ui-font-scale));
  font-weight: 600;
  box-shadow: 0 8px 40px rgba(0, 0, 0, 0.2);
}
.empty-main {
  flex: 1; min-height: 0; overflow: auto; text-align: center;
  padding: clamp(32px, 10vh, 84px) var(--workbench-gutter) 24px;
}
.empty-main h2 { margin: 10px 0 6px; font-size: calc(18px * var(--ui-font-scale)); }
.empty-main p { max-width: 54ch; margin: 0 auto; color: var(--muted); line-height: 1.6; }
.empty-main button { margin-top: 12px; }
</style>
