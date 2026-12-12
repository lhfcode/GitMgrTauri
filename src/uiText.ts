import { computed } from "vue";
import { useSettingsStore } from "./stores/settings";
import type { SettingsCategory } from "./preferences";

export const CATEGORY_LABELS: Record<SettingsCategory, readonly [string, string]> = {
  general: ["常规", "General"],
  appearance: ["外观", "Appearance"],
  motion: ["动画", "Motion"],
  shortcuts: ["快捷键", "Shortcuts"],
  about: ["关于", "About"],
};

export function useUiText() {
  const store = useSettingsStore();
  const english = computed(() => store.language === "en");
  const t = (zh: string, en: string) => english.value ? en : zh;
  return { t, english };
}
