<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from "vue";
import { getVersion } from "@tauri-apps/api/app";
import { CheckmarkOutline, FlashOutline, FolderOpenOutline, ImageOutline, SettingsOutline } from "@vicons/ionicons5";
import { api, type AppSettings, type UpdateLogEntry } from "../api";
import { useSettingsStore } from "../stores/settings";
import {
  APPEARANCE_COLOR_DEFAULTS, APPEARANCE_PRESETS, DEFAULT_APPEARANCE, DEFAULT_SHORTCUTS, TEXT_SCALE_LIMITS, ZOOM_LEVELS,
  isAppearancePreset, type Appearance, type AppearanceTuning, type SettingsCategory, type Shortcuts, type UiPreferences,
} from "../preferences";
import { CATEGORY_LABELS, useUiText } from "../uiText";
import SettingRow from "./SettingRow.vue";
import SettingRange from "./SettingRange.vue";
import SettingColor from "./SettingColor.vue";
import SettingSelect from "./SettingSelect.vue";
import { describeWallpaperError, WALLPAPER_ACCEPT } from "../wallpaper";
import "../settings.css";

const props = defineProps<{ jump: { category?: SettingsCategory }; active: boolean }>();
const store = useSettingsStore();
const { t, english } = useUiText();
const viewport = ref<HTMLElement>();
const ui = computed(() => store.settings.ui);
const appearance = computed(() => store.activeAppearance);
const dark = inject("workbench-dark", computed(() => false));
const themeColors = computed(() => APPEARANCE_COLOR_DEFAULTS[dark.value ? "dark" : "light"]);
const opacityControls = [
  { key: "pageOpacity", label: ["页面底色不透明度", "Page overlay opacity"], hint: ["越低，背景图片越清楚。未设置图片时，仍显示页面底色。", "Lower values reveal more of the background image. With no image, the page keeps its base color."] },
  { key: "panelOpacity", label: ["卡片底色不透明度", "Card opacity"], hint: ["调整「界面语言」这类设置卡片及工作区卡片的底色，不会把文字变淡。", "Adjusts settings cards such as Display language and workspace cards, without fading their text."] },
  { key: "controlOpacity", label: ["控件底色不透明度", "Control background opacity"], hint: ["单独调整下拉框、输入框和普通按钮的底色。文字、边框和展开的菜单不受影响。", "Adjusts the backgrounds of dropdown fields, text inputs and regular buttons. Keeps text, borders and open menus unchanged."] },
] as const;
const textColorControls = [
  { key: "textColor", label: ["正文颜色", "Text color"], hint: ["用于标题和主要文字。", "Used for headings and primary text."] },
  { key: "mutedColor", label: ["说明文字颜色", "Secondary text color"], hint: ["用于说明、提示和次要文字。", "Used for descriptions, hints and secondary text."] },
] as const;
const saving = ref(0);
const saved = ref(false);
const error = ref("");
const dataInfo = ref<{ path: string; mode: "portable"|"default" }>();
const dataError = ref("");
const version = ref("");
const logRows = ref<UpdateLogEntry[]>([]);
const logError = ref("");
const logVisible = ref(false);
const wallpaperBusy = ref(false);
const wallpaperInput = ref<HTMLInputElement>();
const wallpaperActionError = ref<unknown>();
const wallpaperFeedback = computed(() => wallpaperActionError.value == null
  ? store.wallpaperError : describeWallpaperError(wallpaperActionError.value, english.value));
const detecting = ref(false);
const svn = ref("");
const vscode = ref("");
const motionDemo = ref(0);
const descriptions = computed(() => ({
  general: t("选择启动方式，并管理本机配置与仓库工具。", "Choose how GitMgr starts and manage local data and tools."),
  appearance: t("调整工作台的颜色、背景、字体和阅读尺寸。", "Personalize the workspace colors, backdrop, type and scale."),
  motion: t("控制导航和页面过渡的动效。", "Control motion in navigation and page transitions."),
  shortcuts: t("调整窗口内的快捷键；系统和其他应用的快捷键不受影响。", "Choose in-app shortcuts without changing system or other app shortcuts."),
  about: t("应用版本、技术栈与本机运行方式。", "Application version, technology and local runtime details."),
}));

