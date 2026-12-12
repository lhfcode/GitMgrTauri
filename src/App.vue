<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, watchEffect } from "vue";
import { darkTheme, enUS, dateEnUS, zhCN, dateZhCN, NConfigProvider, NDialogProvider, NMessageProvider } from "naive-ui";
import type { GlobalThemeOverrides } from "naive-ui";
import MainWindow from "./components/MainWindow.vue";
import { useSettingsStore } from "./stores/settings";
import { useUiText } from "./uiText";
import "./workbench.css";

const store = useSettingsStore();
const { english } = useUiText();
const darkMedia = matchMedia("(prefers-color-scheme: dark)");
const motionMedia = matchMedia("(prefers-reduced-motion: reduce)");
const systemDark = ref(darkMedia.matches);
const systemReduced = ref(motionMedia.matches);
const darkChange = (e: MediaQueryListEvent) => systemDark.value = e.matches;
const motionChange = (e: MediaQueryListEvent) => systemReduced.value = e.matches;
onMounted(() => {
  darkMedia.addEventListener("change", darkChange);
  motionMedia.addEventListener("change", motionChange);
});
onUnmounted(() => {
  darkMedia.removeEventListener("change", darkChange);
  motionMedia.removeEventListener("change", motionChange);
});

const appearance = computed(() => store.activeAppearance);
const dark = computed(() => appearance.value.theme === "dark" || (appearance.value.theme === "system" && systemDark.value));
provide("workbench-dark", dark);
const fontSize = (px: number) => `${px * appearance.value.fontScale / 100}px`;
const motion = computed(() => store.settings.ui.motion === "system" ? (systemReduced.value ? "reduced" : "full") : store.settings.ui.motion);
const accentColors = {
  jade: ["#007669", "#68d4bb"], blue: ["#185cc9", "#8eb6ff"], orange: ["#a6470d", "#ffac72"],
  violet: ["#6845bd", "#bbabff"], rose: ["#ad365d", "#f59ab9"], arctic: ["#00748c", "#79cfe2"], gray: ["#505d6c", "#b6c2d0"],
} as const;
const accent = computed(() => accentColors[appearance.value.accent][dark.value ? 1 : 0]);
const accentInk = computed(() => dark.value ? "#141820" : "#ffffff");
const fontFamilies = {
  system: '"Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif',
  yahei: '"Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", sans-serif',
  mono: 'Cascadia Mono, Consolas, "Microsoft YaHei UI", monospace',
};
const font = computed(() => fontFamilies[appearance.value.font]);
const controlFill = "var(--ui-control-muted)";
const controlHover = "var(--ui-control-hover)";
const neutralLine = "var(--edge)";
const controlBorder = `1px solid ${neutralLine}`;
const overrides = computed<GlobalThemeOverrides>(() => ({
  common: {
    fontFamily: font.value,
    fontSize: fontSize(14), fontSizeMini: fontSize(12), fontSizeTiny: fontSize(12),
    fontSizeSmall: fontSize(14), fontSizeMedium: fontSize(14), fontSizeLarge: fontSize(15), fontSizeHuge: fontSize(16),
    ...(appearance.value.textColor ? { textColor1: appearance.value.textColor, textColor2: appearance.value.textColor } : {}),
    ...(appearance.value.mutedColor ? { textColor3: appearance.value.mutedColor } : {}),
    primaryColor: accent.value, primaryColorHover: accent.value,
    primaryColorPressed: accent.value, primaryColorSuppl: accent.value,
  },
  // Style the field/trigger only, not the dropdown menu or modal surfaces.
  Input: {
    border: controlBorder, borderDisabled: controlBorder,
    color: controlFill, colorHover: controlFill, colorDisabled: controlFill,
    colorFocus: controlFill, colorFocusWarning: controlFill, colorFocusError: controlFill,
  },
  Select: {
    peers: { InternalSelection: {
      border: controlBorder,
      color: controlFill, colorDisabled: controlFill,
      colorActive: controlFill, colorActiveWarning: controlFill, colorActiveError: controlFill,
    } },
  },
  Divider: { color: neutralLine },
  DataTable: { borderColor: neutralLine, borderColorModal: neutralLine, borderColorPopover: neutralLine, actionDividerColor: neutralLine },
  Button: {
    border: controlBorder, borderDisabled: controlBorder,
    color: controlFill, colorDisabled: controlFill,
    colorHover: controlHover, colorFocus: controlHover, colorPressed: controlHover,
    textColorPrimary: accentInk.value, textColorHoverPrimary: accentInk.value,
    textColorPressedPrimary: accentInk.value, textColorFocusPrimary: accentInk.value,
    textColorDisabledPrimary: accentInk.value,
  },
}));

watchEffect(() => {
  const root = document.documentElement;
  root.lang = english.value ? "en" : "zh-CN";
  root.dataset.theme = dark.value ? "dark" : "light";
  root.dataset.motion = motion.value;
  root.dataset.texture = appearance.value.texture;
  root.dataset.tint = appearance.value.tint;
  root.style.setProperty("--sea", accent.value);
  root.style.setProperty("--on-accent", accentInk.value);
  root.style.setProperty("--ui-font", font.value);
  root.style.setProperty("--ui-page-opacity", `${appearance.value.pageOpacity}%`);
  root.style.setProperty("--ui-card-opacity", `${appearance.value.panelOpacity}%`);
  root.style.setProperty("--ui-control-opacity", `${appearance.value.controlOpacity}%`);
  root.style.setProperty("--ui-card-color", appearance.value.panelColor ?? "");
  root.style.setProperty("--ui-border-opacity", `${appearance.value.borderOpacity}%`);
  root.style.setProperty("--ui-border-color", appearance.value.borderColor ?? "");
  root.style.setProperty("--ink", appearance.value.textColor ?? "");
  root.style.setProperty("--muted", appearance.value.mutedColor ?? "");
  root.style.setProperty("--ui-font-scale", String(appearance.value.fontScale / 100));
  root.style.setProperty("--ui-zoom", String(appearance.value.zoom / 100));
});
</script>

<template>
  <n-config-provider :theme="dark ? darkTheme : null" :theme-overrides="overrides" :locale="english ? enUS : zhCN" :date-locale="english ? dateEnUS : dateZhCN" class="app-root">
    <n-message-provider>
      <n-dialog-provider>
        <MainWindow />
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>
