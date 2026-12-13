<script setup lang="ts">
/**
 * 添加项目对话框：手动添加单个目录 或 批量扫描目录发现仓库
 */
import { computed, onBeforeUnmount, ref, watch } from "vue";
import {invoke} from "@tauri-apps/api/core";
import { api, type ScanHit } from "../api";
import { projectPathKey, useProjectStore } from "../stores/projects";
import { useSettingsStore } from "../stores/settings";
import WorkbenchGroupField from "./WorkbenchGroupField.vue";
import WorkbenchNumberField from "./WorkbenchNumberField.vue";

const emit = defineEmits<{ close: [] }>();

const projectStore = useProjectStore();
const settingsStore = useSettingsStore();

const tab = ref<"scan" | "manual">("scan");
const show = defineModel<boolean>("show", { default: false });

// 批量扫描
const root = ref("");
const minDepth = 1;
const maxDepth = 8;
const depth = ref<number | string>(settingsStore.settings.scan_depth || 3);
const scanDepth = computed(() => clampDepth(depth.value));

function clampDepth(value: number | string) {
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? Math.min(maxDepth, Math.max(minDepth, Math.trunc(numeric)))
    : minDepth;
}

const scanning = ref(false);
const hits = ref<ScanHit[]>([]);
const scanned = ref(false);
const emptyScanMessage = ref("");
const checkedPaths = ref<string[]>([]);

// 手动添加
const manualPath = ref("");
async function choose(manual:boolean) { try { const path = await invoke<string|null>('choose_directory'); if(path && show.value) (manual ? manualPath : root).value=path; } catch(e) {window.$message?.error(String(e))} }

// 分组选择：可选已有分组，也可输入新分组名
const group = ref<string | null>(null);

// 开关弹窗即切换会话，不等待离场动画；仅保留扫描目录和深度。
let session = 0;
const detecting = ref(false);
const saving = ref(false); // 已发出的写入不能取消，跨会话保持互斥。
const submitting = computed(() => detecting.value || saving.value);
function resetSession() {
  session++;
  tab.value = "scan";
  manualPath.value = "";
  group.value = null;
  emptyScanMessage.value = "";
  hits.value = [];
  checkedPaths.value = [];
  scanned.value = false;
  scanning.value = false;
  detecting.value = false;
}
watch(show, resetSession, { flush: "sync" });
onBeforeUnmount(resetSession);

const registeredKeys = computed(() => new Set(projectStore.projects.map(p => projectPathKey(p.path))));
// 拖放等入口也可登记项目；同步剔除已登记行，但不重新选中用户取消的行。
watch(() => scanned.value ? registeredKeys.value : null, registered => {
  if (!registered || !hits.value.length) return;
  const remaining = hits.value.filter(h => !registered.has(projectPathKey(h.path)));
  if (remaining.length === hits.value.length) return;
  hits.value = remaining;
  checkedPaths.value = checkedPaths.value.filter(path => !registered.has(projectPathKey(path)));
}, { flush: "sync" });

function isCurrent(id: number) {
  return show.value && id === session;
}

