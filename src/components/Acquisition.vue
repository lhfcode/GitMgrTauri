<script setup lang="ts">
import { useUiText } from "../uiText";
const { t } = useUiText();
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useMessage, useDialog } from "naive-ui";
import { DownloadOutline, GitBranchOutline, GitCommitOutline, GitNetworkOutline } from "@vicons/ionicons5";
import WorkbenchDropdown from "./WorkbenchDropdown.vue";
import WorkbenchNumberField from "./WorkbenchNumberField.vue";
import type { Project } from "../api";
import { useProjectStore, projectPathKey } from "../stores/projects";
import {
  cloneCommandPreview,
  updateCommandPreview,
  formatBytes,
  suggestedName,
  type CloneTask,
  type Network,
  type Task,
  type Asset,
  type Entry,
} from "../acquisition";
defineProps<{ active: boolean }>();
const emit = defineEmits<{
  busy: [value: boolean];
  open: [project: Project];
}>();
const msg = useMessage(),
  dialog = useDialog(),
  store = useProjectStore();
const page = ref<"get" | "network" | "history">("get"),
  type = ref<"clone" | "release" | "link" | "deepen" | "update">("clone");
const repo = ref(""),
  dir = ref(""),
  tag = ref("latest"),
  mode = ref<"shallow" | "fullDefault" | "full" | "complete">("shallow"),
  depth = ref<number | string>(1),
  deepenBy = ref<number | string>(0),
  url = ref(""),
  file = ref(""),
  hash = ref(""),
  parallel = ref(true);
const cloneModes = computed(() => [
  { key: "shallow", label: t("浅克隆 · 只取近期提交", "Shallow clone · recent commits"), icon: GitCommitOutline },
  { key: "complete", label: t("先浅克隆，再补全历史", "Shallow clone, then fetch history"), icon: DownloadOutline },
  { key: "fullDefault", label: t("完整克隆 · 仅默认分支", "Full clone · default branch only"), icon: GitBranchOutline },
  { key: "full", label: t("完整克隆 · 所有分支", "Full clone · all branches"), icon: GitNetworkOutline },
] as const);
const selectedCloneMode = computed(() => cloneModes.value.find(option => option.key === mode.value) ?? cloneModes.value[0]);
function changeCloneMode(key: string) {
  const option = cloneModes.value.find(option => option.key === key);
  if (option) mode.value = option.key;
}
const usesDepth = computed(
  () => mode.value === "shallow" || mode.value === "complete",
);
function validDepth(value: number | string, min: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= min;
}
const validCloneDepth = computed(() => !usesDepth.value || validDepth(depth.value, 1));
const cloneTask = computed<CloneTask>(() => ({
  kind: "clone",
  repo: repo.value.trim(),
  depth: usesDepth.value ? (validCloneDepth.value ? Number(depth.value) : NaN) : 0,
  complete: mode.value === "complete",
  singleBranch: mode.value === "fullDefault",
}));
const cloneCommands = computed(() => cloneCommandPreview(cloneTask.value));
const updateCommands = computed(() => updateCommandPreview());
const ssh = ref(false), compat = ref(false),
  proxy = ref(""),
  mirrors = ref(""),
  mirrorFirst = ref(false),
  probe = ref<string[]>([]),
  listed = ref(false),
  assets = ref<Asset[]>([]),
  selected = ref<string[]>([]);
