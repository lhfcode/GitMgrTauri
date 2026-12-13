type StartupPage = "home" | "studio" | "acquire";
export type Section = StartupPage | "git-commands" | "settings";
export type SettingsCategory = "general" | "appearance" | "motion" | "shortcuts" | "about";
export type AppearanceTuning = {
  pageOpacity: number;
  panelOpacity: number;
  controlOpacity: number;
  panelColor: string | null;
  borderOpacity: number;
  borderColor: string | null;
  fontScale: number;
  textColor: string | null;
  mutedColor: string | null;
};
export type Appearance = AppearanceTuning & {
  theme: "system" | "light" | "dark";
  accent: "jade" | "blue" | "orange" | "violet" | "rose" | "arctic" | "gray";
  texture: "plain" | "mist" | "grid";
  tint: "neutral" | "cool" | "warm" | "accent";
  font: "system" | "yahei" | "mono";
  zoom: number;
  compactNav: boolean;
  sidebarWidth: number;
};
export type Shortcuts = {
  palette: "p" | "k" | "off";
  settings: "comma" | "period" | "off";
  navigation: "numbers" | "off";
  refresh: "shift-r" | "shift-u" | "off";
};
export const LIBRARY_VIEWS = ["large-icons", "medium-icons", "small-icons", "list", "details", "tiles"] as const;
export type LibraryView = typeof LIBRARY_VIEWS[number];
export const DEFAULT_LIBRARY_VIEW: LibraryView = "list";

export function isLibraryView(value: unknown): value is LibraryView {
  return LIBRARY_VIEWS.some(view => view === value);
}

export type UiPreferences = {
  libraryView: LibraryView;
  gitCommandFavorites: string[];
  projectListWidth: number;
  language: "zh" | "en" | "system";
  startupPage: StartupPage;
  startHidden: boolean;
  closeToTray: "tray" | "quit";
  appearance: Appearance;
  motion: "system" | "full" | "reduced" | "off";
  shortcuts: Shortcuts;
};

export type PaneWidthLimits = { min: number; max: number; initial: number };
export const SIDEBAR_WIDTH: PaneWidthLimits = { min: 180, max: 420, initial: 208 };
export const PROJECT_LIST_WIDTH: PaneWidthLimits = { min: 220, max: 520, initial: 288 };

export function normalizePaneWidth(width: unknown, limits: PaneWidthLimits): number {
  return typeof width === "number" && Number.isFinite(width)
    ? Math.min(limits.max, Math.max(limits.min, Math.round(width)))
    : limits.initial;
}

const DEFAULT_TUNING: AppearanceTuning = {
  pageOpacity: 90, panelOpacity: 100, controlOpacity: 100, panelColor: null,
  borderOpacity: 100, borderColor: null,
  fontScale: 100, textColor: null, mutedColor: null,
};
export const APPEARANCE_PRESETS = [
  { id: "default", label: ["默认", "Default"], values: DEFAULT_TUNING },
  { id: "balanced", label: ["轻透", "Soft glass"], values: { ...DEFAULT_TUNING, pageOpacity: 55, panelOpacity: 80, controlOpacity: 85, borderOpacity: 70 } },
  { id: "immersive", label: ["沉浸", "Immersive"], values: { ...DEFAULT_TUNING, pageOpacity: 25, panelOpacity: 55, controlOpacity: 60, borderOpacity: 40 } },
  { id: "reading", label: ["清晰阅读", "Easy reading"], values: { ...DEFAULT_TUNING, pageOpacity: 94, fontScale: 120 } },
] as const;
export const TEXT_SCALE_LIMITS = { min: 85, max: 135 } as const;
export const APPEARANCE_COLOR_DEFAULTS = {
  light: { panelColor: "#ffffff", borderColor: "#e0e4e9", textColor: "#1d242d", mutedColor: "#596573" },
  dark: { panelColor: "#25282f", borderColor: "#343943", textColor: "#e6e9ef", mutedColor: "#a8b2c1" },
} as const;

export function isAppearancePreset(appearance: AppearanceTuning, preset: AppearanceTuning): boolean {
  return (Object.keys(DEFAULT_TUNING) as (keyof AppearanceTuning)[]).every(key => appearance[key] === preset[key]);
}