function opt<T extends string|number>(value: T, zh: string, en: string) { return { value, label: t(zh, en) }; }
function patch(edit: (state: AppSettings) => void) {
  error.value = "";
  saving.value++;
  return store.change(edit).then(() => { saved.value = true; }, e => { error.value = String(e); }).finally(() => { saving.value--; });
}
function setUi<K extends keyof UiPreferences>(key: K, value: UiPreferences[K]) { return patch(s => { s.ui[key] = value; }); }
function setLook<K extends keyof Appearance>(key: K, value: Appearance[K]) { return patch(s => { s.ui.appearance[key] = value; }); }
type RangeKey = typeof opacityControls[number]["key"] | "borderOpacity" | "fontScale";
function previewRange(key: RangeKey, value: number) {
  store.appearancePreview[key] = value;
}
async function saveRange(key: RangeKey, value: number) {
  await setLook(key, value);
  if (store.appearancePreview[key] === value) delete store.appearancePreview[key];
}
function applyPreset(values: AppearanceTuning) {
  store.appearancePreview = {};
  return patch(s => { Object.assign(s.ui.appearance, values); });
}
function resetAppearance() {
  store.appearancePreview = {};
  return patch(s => { s.ui.appearance = { ...DEFAULT_APPEARANCE }; });
}
function setShortcut<K extends keyof Shortcuts>(key: K, value: Shortcuts[K]) { return patch(s => { s.ui.shortcuts[key] = value; }); }
function setNumber(key: "scan_depth"|"auto_refresh_secs"|"auto_update_interval_mins", value: string) { return patch(s => { s[key] = Number(value); }); }

const themeChoices = [
  { id: "light", zh: "浅色", en: "Light" }, { id: "dark", zh: "深色", en: "Dark" },
  { id: "system", zh: "跟随系统", en: "System" },
] as const;
const swatches = [
  ["jade", "青绿", "Jade", "#2aac93"], ["blue", "蓝色", "Blue", "#4079ec"],
  ["orange", "橙色", "Orange", "#e67838"], ["violet", "紫色", "Violet", "#9b72ec"],
  ["rose", "玫红", "Rose", "#d0527e"], ["arctic", "湖蓝", "Cyan", "#2f9cb5"], ["gray", "灰蓝", "Slate", "#7e8a99"],
] as const;
const accentName = computed(() => { const s = swatches.find(item => item[0] === appearance.value.accent)!; return t(s[1], s[2]); });