const network = computed<Network>(() => ({
  gitSsh: ssh.value,
  revokeBestEffort: compat.value,
  proxy: proxy.value.trim(),
  mirrors: [
    ...new Set(
      mirrors.value
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ],
  mirrorFirst: mirrorFirst.value,
}));
const entries = ref<Entry[]>([]),
  filter = ref(""),
  limit = ref(40),
  logs = ref<string[]>([]),
  status = ref(""),
  bytes = ref(0),
  total = ref<number | null>(null),
  current = ref(""),
  busy = ref(false),
  cancelled = ref(false),
  ready = ref(false),
  initError = ref(""),
  opened = ref<Project | null>(null);
const visible = computed(() =>
  entries.value
    .filter((x) =>
      [x.title, x.status, x.path, x.detail]
        .join(" ")
        .toLowerCase()
        .includes(filter.value.toLowerCase()),
    )
    .slice(0, limit.value),
);
const fromList = computed<Task[]>(() =>
  assets.value
    .filter((x) => selected.value.includes(x.browser_download_url))
    .map((x) => ({
      kind: "file",
      name: x.name,
      url: x.browser_download_url,
      digest: x.digest,
      size: x.size,
      parallel: parallel.value,
      sidecar:
        !x.digest &&
        assets.value.some(
          (a) => a.browser_download_url === x.browser_download_url + ".sha256",
        ),
    })),
);
watch([repo, tag], () => {
  listed.value = false;
  assets.value = [];
  selected.value = [];
});
watch(url, (v) => (file.value = suggestedName(v)));
watch(busy, (v) => emit("busy", v));
let off: UnlistenFn | undefined,
  disposed = false;
function log(s: string) {
  if (logs.value[0] !== s) logs.value = [s, ...logs.value].slice(0, 70);
  status.value = s;
}
async function load() {
  try {
    const [prefs, history] = await Promise.all([
      invoke<{ directory: string; network: Network }>(
        "acquisition_preferences",
      ),
      invoke<Entry[]>("transfer_history"),
    ]);
    dir.value = prefs.directory;
    ssh.value = prefs.network.gitSsh;
    compat.value = prefs.network.revokeBestEffort;
    proxy.value = prefs.network.proxy;
    mirrors.value = prefs.network.mirrors.join("\n");
    mirrorFirst.value = prefs.network.mirrorFirst;
    entries.value = history;
    ready.value = true;
    initError.value = "";
  } catch (e) {
    initError.value = String(e);
  }
}
onMounted(async () => {
  try {
    off = await listen<{ id: string; message: string; bytes: number }>(
      "acquire-progress",
      ({ payload: p }) => {
        if (p.id === current.value) {
          log(p.message);
          bytes.value = p.bytes;
        }
      },
    );
    if (disposed) {
      off();
      return;
    }
    await load();
  } catch (e) {
    initError.value = String(e);
  }
});
onUnmounted(() => {
  disposed = true;
  off?.();
});
async function savePrefs() {
  await invoke("save_acquisition_preferences", {
    prefs: { directory: dir.value.trim(), network: network.value },
  });
}
async function save() {
  try {
    await savePrefs();
    msg.success("网络与目录偏好已保存");
  } catch (e) {
    msg.error(String(e));
  }
}
async function choose() {
  try {
    const p = await invoke<string | null>("choose_directory");
    if (p) dir.value = p;
  } catch (e) {
    msg.error(String(e));
  }
}
async function operation(fn: () => Promise<void>) {
  if (busy.value || !ready.value) return;
  busy.value = true;
  cancelled.value = false;
  current.value = crypto.randomUUID();
  bytes.value = 0;
  total.value = null;
  try {
    await fn();
  } catch (e) {
    log(String(e));
    msg.error(String(e));
  } finally {
    busy.value = false;
    current.value = "";
  }
}
async function cancel() {
  cancelled.value = true;
  try {
    await invoke("cancel_acquire", { id: current.value });
  } catch (e) {
    msg.error(String(e));
  }
}
function list() {
  void operation(async () => {
    listed.value = false;
    assets.value = [];
    selected.value = [];
    assets.value = await invoke<Asset[]>("release_assets", {
      id: current.value,
      network: network.value,
      repo: repo.value,
      tag: tag.value.trim(),
    });
    listed.value = true;
    log(`已读取 ${assets.value.length} 个附件`);
  });
}
function test() {
  void operation(async () => {
    probe.value = [];
    probe.value = await invoke<string[]>("probe_routes", {
      id: current.value,
      network: network.value,
      repo: repo.value.trim() || "octocat/Hello-World",
    });
    log("线路检测完成");
  });
}
async function record(entry: Entry) {
  await invoke("save_transfer", { entry });
  entries.value = [entry, ...entries.value.filter((x) => x.id !== entry.id)];
}
async function run(tasks: Task[], directory = dir.value) {
  if (!tasks.length) return;
  await operation(async () => {
    opened.value = null;
    const net = network.value;
    let ok = 0,
      fail = 0;
    for (const [i, request] of tasks.entries()) {
      if (cancelled.value) break;
      const title =
        request.kind === "file"
          ? request.name
          : request.kind === "clone"
            ? "克隆 " + request.repo
            : request.kind === "update"
              ? "更新 " + request.repo
              : "补历史 " + request.repo;
      current.value = crypto.randomUUID();
      bytes.value = 0;
      total.value = request.kind === "file" ? request.size : null;
      log(`[${i + 1}/${tasks.length}] ${title}`);
      const row: Entry = {
        id: current.value,
        time: new Date().toISOString(),
        title,
        path: "",
        directory,
        detail: "",
        status: "进行中",
        request:
          request.kind === "file" && request.url.includes("?") ? null : request,
      };
      await record(row);
      try {
        if (cancelled.value) throw Error("已取消");
        const r = await invoke<{
          path: string;
          detail: string;
          partial: boolean;
        }>("acquire", { id: current.value, network: net, directory, request });
        row.status = r.partial ? "部分完成" : "成功";
        row.path = r.path;
        row.detail = r.detail;
        if (r.partial) fail++;
        else ok++;
        if (request.kind === "clone") {
          const project: Project = {
            path: r.path,
            name: r.path.split(/[\\/]/).pop()!,
            vcs: "git",
            alias: "",
            color: "",
            group: "GitHub",
            auto_update: false,
          };
          try {
            await store.addProjects([project]);
            opened.value =
              store.projects.find(
                (p) => projectPathKey(p.path) === projectPathKey(r.path),
              ) || project;
          } catch (e) {
            row.detail += `；未能登记仓库：${e}`;
            msg.warning(row.detail);
          }
        }
      } catch (e) {
        row.status = cancelled.value ? "取消" : "失败";
        row.detail = String(e);
        fail++;
      }
      await record({ ...row });
      log(`${title} · ${row.status} · ${row.detail}`);
    }
    status.value = cancelled.value
      ? "队列已取消"
      : `队列结束：成功 ${ok}，失败 ${fail}`;
    if (fail) msg.warning(status.value);
    else msg.info(status.value);
  });
}
async function copyCloneCommands() {
  try {
    await navigator.clipboard.writeText(cloneCommands.value.join("\n"));
    msg.success(t("已复制命令预览。", "Command preview copied."));
  } catch {
    msg.error(t("无法访问剪贴板，请手动选中命令复制。", "Cannot access the clipboard. Select the command text and copy it manually."));
  }
}
function start() {
  if (!canStart.value) return;
  let items: Task[];
  if (type.value === "clone") items = [cloneTask.value];
  else if (type.value === "update") items = [{ kind: "update", repo: repo.value.trim() }];
  else if (type.value === "deepen")
    items = [
      { kind: "deepen", repo: repo.value.trim(), depth: Number(deepenBy.value) },
    ];
  else if (type.value === "link")
    items = [
      {
        kind: "file",
        name: file.value.trim(),
        url: url.value.trim(),
        digest: hash.value.trim() || null,
        size: null,
        parallel: parallel.value,
      },
    ];
  else items = fromList.value;
  void run(items);
}
const canStart = computed(
  () =>
    ready.value &&
    !busy.value &&
    dir.value.trim() &&
    (type.value === "link"
      ? url.value.trim() && file.value.trim()
      : type.value === "release"
        ? fromList.value.length
        : repo.value.trim() &&
          (type.value === "clone"
            ? validCloneDepth.value
            : type.value === "update"
              ? true
              : validDepth(deepenBy.value, 0))),
);
function remove(row: Entry) {
  dialog.warning({
    title: "删除任务记录？",
    content: "不会删除仓库、附件或续传数据。",
    positiveText: "删除记录",
    negativeText: "保留",
    onPositiveClick: async () => {
      try {
        await invoke("delete_transfer", { id: row.id });
        entries.value = entries.value.filter((x) => x.id !== row.id);
      } catch (e) {
        msg.error(String(e));
      }
    },
  });
}
async function folder(id: string) {
  try {
    await invoke("open_transfer_folder", { id });
  } catch (e) {
    msg.error(String(e));
  }
}
async function exportRows(csv: boolean) {
  try {
    if (await invoke("export_transfers", { csv })) msg.success("记录已导出");
  } catch (e) {
    msg.error(String(e));
  }
}
const modes = [
  ["clone", "克隆仓库", "Clone"],
  ["update", "更新仓库", "Update"],
  ["release", "Release 附件", "Release assets"],
  ["link", "附件直链", "Direct link"],
  ["deepen", "补历史", "Fetch history"],
] as const;
</script>
<template>
  <main class="surface fetch" aria-labelledby="downloads-heading">
    <div class="page-inner">
      <header class="page-title">
        <h1 id="downloads-heading">{{ t('获取中心','Downloads') }}</h1>
      </header>
      <div class="workbench-tabs fetch-tabs" role="group" :aria-label="t('获取中心视图','Download views')">
        <button
          v-for="(label, key) in {
            get: t('新建任务','New task'),
            network: t('网络线路','Network routes'),
            history: t('任务记录','History'),
          }"
          :key="key"
          type="button"
          :aria-pressed="page === key"
          @click="page = key"
        >
          {{ label }}
        </button>
      </div>
      <p v-if="initError" role="alert">
        {{ t('加载失败：','Could not load: ') }}{{ initError }} <button @click="load">{{ t('重试','Retry') }}</button>
      </p>
      <div v-if="page === 'get'" class="get-columns">
        <section class="panel">
          <h2>{{ t('资源类型','Resource type') }}</h2>
          <fieldset :disabled="busy || !ready">
            <div class="pills" role="group" :aria-label="t('资源类型','Resource type')">
              <button
                v-for="[key, text, english] in modes"
                :key="key"
                type="button"
                :aria-pressed="type === key"
                @click="type = key"
              >
                {{ t(text, english) }}
              </button>
            </div>
            <label v-if="type !== 'link'"
              >{{ t('GitHub 仓库','GitHub repository') }}<input
                v-model="repo"
                :placeholder="t('owner/repo 或 https://github.com/owner/repo','owner/repo or https://github.com/owner/repo')"
                spellcheck="false"
            /></label>
            <template v-if="type === 'clone'">
              <div class="clone-mode-row">
                <div class="clone-mode-field">
                  <span>{{ t('克隆方式', 'Clone mode') }}</span>
                  <WorkbenchDropdown
                    menu-id="clone-mode-menu"
                    :value="mode"
                    :label="selectedCloneMode.label"
                    :accessible-label="`${t('克隆方式', 'Clone mode')}: ${selectedCloneMode.label}`"
                    :icon="selectedCloneMode.icon"
                    :options="cloneModes"
                    :disabled="!active || busy || !ready"
                    stretch
                    @select="changeCloneMode"
                  />
                </div>
                <div v-if="usesDepth" class="fetch-number clone-depth-field">
                  <span>{{ t('提交深度','Commit depth') }}</span>
                  <WorkbenchNumberField v-model="depth" :min="1" :label="t('提交深度','Commit depth')"
                    :increase-label="t('增大提交深度','Increase commit depth')" :decrease-label="t('减小提交深度','Decrease commit depth')" />
                </div>
              </div>
              <div class="clone-command-preview">
                <div class="clone-command-heading">
                  <span id="clone-command-label">{{ t('Git 命令预览','Git command preview') }}</span>
                  <button type="button" :aria-label="t('复制命令预览','Copy command preview')" @click="copyCloneCommands">
                    {{ t('复制','Copy') }}
                  </button>
                </div>
                <output
                  aria-labelledby="clone-command-label"
                  :title="t('仅显示主要命令。实际仓库地址按网络线路选择；补历史命令在克隆后的目录中执行。','Shows the main commands. The repository URL depends on the route; fetch runs in the cloned repository.')"
                >
                  <code v-for="command in cloneCommands" :key="command">{{ command }}</code>
                </output>
              </div>
            </template>
            <template v-if="type === 'update'">
              <div class="clone-command-preview">
                <div class="clone-command-heading">
                  <span id="update-command-label">{{ t('Git 命令预览','Git command preview') }}</span>
                </div>
                <output
                  aria-labelledby="update-command-label"
                  :title="t('普通拉取失败时自动改用分段拉取；仅在仓库干净且本地无领先提交时快进。','Segmented fetch is used automatically if a plain fetch fails. Fast-forward only runs when the checkout is clean with no local commits ahead.')"
                >
                  <code v-for="command in updateCommands" :key="command">{{ command }}</code>
                </output>
              </div>
            </template>
            <div v-if="type === 'deepen'" class="fetch-number">
              <span>{{ t('追加提交数（0 表示补全）','Additional commits (0 for all)') }}</span>
              <WorkbenchNumberField v-model="deepenBy" :min="0" :label="t('追加提交数（0 表示补全）','Additional commits (0 for all)')"
                :increase-label="t('增加追加提交数','Increase additional commits')" :decrease-label="t('减少追加提交数','Decrease additional commits')" />
            </div>
            <template v-if="type === 'release'"
              ><label
                >Release Tag
                <span class="inline"
                  ><input v-model="tag" :placeholder="t('latest 或 v1.0','latest or v1.0')" /><button
                    :disabled="!repo.trim()"
                    @click="list"
                  >
                    {{ t('读取附件','List assets') }}
                  </button></span
                ></label
              >
              <div v-if="assets.length" class="asset-list">
                <button
                  @click="
                    selected =
                      selected.length === assets.length
                        ? []
                        : assets.map((a) => a.browser_download_url)
                  "
                >
                  {{
                    selected.length === assets.length ? t("取消全选","Deselect all") : t("全选附件","Select all assets")
                  }}</button
                ><label v-for="a in assets" :key="a.browser_download_url"
                  ><input
                    v-model="selected"
                    type="checkbox"
                    :value="a.browser_download_url"
                  /><span>{{ a.name }}</span
                  ><small>{{
                    a.size === null ? t("大小未知","Unknown size") : formatBytes(a.size)
                  }}</small></label
                >
              </div>
              <p v-else-if="listed">{{ t('这个 Release 没有发布附件。','This release has no assets.') }}</p></template
            >
            <template v-if="type === 'link'"
              ><label
                >{{ t('附件 HTTPS 链接','Asset HTTPS link') }}<input
                  v-model="url"
                  :placeholder="t('GitHub Release URL 或官方 CDN 签名链接','GitHub Release URL or signed official CDN link')" /></label
              ><label>{{ t('保存文件名','File name') }}<input v-model="file" /></label
              ><label
                >{{ t('预期 SHA256（可选）','Expected SHA-256 (optional)') }}<input
                  v-model="hash"
                  :placeholder="t('从可信来源取得的 64 位摘要','64-character digest from a trusted source')" /></label
            ></template>
            <label v-if="type === 'release' || type === 'link'" class="check"
              ><input type="checkbox" v-model="parallel" />{{ t('大附件自动分段（≥ 8 MiB 且有长度、摘要时启用）','Segment large assets (≥ 8 MiB with known size and digest)') }}</label
            >
            <label
              >{{ type === "deepen" ? t("现有浅仓库目录","Existing shallow checkout") : type === "update" ? t("现有仓库目录","Existing checkout") : t("保存到目录","Destination folder")
              }}<span class="inline"
                ><input v-model="dir" placeholder="选择本机已有目录" /><button
                  @click="choose"
                >
                  {{ t('浏览…','Browse…') }}
                </button></span
              ></label
            >
            <p class="hint">
              {{
                type === "clone"
                  ? t("克隆成功后自动登记到仓库总览；不会覆盖同名目录。","Cloned repositories are registered automatically. Existing folders are not overwritten.")
                  : type === "update"
                    ? t("先尝试普通拉取，失败时自动分段获取并保留已完成部分；仅在仓库干净且本地无领先提交时快进，否则只拉取对象。将核对所选目录的 origin 与远程分支。","Tries a plain fetch first, then falls back to segmented fetch that keeps completed work. Fast-forward only when clean with no local commits ahead; otherwise only objects are fetched. The checkout origin and remote branch are checked.")
                    : type === "deepen"
                      ? t("仅获取历史，不切换分支；大仓库分小步补全，中断后重跑可继续。将核对所选目录的 origin。","Fetch history without switching branches; large repositories are deepened in bounded steps and resume on retry. The selected folder origin is checked.")
                      : t("有 SHA256 的附件可安全续传；没有摘要时仅计算哈希，不视为校验通过。","SHA-256 enables safe resume. Without an expected digest, the hash is computed but not verified.")
              }}
            </p>
          </fieldset>
          <button class="primary" :disabled="!canStart" @click="start">
            {{
              type === "release"
                ? t(`下载所选 (${selected.length})`, `Download selected (${selected.length})`)
                : type === "link"
                  ? t("下载附件","Download asset")
                  : type === "clone"
                    ? t("开始克隆","Clone")
                    : type === "update"
                      ? t("更新仓库","Update")
                      : t("获取历史","Fetch history")
            }}
          </button>
        </section>
        <aside class="panel transfer-sidebar">
          <section class="monitor">
            <h2 class="monitor-heading"><span class="transfer-indicator" :class="{ 'is-active': busy }" aria-hidden="true"></span>{{ t('传输状态','Transfer status') }}</h2>
            <p aria-live="polite">{{ status || t("等待任务", "Waiting for a task") }}</p>
            <progress
              v-if="busy"
              class="workbench-progress"
              :aria-label="t('传输进度','Transfer progress')"
              :value="total ? bytes : undefined"
              :max="total || 1"
            />
            <small v-if="bytes" class="transfer-size">{{ t('已处理','Transferred') }} {{ formatBytes(bytes) }}{{ total ? " / " + formatBytes(total) : "" }}</small>
            <button v-if="busy" :disabled="cancelled" @click="cancel">
              {{ t('取消当前任务及队列','Cancel current task and queue') }}</button
            ><button v-if="opened" @click="emit('open', opened)">
              {{ t('进入工作副本 →','Open working copy →') }}
            </button>
            <details v-if="logs.length">
              <summary class="workbench-disclosure">{{ t('查看本次日志','Show transfer log') }}</summary>
              <div v-for="(line, i) in logs" :key="i">{{ line }}</div>
            </details>
          </section>
          <section class="route-summary">
            <h2>
              {{
                network.mirrors.length
                  ? mirrorFirst
                    ? t("可信镜像优先","Trusted mirrors first")
                    : t("官方优先，失败换线","Official first with fallback")
                  : t("官方线路","Official route")
              }}
            </h2>
            <p>
              {{ proxy ? t("使用显式代理","Explicit proxy") : t("沿用命令行代理环境","Inherit proxy environment") }} ·
              <span class="route-mirror-count">{{ t(network.mirrors.length + ' 个镜像', 'Mirrors: ' + network.mirrors.length) }}</span>
            </p>
            <button @click="page = 'network'">{{ t('配置与检测 →','Configure and test →') }}</button>
          </section>
        </aside>
      </div>
      <section v-else-if="page === 'network'" class="panel network">
        <h2>{{ t('下载线路','Download routes') }}</h2>
        <fieldset :disabled="busy || !ready">
          <label
            >{{ t('本机代理','Local proxy') }}<input
              v-model="proxy"
              :placeholder="t('例如 http://127.0.0.1:7890；留空沿用环境','e.g. http://127.0.0.1:7890; leave empty to inherit')" /></label
          ><label
            >{{ t('可信 HTTPS 镜像前缀，每行一个','Trusted HTTPS mirror prefixes (one per line)') }}<textarea
              v-model="mirrors"
              rows="3"
              :placeholder="t('https://你的镜像域名/','https://your-mirror/')"
            />
          </label>
          <p>
            {{ t('镜像需支持「前缀/https://github.com/…」格式。仅添加你信任的服务；带签名的链接始终只走官方。Git 与 Release API 的可用性分别判断。','Mirrors must support prefix/https://github.com/…. Add only services you trust. Signed links always use the official route. Git and the Release API are tested separately.') }}
          </p>
          <button
            @click="
              mirrors = [
                ...new Set([
                  ...network.mirrors,
                  'https://gh-proxy.com/',
                  'https://ghproxy.net/',
                ]),
              ].join('\n')
            "
          >
            {{ t('填入旧工具的候选镜像','Insert legacy mirror examples') }}</button
          ><label class="check"
            ><input
              v-model="mirrorFirst"
              type="checkbox"
            />{{ t('优先尝试以上镜像，失败后回到官方','Try mirrors first and use the official route on failure') }}</label
          ><label class="check"
            ><input v-model="ssh" type="checkbox" />{{ t('Git 专用：仅用官方 SSH 443（需已配置密钥和主机指纹，不经过镜像）','Git only: official SSH on port 443 (configured key and trusted host required; no mirrors)') }}</label><label class="check"><input v-model="compat" type="checkbox" />{{ t('Windows curl：吊销服务不可达时继续（仍验证证书）','Windows curl: continue if the revocation service is unreachable (still validates certificates)') }}</label
          >
          <div class="pills">
            <button class="primary" @click="save">{{ t('保存线路与当前目录','Save routes and current folder') }}</button
            ><button @click="test">{{ t('检测 Git 线路','Test Git routes') }}</button>
          </div>
        </fieldset>
        <p v-if="busy">{{ status }} <button @click="cancel">{{ t('取消','Cancel') }}</button></p>
        <p v-for="line in probe" :key="line">{{ line }}</p>
      </section>
      <section v-else class="panel">
        <div class="section-head">
          <h2>{{ t('任务记录 ·','History ·') }} {{ entries.length }}</h2>
          <div>
            <button @click="exportRows(false)">{{ t('导出 JSON','Export JSON') }}</button>
            <button @click="exportRows(true)">CSV</button>
          </div>
        </div>
        <div class="catalog-tools">
          <input v-model="filter" :placeholder="t('搜索任务、路径、校验结果','Search tasks, paths, or verification results')" />
        </div>
        <p v-if="!visible.length">{{ t('没有匹配记录。','No matching transfers.') }}</p>
        <article v-for="r in visible" :key="r.id" class="record">
          <div>
            <b>{{ r.title }}</b> ·
            {{
              r.status === "进行中" && r.id !== current
                ? t("上次未完成","Interrupted")
                : r.status
            }}
            <small>{{ new Date(r.time).toLocaleString() }}</small>
          </div>
          <p>{{ r.path || r.directory }}</p>
          <p>{{ r.detail }}</p>
          <button
            :disabled="busy || !r.request"
            @click="r.request && run([r.request], r.directory)"
          >
            {{ t('重新执行','Run again') }}
          </button>
          <button @click="folder(r.id)">{{ t('打开位置','Open folder') }}</button>
          <button :disabled="busy" @click="remove(r)">{{ t('删除记录','Delete record') }}</button>
        </article>
        <button v-if="visible.length >= limit" @click="limit += 40">
          {{ t('显示更多','Show more') }}
        </button>
      </section>
    </div>
  </main>
