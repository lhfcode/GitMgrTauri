<script setup lang="ts">
import { computed, h, ref, type Component } from "vue";
import {
  CloudDownloadOutline,
  CodeSlashOutline,
  ColorPaletteOutline,
  CopyOutline,
  FolderOpenOutline,
  GitNetworkOutline,
  OptionsOutline,
  TerminalOutline,
  TrashOutline,
} from "@vicons/ionicons5";
import { NIcon, useMessage } from "naive-ui";
import { api, type Project } from "../api";
import { useProjectStore } from "../stores/projects";
import { useUiText } from "../uiText";

const emit = defineEmits<{ pullProject: [project: Project] }>();

const projectStore = useProjectStore();
const message = useMessage();
const { t } = useUiText();
const isWindows = /Windows/i.test(navigator.userAgent);

const renderIcon = (icon: Component) => () =>
  h(NIcon, null, { default: () => h(icon) });

const COLOR_CHOICES = ["", "#e8622d", "#d03050", "#f0a020", "#18a058", "#2080f0", "#8a2be2"];

const menuOptions = computed(() => {
  const p = menuTarget.value;
  return [
    { label: "立即更新 (pull)", key: "pull", icon: renderIcon(CloudDownloadOutline) },
    { label: "打开目录", key: "explorer", icon: renderIcon(FolderOpenOutline) },
    { label: "VS Code 打开", key: "vscode", icon: renderIcon(CodeSlashOutline) },
    { label: "终端打开", key: "terminal", icon: renderIcon(TerminalOutline) },
    ...(isWindows && p?.vcs === "git"
      ? [{ label: t("在此打开 Git GUI", "Open Git GUI here"), key: "gitGui", icon: renderIcon(GitNetworkOutline) }]
      : []),
    ...(isWindows && p
      ? [{ label: t("在此打开 Git Bash", "Open Git Bash here"), key: "gitBash", icon: renderIcon(TerminalOutline) }]
      : []),
    { type: "divider", key: "d1" },
    { label: "复制路径", key: "copyPath", icon: renderIcon(CopyOutline) },
    { label: "复制名称", key: "copyName", icon: renderIcon(CopyOutline) },
    { type: "divider", key: "d2" },
    { label: "设置别名…", key: "alias", icon: renderIcon(OptionsOutline) },
    { label: "设置颜色…", key: "color", icon: renderIcon(ColorPaletteOutline) },
    {
      label: p?.auto_update ? "✓ 自动更新（定时拉取）" : "自动更新（定时拉取）",
      key: "autoUpdate",
    },
    { type: "divider", key: "d3" },
    { label: "设置分组…", key: "group", icon: renderIcon(OptionsOutline) },
    { label: "移除项目", key: "remove", icon: renderIcon(TrashOutline) },
  ];
});

const menuX = ref(0);
const menuY = ref(0);
const menuShow = ref(false);
const menuTarget = ref<Project | null>(null);

const aliasEditShow = ref(false);
const aliasEditValue = ref("");
const aliasEditPath = ref("");
const colorPickShow = ref(false);
const colorPickPath = ref("");

const groupEditShow = ref(false);
const groupEditValue = ref<string | null>(null);
const groupEditPath = ref("");

/** 已有分组选项：供分组下拉选择（可输入新建） */
const groupOptions = computed(() => {
  const set = new Set<string>();
  for (const p of projectStore.projects) {
    if (p.group) set.add(p.group);
  }
  return Array.from(set)
    .sort((a, b) => a.localeCompare(b))
    .map((g) => ({ label: g, value: g }));
});

const removeConfirmShow = ref(false);
const removeTarget = ref<Project | null>(null);

function open(e: MouseEvent, p: Project) {
  menuTarget.value = p;
  menuX.value = e.clientX;
  menuY.value = e.clientY;
  menuShow.value = true;
}

function close() {
  menuShow.value = false;
}

defineExpose({ open, close });

function onMenuSelect(key: string) {
  close();
  const p = menuTarget.value;
  if (!p) return;
  switch (key) {
    case "pull":
      emit("pullProject", p);
      break;
    case "explorer":
    case "vscode":
    case "terminal":
    case "gitGui":
    case "gitBash":
      api.openIn(p.path, key).catch((e) => message.error(String(e)));
      break;
    case "copyPath":
      navigator.clipboard
        .writeText(p.path)
        .then(() => message.success("路径已复制"))
        .catch((e) => message.error(String(e)));
      break;
    case "copyName":
      navigator.clipboard
        .writeText(p.alias || p.name)
        .then(() => message.success("名称已复制"))
        .catch((e) => message.error(String(e)));
      break;
    case "alias":
      aliasEditPath.value = p.path;
      aliasEditValue.value = p.alias;
      aliasEditShow.value = true;
      break;
    case "color":
      colorPickPath.value = p.path;
      colorPickShow.value = true;
      break;
    case "autoUpdate": {
      const enabled = !p.auto_update;
      projectStore.setMeta(p.path, { auto_update: enabled })
        .then(saved => { if (saved) message.success(enabled ? "已开启自动更新（按设置页的间隔定时拉取）" : "已关闭自动更新"); })
        .catch(e => message.error(String(e)));
      break;
    }
    case "group":
      groupEditPath.value = p.path;
      groupEditValue.value = p.group || null;
      groupEditShow.value = true;
      break;
    case "remove":
      removeTarget.value = p;
      removeConfirmShow.value = true;
      break;
  }
}

