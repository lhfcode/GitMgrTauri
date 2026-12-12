<script setup lang="ts">
import { nextTick, ref } from "vue";
import { NPopover } from "naive-ui";
import {
  AppsOutline, ChevronBackOutline, ChevronForwardOutline, CloudDownloadOutline, ColorPaletteOutline,
  FlashOutline, GitBranchOutline, InformationCircleOutline, KeypadOutline, OptionsOutline,
  BookOutline, SearchOutline,
} from "@vicons/ionicons5";
import { useSidebarResize } from "../useSidebarResize";
import type { Section, SettingsCategory } from "../preferences";
import { CATEGORY_LABELS, useUiText } from "../uiText";

const props = defineProps<{
  section: Section; compact: boolean; busy: boolean; shortcut: string;
  width: number; saveWidth: (width: number) => Promise<void>;
}>();
const emit = defineEmits<{ navigate: [Section]; category: [SettingsCategory]; toggle: []; palette: [] }>();
const { t } = useUiText();
const workspace = [
  { key: "home", icon: AppsOutline, label: ["仓库总览", "Overview"] },
  { key: "studio", icon: GitBranchOutline, label: ["工作副本", "Working copies"] },
  { key: "acquire", icon: CloudDownloadOutline, label: ["获取中心", "Downloads"] },
  { key: "git-commands", icon: BookOutline, label: ["Git 命令汇总", "Git command reference"] },
] as const;
const groups = [
  { key: "general", icon: OptionsOutline },
  { key: "appearance", icon: ColorPaletteOutline },
  { key: "motion", icon: FlashOutline },
  { key: "shortcuts", icon: KeypadOutline },
  { key: "about", icon: InformationCircleOutline },
] as const;
const settingsTrigger = ref<HTMLButtonElement>();
const settingsMenu = ref<HTMLElement>();
const menuOpen = ref(false);
const sidebar = ref<HTMLElement>();
const {
  width, minWidth, maxWidth, resizing, startResize, moveResize, finishResize, cancelResize, resizeWithKey, resetWidth,
} = useSidebarResize(sidebar, () => props.width, () => props.compact, value => props.saveWidth(value));

function startSidebarResize(event: PointerEvent) {
  if (startResize(event)) menuOpen.value = false;
}
const menuItems = () => Array.from(settingsMenu.value?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);

function setMenuOpen(open: boolean) {
  // A mouse leaving the popover must not dismiss a menu being used with the keyboard.
  if (!open && settingsMenu.value?.contains(document.activeElement)) return;
  menuOpen.value = open;
}
function openSettings() {
  menuOpen.value = false;
  emit("navigate", "settings");
}
function selectCategory(category: SettingsCategory) {
  menuOpen.value = false;
  emit("category", category);
}
async function focusMenu() {
  menuOpen.value = true;
  await nextTick();
  menuItems()[0]?.focus({ preventScroll: true });
}
function returnToSettingsButton() {
  settingsTrigger.value?.focus({ preventScroll: true });
  menuOpen.value = false;
}
function handleMenuKey(event: KeyboardEvent) {
  const items = menuItems();
  const current = items.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === "Tab") {
    returnToSettingsButton();
    return; // Let Tab continue from the side navigation rather than the teleported menu.
  }
  if (event.key === "Escape" || event.key === "ArrowLeft") {
    event.preventDefault();
    event.stopPropagation();
    returnToSettingsButton();
    return;
  }
  const index = event.key === "ArrowDown" ? (current + 1) % items.length
    : event.key === "ArrowUp" ? (current + items.length - 1) % items.length
    : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
  if (index >= 0) {
    event.preventDefault();
    items[index]?.focus();
  }
}
function handleMenuBlur(event: FocusEvent) {
  if (!settingsMenu.value?.contains(event.relatedTarget as Node | null)) menuOpen.value = false;
}
</script>

