<script setup lang="ts">
/**
 * 工作副本列表：搜索、分组、批量选择和项目操作菜单
 */
import { ref } from "vue";
import {
  FolderOpenOutline,
  GitNetworkOutline,
  RefreshOutline,
  SearchOutline,
  CloudDownloadOutline,
  ChevronDownOutline,
  ChevronForwardOutline,
} from "@vicons/ionicons5";
import type { Project } from "../api";
import { useProjectStore } from "../stores/projects";
import StatusBadge from "./StatusBadge.vue";

const emit = defineEmits<{
  openAdd: [];
  openPalette: [];
  refreshAll: [];
  batchUpdate: [];
  projectContextMenu: [event: MouseEvent, project: Project];
}>();

const projectStore = useProjectStore();

function onProjectClick(p: Project) {
  if (projectStore.batchMode) {
    projectStore.checkedPaths = projectStore.checkedPaths.includes(p.path)
      ? projectStore.checkedPaths.filter((c) => c !== p.path)
      : [...projectStore.checkedPaths, p.path];
  } else {
    projectStore.select(p.path);
  }
}

/** 分组展开状态（缺省为展开；自渲染以保证分组变化时列表即时刷新） */
const expandedGroups = ref<Record<string, boolean>>({});

function isExpanded(group: string): boolean {
  return expandedGroups.value[group] ?? true;
}

function toggleGroup(group: string) {
  expandedGroups.value = {
    ...expandedGroups.value,
    [group]: !(expandedGroups.value[group] ?? true),
  };
}
</script>

<template>
  <div class="sidebar">
    <div class="side-head">
      <n-input v-model:value="projectStore.search" placeholder="搜索项目…" clearable>
        <template #prefix>
          <n-icon :component="SearchOutline" />
        </template>
      </n-input>
      <n-space size="small" style="margin-top: 8px" align="center">
        <n-button
          quaternary
          circle
          size="small"
          title="命令面板 (Ctrl+P)：搜仓库或动作"
          @click="emit('openPalette')"
        >
          <template #icon><n-icon :component="SearchOutline" /></template>
        </n-button>
        <n-checkbox
          v-model:checked="projectStore.batchMode"
          size="small"
        >
          批量模式
        </n-checkbox>
        <n-checkbox
          v-if="projectStore.batchMode"
          size="small"
          :checked="projectStore.allFilteredChecked"
          :indeterminate="projectStore.someFilteredChecked"
          @update:checked="projectStore.toggleFilteredSelection"
        >
          全选当前结果
        </n-checkbox>
        <n-button quaternary circle size="small" title="刷新全部状态" @click="emit('refreshAll')">
          <template #icon><n-icon :component="RefreshOutline" /></template>
        </n-button>
      </n-space>
    </div>

    <div class="side-list">
      <template v-if="projectStore.filteredProjects.length === 0">
        <n-empty
          description="还没有项目"
          style="margin-top: 60px"
          size="small"
        >
          <template #extra>
            <n-button size="small" type="primary" @click="emit('openAdd')">
              添加项目
            </n-button>
          </template>
        </n-empty>
      </template>

      <template v-for="[group, items] in projectStore.groups" :key="group">
        <div class="group-head" @click="toggleGroup(group)">
          <n-icon
            :component="isExpanded(group) ? ChevronDownOutline : ChevronForwardOutline"
            size="13"
            class="group-chevron"
          />
          <span class="group-name">{{ group }}</span>
          <span class="group-count">（{{ items.length }}）</span>
        </div>
        <template v-if="isExpanded(group)">
          <div
            v-for="p in items"
            :key="p.path"
            class="proj-item"
            :class="{ active: projectStore.selectedPath === p.path }"
            @click="onProjectClick(p)"
            @contextmenu.prevent="emit('projectContextMenu', $event, p)"
          >
            <n-checkbox
              v-if="projectStore.batchMode"
              size="small"
              style="margin-right: 6px"
              :checked="projectStore.checkedPaths.includes(p.path)"
              @click.stop
              @update:checked="
                (v: boolean) =>
                  (projectStore.checkedPaths = v
                    ? [...projectStore.checkedPaths, p.path]
                    : projectStore.checkedPaths.filter((c) => c !== p.path))
              "
            />
            <span
              v-if="p.color"
              class="proj-dot"
              :style="{ background: p.color }"
            />
            <n-icon
              :component="p.vcs === 'git' ? GitNetworkOutline : FolderOpenOutline"
              :color="p.vcs === 'git' ? '#e8622d' : '#3a8ee6'"
              size="14"
              style="flex: none"
            />
            <span
              class="proj-name"
              :title="p.alias ? `别名：${p.alias}（原名 ${p.name}）` : p.path"
            >
              {{ projectStore.displayName(p) }}
            </span>
            <n-icon
              v-if="p.auto_update"
              :component="CloudDownloadOutline"
              size="12"
              color="#18a058"
              title="已开启定时自动更新"
              style="flex: none"
            />
            <StatusBadge :status="projectStore.statuses[p.path]" />
          </div>
        </template>
      </template>
    </div>

    <div class="side-foot">
      <n-button
        v-if="projectStore.batchMode"
        type="primary"
        block
        :disabled="projectStore.batchSelection.length === 0"
        @click="emit('batchUpdate')"
      >
        更新所选（{{ projectStore.batchSelection.length }}）
      </n-button>
      <n-button v-else type="primary" block @click="emit('openAdd')">
        添加项目
      </n-button>
    </div>
  </div>
</template>

<style scoped>
.sidebar {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 12px 10px 10px;
  box-sizing: border-box;
}
.side-head {
  flex: none;
}
.side-list {
  flex: 1;
  overflow: auto;
  margin-top: 10px;
  min-height: 0;
}
.side-foot {
  flex: none;
  padding-top: 10px;
  border-top: 1px solid rgba(128, 128, 128, 0.15);
}
.group-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px 4px;
  cursor: pointer;
  user-select: none;
  border-radius: 5px;
}
.group-head:hover {
  background: rgba(128, 128, 128, 0.08);
}
.group-chevron {
  color: var(--muted);
  flex: none;
}
.group-name {
  font-weight: 600;
  font-size: calc(13px * var(--ui-font-scale));
}
.group-count {
  color: var(--muted);
  font-size: calc(12px * var(--ui-font-scale));
  margin-left: 4px;
}
.proj-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}
.proj-item:hover {
  background: rgba(128, 128, 128, 0.1);
}
.proj-item.active {
  background: var(--ui-accent-soft);
}
.proj-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: calc(13px * var(--ui-font-scale));
}
.proj-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
}
</style>