export const DEFAULT_APPEARANCE: Appearance = {
  ...DEFAULT_TUNING,
  theme: "system", accent: "jade", texture: "plain", tint: "neutral",
  font: "system", zoom: 100, compactNav: false, sidebarWidth: SIDEBAR_WIDTH.initial,
};
export const DEFAULT_SHORTCUTS: Shortcuts = {
  palette: "p", settings: "comma", navigation: "numbers", refresh: "shift-r",
};
export const ZOOM_LEVELS = [85, 90, 100, 110, 115, 125, 135] as const;

function percent(value: unknown, fallback: number, min = 0, max = 100) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

function hexColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

export function normalizeUi(ui?: Partial<UiPreferences>): UiPreferences {
  const next: UiPreferences = {
    language: "zh", startupPage: "home", startHidden: false, closeToTray: "tray",
    motion: "system", ...ui,
    libraryView: isLibraryView(ui?.libraryView) ? ui.libraryView : DEFAULT_LIBRARY_VIEW,
    gitCommandFavorites: Array.isArray(ui?.gitCommandFavorites)
      ? [...new Set(ui.gitCommandFavorites.filter(name => typeof name === "string" && name.length > 0))]
      : [],
    projectListWidth: normalizePaneWidth(ui?.projectListWidth, PROJECT_LIST_WIDTH),
    appearance: { ...DEFAULT_APPEARANCE, ...ui?.appearance },
    shortcuts: { ...DEFAULT_SHORTCUTS, ...ui?.shortcuts },
  };
  const look = next.appearance;
  look.pageOpacity = percent(look.pageOpacity, DEFAULT_TUNING.pageOpacity);
  look.panelOpacity = percent(look.panelOpacity, DEFAULT_TUNING.panelOpacity);
  look.controlOpacity = percent(look.controlOpacity, DEFAULT_TUNING.controlOpacity);
  look.borderOpacity = percent(look.borderOpacity, DEFAULT_TUNING.borderOpacity);
  look.fontScale = percent(look.fontScale, DEFAULT_TUNING.fontScale, TEXT_SCALE_LIMITS.min, TEXT_SCALE_LIMITS.max);
  look.panelColor = hexColor(look.panelColor);
  look.borderColor = hexColor(look.borderColor);
  look.textColor = hexColor(look.textColor);
  look.mutedColor = hexColor(look.mutedColor);
  next.appearance.sidebarWidth = normalizePaneWidth(next.appearance.sidebarWidth, SIDEBAR_WIDTH);
  if (!ZOOM_LEVELS.some(level => level === next.appearance.zoom)) {
    next.appearance.zoom = DEFAULT_APPEARANCE.zoom;
  }
  return next;
}

export type ShortcutAction = Section | "palette" | "refresh";
export function shortcutAction(keys: Shortcuts, e: Pick<KeyboardEvent,
  "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "code" | "repeat" | "isComposing" | "defaultPrevented">): ShortcutAction | undefined {
  if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || !(e.ctrlKey || e.metaKey)) return;
  if (e.shiftKey) {
    if (keys.refresh === "shift-r" && e.code === "KeyR" || keys.refresh === "shift-u" && e.code === "KeyU") return "refresh";
    return;
  }
  if (keys.palette === "p" && (e.code === "KeyP" || e.code === "KeyK") || keys.palette === "k" && e.code === "KeyK") return "palette";
  if (keys.settings === "comma" && e.code === "Comma" || keys.settings === "period" && e.code === "Period") return "settings";
  if (keys.navigation === "numbers") {
    if (e.code === "Digit1") return "home";
    if (e.code === "Digit2") return "studio";
    if (e.code === "Digit3") return "acquire";
  }
}

export function paletteHint(keys: Shortcuts) {
  return keys.palette === "off" ? "" : keys.palette === "p" ? "Ctrl+P" : "Ctrl+K";
}

export function effectiveLanguage(language: UiPreferences["language"], browserLanguage: string): "zh" | "en" {
  return language === "system" ? (browserLanguage.toLowerCase().startsWith("zh") ? "zh" : "en") : language;
}