const dirtyTools = computed(() => (svn.value.trim() || null) !== store.settings.svn_path || (vscode.value.trim() || null) !== store.settings.vscode_path);
function resetTools() { svn.value = store.settings.svn_path ?? ""; vscode.value = store.settings.vscode_path ?? ""; }
function saveTools() {
  const paths = { svn: svn.value.trim() || null, vscode: vscode.value.trim() || null };
  return patch(s => { s.svn_path = paths.svn; s.vscode_path = paths.vscode; });
}
async function detectTools() {
  detecting.value = true;
  try {
    const tools = await api.detectTools();
    if (!svn.value.trim() && tools.svn_path) svn.value = tools.svn_path;
    if (!vscode.value.trim() && tools.vscode_path) vscode.value = tools.vscode_path;
    window.$message?.info(tools.svn_path || tools.vscode_path
      ? t("工具探测完成，现有输入未覆盖", "Detection complete; existing input was kept.")
      : t("未找到工具，请手动填写路径", "No tools found. Enter paths manually."));
  } catch (e) { error.value = String(e); }
  finally { detecting.value = false; }
}
async function openData() {
  try { await api.openDataDirectory(); } catch (e) { error.value = String(e); }
}
async function loadLog() {
  logError.value = "";
  try { logRows.value = (await api.getAutoLog()).slice(0, 10); }
  catch (e) { logError.value = String(e); }
}
function logTime(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(english.value ? "en" : "zh-CN", { dateStyle: "short", timeStyle: "medium" }).format(date);
}
async function editWallpaper(file?: File) {
  if (wallpaperBusy.value) return;
  wallpaperBusy.value = true;
  wallpaperActionError.value = undefined;
  try {
    if (file) await store.importWallpaper(file);
    else await store.removeWallpaper();
    saved.value = true;
  } catch (e) { wallpaperActionError.value = e; }
  finally { wallpaperBusy.value = false; }
}
function onWallpaperSelected(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = ""; // Re-selecting the same file must work after a failed attempt.
  if (file) void editWallpaper(file);
}
function scrollToSettings() {
  if (!props.active || !viewport.value) return;
  const { category } = props.jump;
  if (!category) {
    viewport.value.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  const target = viewport.value.querySelector<HTMLElement>(`#settings-${category}`);
  const behavior = document.documentElement.dataset.motion === "full" ? "smooth" : "instant";
  target?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start", behavior });
}
watch(() => props.jump, scrollToSettings, { flush: "post" });
watch(() => props.active, active => { if (!active) store.appearancePreview = {}; });
watch([() => props.active, logVisible], ([active, visible]) => { if (active && visible) void loadLog(); });
onMounted(() => {
  scrollToSettings();
  resetTools();
  void api.getDataInfo().then(info => { dataInfo.value = info; }, e => { dataError.value = String(e); });
  void getVersion().then(v => { version.value = v; }, () => {});
});
</script>

<template>
  <main ref="viewport" class="surface settings-surface" aria-labelledby="settings-heading">
    <div class="settings-content">
      <header class="settings-header">
        <div>
          <h1 id="settings-heading"><SettingsOutline aria-hidden="true" />{{ t('设置', 'Settings') }}</h1>
          <p>{{ t('管理 GitMgr 的工作方式与界面偏好。', 'Manage how GitMgr works and looks.') }}</p>
        </div>
        <span class="settings-save-state" :class="{ 'has-saved': saved && !saving }" role="status">
          <CheckmarkOutline aria-hidden="true" v-if="saved && !saving" />
          {{ saving ? t('正在保存…', 'Saving…') : saved ? t('已保存到本机', 'Saved locally') : t('更改自动保存', 'Changes save automatically') }}
        </span>
      </header>
      <p v-if="error" class="setting-error" role="alert">{{ error }}</p>

      <div class="setting-page-body">
        <section id="settings-general" class="settings-category" aria-labelledby="settings-general-heading">
          <header class="settings-category-header">
            <h2 id="settings-general-heading" tabindex="-1">{{ t(...CATEGORY_LABELS.general) }}</h2>
            <p>{{ descriptions.general }}</p>
          </header>
          <section class="setting-section">
            <h3>{{ t('语言', 'Language') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('界面语言', 'Display language')" :hint="t('切换主导航、设置与工作台主要页面。Git / SVN 命令输出保持原样。', 'Applies to navigation, settings and main workspace views. Git / SVN output is unchanged.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.language" :options="[opt('zh','简体中文','简体中文'),opt('en','English','English'),opt('system','跟随系统','System')]" @change="value => setUi('language', value as UiPreferences['language'])" />
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('启动与后台', 'Startup and background') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('启动页面','Start page')" :hint="t('下次启动 GitMgr 时打开的页面。','Opens the selected view the next time GitMgr launches.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.startupPage" :options="[opt('home','仓库总览','Overview'),opt('studio','工作副本','Working copies'),opt('acquire','获取中心','Downloads')]" @change="value => setUi('startupPage', value as UiPreferences['startupPage'])" />
              </SettingRow>
              <SettingRow :label="t('启动时隐藏到托盘','Start in the system tray')" :hint="t('下次启动时不显示窗口，点击托盘图标可打开。','Launch without a window. Use the tray icon to restore it.')" v-slot="{ labelledby }">
                <button type="button" class="setting-switch" role="switch" :aria-labelledby="labelledby" :aria-checked="ui.startHidden" @click="setUi('startHidden', !ui.startHidden)"><span /></button>
              </SettingRow>
              <SettingRow :label="t('关闭窗口时','When closing the window')" :hint="t('隐藏到托盘会保留下载和定时任务；退出时应用停止运行。','Keeping GitMgr in the tray lets downloads and scheduled tasks continue.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.closeToTray" :options="[opt('tray','隐藏到托盘','Hide to tray'),opt('quit','退出应用','Quit GitMgr')]" @change="value => setUi('closeToTray', value as UiPreferences['closeToTray'])" />
              </SettingRow>
              <SettingRow :label="t('自动刷新状态','Refresh status automatically')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="store.settings.auto_refresh_secs" :options="[opt(0,'关闭','Off'),opt(30,'每 30 秒','Every 30 seconds'),opt(60,'每 1 分钟','Every minute'),opt(300,'每 5 分钟','Every 5 minutes')]" @change="value => setNumber('auto_refresh_secs',value)" />
              </SettingRow>
              <SettingRow :label="t('定时自动拉取','Scheduled pull')" :hint="t('只更新仓库列表中启用了「自动更新」的仓库。','Runs only for repositories with auto-update enabled.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="store.settings.auto_update_interval_mins" :options="[opt(0,'关闭','Off'),opt(30,'每 30 分钟','Every 30 minutes'),opt(60,'每 1 小时','Every hour'),opt(120,'每 2 小时','Every 2 hours'),opt(240,'每 4 小时','Every 4 hours')]" @change="value => setNumber('auto_update_interval_mins',value)" />
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('设置与数据','Settings and data') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('数据目录','Data directory')" :hint="dataInfo?.path || dataError">
                <span v-if="dataInfo" class="setting-chip">{{ dataInfo.mode === 'portable' ? t('便携','Portable') : t('标准','Standard') }}</span>
                <button type="button" @click="openData"><FolderOpenOutline aria-hidden="true" />{{ t('打开目录','Open folder') }}</button>
              </SettingRow>
              <SettingRow :label="t('最近自动更新','Recent automated updates')">
                <button type="button" :aria-expanded="logVisible" aria-controls="settings-log" @click="logVisible = !logVisible">{{ logVisible ? t('收起','Hide') : t('查看记录','Show activity') }}</button>
              </SettingRow>
              <div v-if="logVisible" id="settings-log" class="settings-log">
                <p v-if="logError" class="setting-error">{{ logError }}</p>
                <p v-else-if="!logRows.length">{{ t('没有更新记录。','No update records.') }}</p>
                <div v-for="(row, i) in logRows" :key="i" class="setting-log-row">
                  <span>{{ row.project }} · {{ row.has_conflict ? t('冲突','Conflict') : row.ok ? t('完成','OK') : t('失败','Failed') }}</span><time :datetime="row.time">{{ logTime(row.time) }}</time>
                </div>
              </div>
              <SettingRow :label="t('默认扫描深度','Default scan depth')" :hint="t('指定扫描目录时查找仓库的层数。','Number of directory levels to search when scanning.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="store.settings.scan_depth" :options="[...new Set([1,2,3,4,5,6,7,8,store.settings.scan_depth])].map(n => ({ value:n, label:String(n) }))" @change="value => setNumber('scan_depth',value)" />
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('外部工具','External tools') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('svn.exe 路径','svn.exe path')" :hint="t('留空则使用自动探测结果。','Leave empty to use automatic detection.')" wide v-slot="{ labelledby }">
                <input v-model="svn" type="text" :aria-labelledby="labelledby" placeholder="C:\Program Files\TortoiseSVN\bin\svn.exe" @keydown.enter="saveTools" />
              </SettingRow>
              <SettingRow :label="t('VS Code 路径','VS Code path')" :hint="t('留空则使用自动探测结果。','Leave empty to use automatic detection.')" wide v-slot="{ labelledby }">
                <input v-model="vscode" type="text" :aria-labelledby="labelledby" placeholder="C:\Program Files\Microsoft VS Code\Code.exe" @keydown.enter="saveTools" />
              </SettingRow>
              <div class="setting-actions">
                <button type="button" :disabled="detecting" @click="detectTools">{{ detecting ? t('正在探测…','Detecting…') : t('重新探测','Detect tools') }}</button>
                <button type="button" :disabled="!dirtyTools || !!saving" @click="resetTools">{{ t('放弃修改','Discard') }}</button>
                <button type="button" class="primary" :disabled="!dirtyTools || !!saving" @click="saveTools">{{ t('保存工具路径','Save tool paths') }}</button>
              </div>
            </div>
          </section>
        </section>

        <section id="settings-appearance" class="settings-category" aria-labelledby="settings-appearance-heading">
          <header class="settings-category-header">
            <h2 id="settings-appearance-heading" tabindex="-1">{{ t(...CATEGORY_LABELS.appearance) }}</h2>
            <p>{{ descriptions.appearance }}</p>
          </header>
          <section class="setting-section">
            <h3>{{ t('外观预设', 'Appearance presets') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('一键套用', 'Quick presets')" :hint="t('一键调整底色、线条不透明度和文字大小，颜色恢复随主题。不更换壁纸和界面缩放。', 'Applies background and line opacity and text size, and resets custom colors to the theme. Keeps your wallpaper and interface scale.')" wide v-slot="{ labelledby }">
                <div class="appearance-presets" role="group" :aria-labelledby="labelledby">
                  <button v-for="preset in APPEARANCE_PRESETS" :key="preset.id" type="button" class="appearance-preset"
                    :aria-pressed="isAppearancePreset(appearance, preset.values)" @click="applyPreset(preset.values)">
                    <strong>{{ t(preset.label[0], preset.label[1]) }}</strong>
                    <small>{{ t('页面', 'Page') }} {{ preset.values.pageOpacity }}% · {{ t('卡片', 'Cards') }} {{ preset.values.panelOpacity }}%</small>
                    <small>{{ t('控件', 'Controls') }} {{ preset.values.controlOpacity }}% · {{ t('线条', 'Lines') }} {{ preset.values.borderOpacity }}%</small>
                    <small>{{ t('文字', 'Text') }} {{ preset.values.fontScale }}%</small>
                  </button>
                </div>
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('主题与颜色','Theme and colors') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('主题','Theme')" wide v-slot="{ labelledby }">
                <div class="theme-options" role="group" :aria-labelledby="labelledby">
                  <button v-for="choice in themeChoices" :key="choice.id" type="button" class="theme-choice" :aria-pressed="appearance.theme === choice.id" @click="setLook('theme', choice.id)">
                    <span class="theme-preview" :class="'mini-'+choice.id" aria-hidden="true"><span></span><span></span></span>
                    <span>{{ t(choice.zh,choice.en) }}</span><CheckmarkOutline v-if="appearance.theme === choice.id" aria-hidden="true" class="theme-check" />
                  </button>
                </div>
              </SettingRow>
              <SettingRow :label="t('强调色','Accent color')" :hint="t('应用于选中项、主按钮和焦点。','Used for selection, primary buttons and focus.')" wide v-slot="{ labelledby }">
                <div class="swatches" role="group" :aria-labelledby="labelledby">
                  <button v-for="[id, zh, en, color] in swatches" :key="id" class="swatch" type="button" :style="{ '--swatch': color }"
                    :title="t(zh,en)" :aria-label="t(zh,en)" :aria-pressed="appearance.accent === id" @click="setLook('accent', id)">
                    <CheckmarkOutline v-if="appearance.accent === id" aria-hidden="true" />
                  </button>
                  <span class="setting-chip">{{ accentName }}</span>
                </div>
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('背景、卡片与控件', 'Background, cards and controls') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('背景质感','Background texture')" :hint="t('改变侧栏和页面底色的质感。','Changes the surface of the sidebar and workspace.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="appearance.texture" :options="[opt('plain','纯色','Solid'),opt('mist','柔雾','Soft gradient'),opt('grid','细网格','Fine grid')]" @change="value => setLook('texture',value as Appearance['texture'])" />
              </SettingRow>
              <SettingRow :label="t('背景色调','Background tint')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="appearance.tint" :options="[opt('neutral','默认','Default'),opt('cool','冷色','Cool'),opt('warm','暖色','Warm'),opt('accent','随强调色','Use accent')]" @change="value => setLook('tint',value as Appearance['tint'])" />
              </SettingRow>
              <SettingRow :label="t('背景图片','Background image')" :hint="t('工作区底图。支持本地 PNG、JPEG、WebP，最大 8 MiB。','Workspace backdrop. Local PNG, JPEG and WebP, up to 8 MiB.')">
                <template #feedback><p v-if="wallpaperFeedback" class="wallpaper-error" role="alert">{{ wallpaperFeedback }}</p></template>
                <input ref="wallpaperInput" type="file" hidden :accept="WALLPAPER_ACCEPT" @change="onWallpaperSelected" />
                <img v-if="store.wallpaper" class="wallpaper-thumb" :src="store.wallpaper" alt="" />
                <button type="button" :disabled="wallpaperBusy" @click="wallpaperInput?.click()"><ImageOutline aria-hidden="true" />{{ store.wallpaper ? t('更换','Change') : t('选择图片','Choose image') }}</button>
                <button v-if="store.wallpaper || store.wallpaperError" type="button" :disabled="wallpaperBusy" @click="editWallpaper()">{{ t('移除','Remove') }}</button>
              </SettingRow>
              <SettingRow v-for="control in opacityControls" :key="control.key" :label="t(control.label[0], control.label[1])" :hint="t(control.hint[0], control.hint[1])" v-slot="{ labelledby }">
                <SettingRange :labelledby="labelledby" :value="appearance[control.key]" :min="0" :max="100"
                  @preview="previewRange(control.key, $event)" @change="saveRange(control.key, $event)" />
              </SettingRow>
              <SettingRow :label="t('卡片底色', 'Card background color')" :hint="t('可自定义颜色，也可恢复为随主题变化。', 'Pick a custom color or reset it to follow the theme.')" v-slot="{ labelledby }">
                <SettingColor :disabled="!active" :labelledby="labelledby" :value="appearance.panelColor ?? themeColors.panelColor"
                  @change="color => setLook('panelColor', color)" />
                <button type="button" :disabled="appearance.panelColor === null" @click="setLook('panelColor', null)">{{ t('随主题', 'Use theme') }}</button>
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('边框与分割线', 'Borders and dividers') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('线条不透明度', 'Line opacity')" :hint="t('同时调整普通卡片边框、分割线和控件边框。0% 隐藏线条，焦点和状态标记不受影响。', 'Adjusts regular card borders, dividers and control borders. At 0% the lines are hidden; focus and status indicators stay visible.')" v-slot="{ labelledby }">
                <SettingRange :labelledby="labelledby" :value="appearance.borderOpacity" :min="0" :max="100"
                  @preview="previewRange('borderOpacity', $event)" @change="saveRange('borderOpacity', $event)" />
              </SettingRow>
              <SettingRow :label="t('线条颜色', 'Line color')" :hint="t('自定义边框和分割线的颜色，也可以恢复为随主题。', 'Choose a custom color for borders and dividers or let it follow the theme.')" v-slot="{ labelledby }">
                <SettingColor :disabled="!active" :labelledby="labelledby" :value="appearance.borderColor ?? themeColors.borderColor"
                  @change="color => setLook('borderColor', color)" />
                <button type="button" :disabled="appearance.borderColor === null" @click="setLook('borderColor', null)">{{ t('随主题', 'Use theme') }}</button>
              </SettingRow>
            </div>
          </section>
          <section class="setting-section">
            <h3>{{ t('字体、大小与颜色','Typography and text colors') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('字体','Font')" :hint="t('字体预览 · GitMgr Aa 123','Font preview · GitMgr Aa 123')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="appearance.font" :options="[opt('system','系统默认','System default'),opt('yahei','微软雅黑','Microsoft YaHei'),opt('mono','等宽字体','Monospace')]" @change="value => setLook('font',value as Appearance['font'])" />
              </SettingRow>
              <SettingRow :label="t('文字大小', 'Text size')" :hint="t('只调整文字，不改变界面缩放。', 'Changes text size without scaling the whole interface.')" v-slot="{ labelledby }">
                <SettingRange :labelledby="labelledby" :value="appearance.fontScale" :min="TEXT_SCALE_LIMITS.min" :max="TEXT_SCALE_LIMITS.max"
                  @preview="previewRange('fontScale', $event)" @change="saveRange('fontScale', $event)" />
              </SettingRow>
              <SettingRow v-for="control in textColorControls" :key="control.key" :label="t(control.label[0], control.label[1])" :hint="t(control.hint[0], control.hint[1])" v-slot="{ labelledby }">
                <SettingColor :disabled="!active" :labelledby="labelledby" :value="appearance[control.key] ?? themeColors[control.key]"
                  @change="color => setLook(control.key, color)" />
                <button type="button" :disabled="appearance[control.key] === null" @click="setLook(control.key, null)">{{ t('随主题', 'Use theme') }}</button>
              </SettingRow>
              <SettingRow :label="t('界面缩放','Interface scale')" :hint="t('同时调整文字、图标和控件。','Scales text, icons and controls together.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="appearance.zoom" :options="ZOOM_LEVELS.map(n => ({value:n,label:n+'%'}))" @change="value => setLook('zoom',Number(value))" />
              </SettingRow>
              <div class="setting-actions"><button type="button" @click="resetAppearance">{{ t('恢复默认外观（保留图片）','Reset appearance (keep image)') }}</button></div>
            </div>
          </section>
        </section>

        <section id="settings-motion" class="settings-category" aria-labelledby="settings-motion-heading">
          <header class="settings-category-header">
            <h2 id="settings-motion-heading" tabindex="-1">{{ t(...CATEGORY_LABELS.motion) }}</h2>
            <p>{{ descriptions.motion }}</p>
          </header>
          <section class="setting-section">
            <h3>{{ t('界面动效','Interface motion') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('动画模式','Motion mode')" :hint="t('减少动效只保留较短的淡入；关闭后切换页面不再播放动画。','Reduced motion keeps a brief fade. Off removes page transition animation.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.motion" :options="[opt('system','跟随系统','System'),opt('full','完整动效','Full'),opt('reduced','减少动效','Reduced'),opt('off','关闭','Off')]" @change="value => setUi('motion',value as UiPreferences['motion'])" />
              </SettingRow>
              <SettingRow :label="t('预览动效','Motion preview')" :hint="t('预览只影响界面，不会启动任务。','Preview only; no tasks are started.')">
                <span :key="motionDemo" class="motion-demo" :class="{ 'motion-play': motionDemo }" aria-hidden="true"><FlashOutline /></span>
                <button type="button" @click="motionDemo++">{{ t('播放预览','Play preview') }}</button>
              </SettingRow>
            </div>
          </section>
        </section>

        <section id="settings-shortcuts" class="settings-category" aria-labelledby="settings-shortcuts-heading">
          <header class="settings-category-header">
            <h2 id="settings-shortcuts-heading" tabindex="-1">{{ t(...CATEGORY_LABELS.shortcuts) }}</h2>
            <p>{{ descriptions.shortcuts }}</p>
          </header>
          <section class="setting-section">
            <h3>{{ t('导航与操作','Navigation and actions') }}</h3>
            <div class="setting-card">
              <SettingRow :label="t('命令面板','Command palette')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.shortcuts.palette" :options="[opt('p','Ctrl+P（也可用 Ctrl+K）','Ctrl+P (also Ctrl+K)'),opt('k','Ctrl+K','Ctrl+K'),opt('off','关闭','Off')]" @change="value => setShortcut('palette',value as Shortcuts['palette'])" />
              </SettingRow>
              <SettingRow :label="t('打开设置','Open settings')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.shortcuts.settings" :options="[opt('comma','Ctrl+,','Ctrl+,'),opt('period','Ctrl+.','Ctrl+.'),opt('off','关闭','Off')]" @change="value => setShortcut('settings',value as Shortcuts['settings'])" />
              </SettingRow>
              <SettingRow :label="t('切换工作区页面','Switch workspace views')" :hint="t('依次打开仓库总览、工作副本、获取中心。','Opens Overview, Working copies, and Downloads respectively.')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.shortcuts.navigation" :options="[opt('numbers','Ctrl+1 / 2 / 3','Ctrl+1 / 2 / 3'),opt('off','关闭','Off')]" @change="value => setShortcut('navigation',value as Shortcuts['navigation'])" />
              </SettingRow>
              <SettingRow :label="t('刷新仓库状态','Refresh repository status')" v-slot="{ labelledby }">
                <SettingSelect :disabled="!active" :labelledby="labelledby" :model-value="ui.shortcuts.refresh" :options="[opt('shift-r','Ctrl+Shift+R','Ctrl+Shift+R'),opt('shift-u','Ctrl+Shift+U','Ctrl+Shift+U'),opt('off','关闭','Off')]" @change="value => setShortcut('refresh',value as Shortcuts['refresh'])" />
              </SettingRow>
              <div class="setting-actions"><button type="button" @click="setUi('shortcuts',{ ...DEFAULT_SHORTCUTS })">{{ t('恢复默认快捷键','Restore default shortcuts') }}</button></div>
            </div>
          </section>
        </section>

        <section id="settings-about" class="settings-category" aria-labelledby="settings-about-heading">
          <header class="settings-category-header">
            <h2 id="settings-about-heading" tabindex="-1">{{ t(...CATEGORY_LABELS.about) }}</h2>
            <p>{{ descriptions.about }}</p>
          </header>
          <section class="setting-section">
            <div class="setting-card">
              <div class="about-hero"><img src="/favicon.png" alt="" width="58" height="58" /><div><h3>GitMgr</h3><p>{{ t('Git / SVN 工作副本与 GitHub 资源管理器','Git / SVN workspaces and GitHub downloads') }}</p></div><span v-if="version" class="setting-chip">v{{version}}</span></div>
              <SettingRow :label="t('技术栈','Built with')" hint="Rust · Tauri · Vue · TypeScript" />
              <SettingRow :label="t('本机工具','Local tools')" :hint="t('Git 和 curl 用于仓库获取；管理 SVN 仓库需要独立安装 SVN 客户端。','Git and curl are used to fetch resources. SVN workspaces require an installed SVN client.')" />
              <SettingRow :label="t('数据保存位置','Local data')" :hint="dataInfo?.path || dataError"><button type="button" @click="openData"><FolderOpenOutline aria-hidden="true" />{{ t('打开目录','Open folder') }}</button></SettingRow>
            </div>
          </section>
        </section>
      </div>
    </div>
  </main>
</template>