async function saveAlias() {
  try {
    await projectStore.setMeta(aliasEditPath.value, {
      alias: aliasEditValue.value.trim(),
    });
    aliasEditShow.value = false;
    message.success("别名已更新");
  } catch (e) { message.error(String(e)); }
}

async function pickColor(color: string) {
  try {
    await projectStore.setMeta(colorPickPath.value, { color });
    colorPickShow.value = false;
  } catch (e) { message.error(String(e)); }
}

async function saveGroup() {
  try {
    await projectStore.setGroup(
      groupEditPath.value,
      (groupEditValue.value ?? "").trim(),
    );
    groupEditShow.value = false;
    message.success("分组已更新");
  } catch (e) { message.error(String(e)); }
}

async function doRemove() {
  try {
    if (removeTarget.value) {
      await projectStore.removeProject(removeTarget.value.path);
      removeTarget.value = null;
    }
    removeConfirmShow.value = false;
  } catch (e) { message.error(String(e)); }
}
</script>

<template>
  <!-- 右键菜单 -->
  <n-dropdown
    trigger="manual"
    :show="menuShow"
    :options="menuOptions"
    :x="menuX"
    :y="menuY"
    placement="bottom-start"
    @select="onMenuSelect"
    @clickoutside="close"
  />

  <!-- 分组编辑 -->
  <n-modal v-model:show="groupEditShow">
    <n-card title="设置分组" style="width: 420px" :bordered="false">
      <n-select
        v-model:value="groupEditValue"
        filterable
        tag
        clearable
        :options="groupOptions"
        placeholder="选择已有分组，或输入名称新建（留空为默认分组）"
      />
      <template #footer>
        <n-space justify="end">
          <n-button @click="groupEditShow = false">取消</n-button>
          <n-button type="primary" @click="saveGroup">保存</n-button>
        </n-space>
      </template>
    </n-card>
  </n-modal>

  <!-- 移除确认 -->
  <n-modal v-model:show="removeConfirmShow">
    <n-card
      title="移除项目"
      style="width: 440px"
      :bordered="false"
    >
      <span>
        确定从列表中移除「{{ removeTarget?.name }}」吗？（不会删除磁盘上的文件）
      </span>
      <template #footer>
        <n-space justify="end">
          <n-button @click="removeConfirmShow = false">取消</n-button>
          <n-button type="error" @click="doRemove">移除</n-button>
        </n-space>
      </template>
    </n-card>
  </n-modal>

  <!-- 别名 / 颜色弹窗 -->
  <n-modal v-model:show="aliasEditShow">
    <n-card title="设置别名" style="width: 420px" :bordered="false">
      <n-input
        v-model:value="aliasEditValue"
        placeholder="输入显示别名，留空为原名"
        @keyup.enter="saveAlias"
      />
      <template #footer>
        <n-space justify="end">
          <n-button @click="aliasEditShow = false">取消</n-button>
          <n-button type="primary" @click="saveAlias">保存</n-button>
        </n-space>
      </template>
    </n-card>
  </n-modal>
  <n-modal v-model:show="colorPickShow">
    <n-card title="设置颜色标记" style="width: 360px" :bordered="false">
      <div class="color-grid">
        <button
          v-for="c in COLOR_CHOICES"
          :key="c"
          class="color-cell"
          :style="c ? { background: c } : { border: '1px dashed #ccc' }"
          :title="c ? '设为该色' : '清除标记'"
          @click="pickColor(c)"
        >
          {{ c ? "" : "无" }}
        </button>
      </div>
    </n-card>
  </n-modal>
</template>

<style scoped>
.color-grid {
  display: grid;
  grid-template-columns: repeat(7, 40px);
  gap: 8px;
  justify-content: center;
  padding: 8px 0;
}
.color-cell {
  width: 40px;
  height: 32px;
  border-radius: 6px;
  cursor: pointer;
  border: none;
  color: var(--muted);
  font-size: calc(12px * var(--ui-font-scale));
}
.color-cell:hover {
  transform: scale(1.08);
}
</style>