async function doScan() {
  const path = root.value.trim();
  if (!path || !show.value || scanning.value || submitting.value) return;
  const id = session;
  scanning.value = true;
  hits.value = [];
  checkedPaths.value = [];
  scanned.value = false;
  try {
    const maxScanDepth = scanDepth.value;
    depth.value = maxScanDepth;
    const found = await api.scanRepositories(path, maxScanDepth);
    if (!isCurrent(id)) return;
    const seen = new Set(registeredKeys.value);
    hits.value = found.filter(h => {
      const key = projectPathKey(h.path);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    emptyScanMessage.value = found.length ? "没有发现新仓库，扫描到的项目均已登记" : "未发现 Git 或 SVN 仓库";
    checkedPaths.value = hits.value.map(h => h.path);
    scanned.value = true;
  } catch (e) {
    if (isCurrent(id)) window.$message?.error(String(e));
  } finally {
    if (isCurrent(id)) scanning.value = false;
  }
}

async function addChecked() {
  if (!show.value || submitting.value || scanning.value) return;
  const id = session;
  const checked = new Set(checkedPaths.value);
  const candidates = hits.value.filter(h => checked.has(h.path)).map(h => ({
    name: h.name,
    path: h.path,
    vcs: h.vcs as "git" | "svn",
    group: group.value ?? "",
    alias: "",
    color: "",
    auto_update: false,
  }));
  if (!candidates.length) return;
  saving.value = true;
  try {
    const { added, duplicates } = await projectStore.addProjects(candidates);
    if (!isCurrent(id)) return;
    const summary = `已添加 ${added} 个项目，跳过重复 ${duplicates} 个`;
    if (added) {
      window.$message?.success(summary);
      show.value = false;
    } else {
      window.$message?.info(summary);
      emptyScanMessage.value = "没有发现新仓库，扫描到的项目均已登记";
      hits.value = hits.value.filter(h => !checked.has(h.path));
      checkedPaths.value = [];
    }
  } catch (e) {
    if (isCurrent(id)) window.$message?.error(`批量添加失败，本次未新增项目：${String(e)}`);
  } finally {
    saving.value = false;
  }
}

async function addManual() {
  const p = manualPath.value.trim();
  if (!p || !show.value || submitting.value || scanning.value) return;
  const id = session;
  const selectedGroup = group.value ?? "";
  detecting.value = true;
  try {
    const detected = await api.detectVcs(p);
    if (!isCurrent(id)) return;
    if (!detected) {
      window.$message?.error("该目录不是 git 或 svn 仓库（未找到 .git / .svn）");
      return;
    }
    const name = detected.root.split(/[\\/]/).filter(Boolean).pop() || detected.root;
    saving.value = true;
    let added: boolean;
    try {
      added = await projectStore.addProject({
        name, path: detected.root, vcs: detected.vcs as "git" | "svn",
        group: selectedGroup, alias: "", color: "", auto_update: false,
      });
    } finally {
      saving.value = false;
    }
    if (!isCurrent(id)) return;
    if (added) {
      window.$message?.success(`已添加 ${name}`);
      manualPath.value = "";
      show.value = false;
    } else {
      window.$message?.warning("该项目已在列表中");
    }
  } catch (e) {
    if (isCurrent(id)) window.$message?.error(String(e));
  } finally {
    if (isCurrent(id)) detecting.value = false;
  }
}

const hitColumns = computed(() => [
  { type: "selection" as const },
  {
    title: "名称",
    key: "name",
    width: 180,
    ellipsis: { tooltip: true },
  },
  {
    title: "路径",
    key: "path",
    ellipsis: { tooltip: true },
  },
  {
    title: "类型",
    key: "vcs",
    width: 70,
    render: (row: ScanHit) =>
      row.vcs === "git"
        ? "Git"
        : "SVN",
  },
]);
</script>

<template>
  <n-modal v-model:show="show" @after-leave="!show && emit('close')">
    <n-card
      title="添加项目"
      style="width: min(720px, calc(100% - 24px))"
      :bordered="false"
      closable
      @close="show = false"
    >
      <n-tabs v-model:value="tab" type="segment" size="small">
        <n-tab-pane name="scan" tab="扫描目录">
          <n-space vertical size="large">
            <div class="scan-controls">
              <div class="scan-path-control">
                <input
                  v-model="root"
                  class="workbench-input scan-path"
                  aria-label="扫描根目录"
                  placeholder="选择或输入要扫描的根目录"
                />
                <button type="button" class="workbench-button" @click="choose(false)">浏览…</button>
              </div>
              <div class="scan-actions">
                <WorkbenchNumberField v-model="depth" class="scan-depth" prefix="深度" label="扫描深度"
                  increase-label="增大扫描深度" decrease-label="减小扫描深度"
                  :min="minDepth" :max="maxDepth" clamp-on-blur />
                <button
                  type="button"
                  class="workbench-button primary"
                  :aria-busy="scanning"
                  :disabled="scanning || submitting || !root.trim()"
                  @click="doScan"
                >{{ scanning ? '扫描中…' : '扫描' }}</button>
              </div>
            </div>
            <n-data-table
              v-if="scanned && hits.length"
              :columns="hitColumns"
              :data="hits"
              :row-key="(r: ScanHit) => r.path"
              v-model:checked-row-keys="checkedPaths"
              :max-height="320"
              size="small"
            />
            <n-empty v-else-if="scanned" :description="emptyScanMessage" />
            <n-empty
              v-else-if="!scanning"
              description="输入目录后点击扫描，自动发现其中的 git / svn 仓库"
            />
            <div v-if="scanned && hits.length" class="scan-group-row">
              <WorkbenchGroupField v-model="group" :disabled="!show || tab !== 'scan'" />
              <n-button
                type="primary"
                :disabled="submitting || checkedPaths.length === 0"
                @click="addChecked"
              >
                添加所选（{{ checkedPaths.length }}）
              </n-button>
            </div>
          </n-space>
        </n-tab-pane>

        <n-tab-pane name="manual" tab="手动添加">
          <n-space vertical size="large">
            <div class="scan-path-control">
              <input
                v-model="manualPath"
                class="workbench-input scan-path"
                aria-label="仓库目录"
                placeholder="选择或输入仓库目录的完整路径"
                @keyup.enter="addManual"
              />
              <button type="button" class="workbench-button" @click="choose(true)">浏览…</button>
            </div>
            <WorkbenchGroupField v-model="group" :disabled="!show || tab !== 'manual'" />
            <n-space justify="end">
              <n-button type="primary" :disabled="submitting || scanning || !manualPath.trim()" @click="addManual">
                添加
              </n-button>
            </n-space>
          </n-space>
        </n-tab-pane>
      </n-tabs>
    </n-card>
  </n-modal>
</template>

<style scoped>
.scan-controls,
.scan-path-control,
.scan-actions { display: flex; gap: 8px; }
.scan-controls,
.scan-actions { flex-wrap: wrap; }
.scan-path-control { flex: 1 1 14rem; min-width: 0; }
.scan-path { flex: 1; width: 0; }
.scan-path-control button,
.scan-actions button { white-space: nowrap; }
.scan-depth { --number-value-width: 2em; }
.scan-group-row { display: flex; align-items: center; gap: 8px; }
</style>