</template>
<style scoped>
.fetch { container-type: inline-size; }
.fetch-tabs { margin-bottom: 14px; }
.pills,
.inline { display: flex; gap: 6px; flex-wrap: wrap; }
.pills button { padding: 6px 10px; }
.pills button[aria-pressed="true"] {
  background: var(--ui-accent-soft);
  color: var(--sea);
  border-color: var(--sea);
  font-weight: 600;
}
.get-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(218px, 29%);
  gap: 14px;
  align-items: start;
}
.transfer-sidebar { min-width: 0; }
.route-summary { border-top: 1px solid var(--edge); margin-top: 14px; padding-top: 14px; }
.route-mirror-count { white-space: nowrap; }
.fetch h2 { margin: 0 0 10px; }
.monitor-heading { display: flex; align-items: baseline; gap: 8px; }
.transfer-indicator { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); flex: none; }
.transfer-indicator.is-active { background: var(--sea); }
.transfer-size { display: block; color: var(--muted); font-variant-numeric: tabular-nums; }
@container (max-width: 665px) {
  .get-columns { grid-template-columns: minmax(0, 1fr); }
}
.fetch fieldset {
  border: none;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.fetch label,
.fetch-number {
  display: grid;
  gap: 5px;
  margin: 10px 0;
  font-size: calc(13px * var(--ui-font-scale));
  font-weight: 600;
}
.fetch-number .workbench-number { width: min(100%, 15rem); }
.fetch-number :deep(.workbench-number-value) { flex: 1; }
.clone-mode-row {
  display: flex;
  flex-wrap: wrap;
  align-items: start;
  gap: 9px 12px;
  margin: 10px 0;
}
.clone-mode-field { flex: 1 1 235px; max-width: 30rem; }
.fetch .clone-depth-field { flex: 0 1 125px; min-width: 0; margin: 0; }
.clone-depth-field :deep(.workbench-number) { min-height: 36px; }
.clone-mode-field,
.clone-command-preview {
  min-width: 0;
  margin: 0;
  display: grid;
  gap: 6px;
  font-size: calc(13px * var(--ui-font-scale));
  font-weight: 600;
}
.clone-command-heading {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 4px 8px;
}
.clone-command-heading button {
  padding: 2px 8px;
  font-size: calc(12px * var(--ui-font-scale));
}
.clone-command-preview output {
  display: grid;
  gap: 4px;
  padding: 7px 9px;
  border: 1px solid var(--edge);
  border-radius: 6px;
  background: var(--ui-panel-muted);
  font-size: calc(12px * var(--ui-font-scale));
  font-weight: 400;
  overflow-wrap: anywhere;
  user-select: text;
}
.inline {
  flex-wrap: nowrap;
}
.inline input {
  flex: 1;
}
.fetch .hint {
  font-size: calc(12px * var(--ui-font-scale));
  margin: 10px 0;
}
.fetch .check,
.asset-list label {
  display: flex;
  align-items: center;
}
.network {
  max-width: 700px;
}
.network > p,
.network fieldset > p {
  margin-bottom: 14px;
}
.monitor p,
.record,
.monitor details,
.asset-list {
  overflow-wrap: anywhere;
}
.monitor details,
.monitor button,
.route-summary button {
  margin-top: 12px;
}
.monitor details > div {
  font:
    calc(12px * var(--ui-font-scale))/1.6 Consolas,
    monospace;
  border-top: 1px solid var(--edge);
  padding: 5px 0;
}
.asset-list {
  max-height: 225px;
  overflow: auto;
  border: 1px solid var(--edge);
  padding: 8px;
}
.asset-list span {
  flex: 1;
}
.record {
  padding: 13px 0;
  border-top: 1px solid var(--edge);
}
.record small {
  color: var(--muted);
}
.record button {
  padding: 4px 8px;
  font-size: calc(12px * var(--ui-font-scale));
}
.record p {
  font-size: calc(12px * var(--ui-font-scale));
}
.monitor details {
  max-height: 280px;
  overflow: auto;
}
</style>