<template>
  <aside ref="sidebar" class="app-sidebar" :class="{ 'is-compact': compact, 'is-resizing': resizing }"
    :style="compact ? undefined : { width: width + 'px' }">
    <header class="app-brand">
      <img src="/favicon.png" width="33" height="33" alt="" />
      <div class="brand-type"><strong>GitMgr</strong><span>{{ t('仓库工作台', 'Repository workspace') }}</span></div>
    </header>
    <nav class="app-nav" :aria-label="t('主导航', 'Main navigation')">
      <div class="nav-group">
        <div class="nav-caption">{{ t('工作区', 'Workspace') }}</div>
        <button v-for="item in workspace" :key="item.key" type="button" class="nav-link" :class="{ 'nav-active': section === item.key }"
          :aria-current="section === item.key ? 'page' : undefined" :title="t(item.label[0], item.label[1])" @click="emit('navigate', item.key)">
          <component :is="item.icon" aria-hidden="true" /><span class="nav-text">{{ t(item.label[0], item.label[1]) }}</span>
          <span v-if="item.key === 'acquire' && busy" class="nav-notice" :title="t('有任务正在运行', 'Task running')" role="status" :aria-label="t('有任务正在运行', 'Task running')" />
        </button>
      </div>
    </nav>
    <footer class="app-nav-footer">
      <button type="button" class="nav-link" :title="t('命令面板', 'Command palette')" @click="emit('palette')">
        <SearchOutline aria-hidden="true" /><span class="nav-text">{{ t('命令面板', 'Command palette') }}</span><kbd v-if="shortcut">{{ shortcut }}</kbd>
      </button>
      <div class="app-nav-footer-row">
        <NPopover id="settings-menu-popover" :class="{ 'above-footer-row': !compact }" raw trigger="hover" placement="right-end" :show-arrow="false"
          :delay="90" :duration="220" :animated="false" :show="menuOpen" @update:show="setMenuOpen" @clickoutside="menuOpen = false">
          <template #trigger>
            <button ref="settingsTrigger" type="button" class="nav-link nav-settings" :class="{ 'nav-active': section === 'settings' }"
              :aria-current="section === 'settings' ? 'page' : undefined" aria-haspopup="menu" :aria-expanded="menuOpen"
              :aria-controls="menuOpen ? 'settings-menu' : undefined" :aria-label="t('设置', 'Settings')"
              @click="openSettings" @keydown.down.prevent="focusMenu" @keydown.right.prevent="focusMenu" @keydown.esc="menuOpen = false">
              <OptionsOutline aria-hidden="true" /><span class="nav-text">{{ t('设置', 'Settings') }}</span>
            </button>
          </template>
          <div ref="settingsMenu" id="settings-menu" class="settings-menu" role="menu" :aria-label="t('设置', 'Settings')"
            @keydown="handleMenuKey" @focusout="handleMenuBlur">
            <button v-for="item in groups" :key="item.key" type="button" role="menuitem" tabindex="-1" :data-category="item.key"
              @click="selectCategory(item.key)">
              <component :is="item.icon" aria-hidden="true" />{{ t(...CATEGORY_LABELS[item.key]) }}
            </button>
          </div>
        </NPopover>
        <button type="button" class="nav-link collapse-nav" :title="compact ? t('展开侧栏', 'Expand sidebar') : t('收起侧栏', 'Collapse sidebar')" :aria-label="compact ? t('展开侧栏', 'Expand sidebar') : t('收起侧栏', 'Collapse sidebar')" :aria-expanded="!compact" @click="emit('toggle')">
          <component :is="compact ? ChevronForwardOutline : ChevronBackOutline" aria-hidden="true" />
        </button>
      </div>
    </footer>
    <div v-if="!compact" class="sidebar-resizer" role="separator" aria-orientation="vertical" tabindex="0"
      :aria-label="t('调整侧边栏宽度', 'Resize sidebar')" :aria-valuemin="minWidth" :aria-valuemax="maxWidth" :aria-valuenow="width"
      :title="t('拖动调整宽度，双击恢复默认', 'Drag to resize; double-click to reset')"
      @pointerdown="startSidebarResize" @pointermove="moveResize" @pointerup="finishResize"
      @pointercancel="cancelResize" @lostpointercapture="cancelResize" @keydown="resizeWithKey" @dblclick="resetWidth" />
  </aside>
</template>
