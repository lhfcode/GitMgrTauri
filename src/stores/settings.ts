import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { api, type AppSettings } from "../api";
import { effectiveLanguage, normalizeUi, type AppearanceTuning } from "../preferences";
import { describeWallpaperError, prepareWallpaper, readWallpaperFile, releaseWallpaper, unpackWallpaper } from "../wallpaper";

const defaults = (): AppSettings => ({
  svn_path: null,
  vscode_path: null,
  scan_depth: 3,
  auto_refresh_secs: 0,
  auto_check_update: true,
  auto_update_interval_mins: 0,
  ui: normalizeUi(),
});

export const useSettingsStore = defineStore("settings", () => {
  const settings = ref<AppSettings>(defaults());
  const loaded = ref(false);
  const appearancePreview = ref<Partial<AppearanceTuning>>({});
  const activeAppearance = computed(() => ({ ...settings.value.ui.appearance, ...appearancePreview.value }));
  const language = computed(() => effectiveLanguage(settings.value.ui.language, navigator.language));
  const wallpaper = ref("");
  const wallpaperError = ref("");
  let queued = Promise.resolve();

  async function load() {
    const disk = await api.loadSettings();
    settings.value = { ...defaults(), ...disk, ui: normalizeUi(disk.ui) };
    loaded.value = true;
  }

  function change(edit: (current: AppSettings) => void) {
    const operation = queued.then(async () => {
      if (!loaded.value) throw new Error("设置尚未加载，不能保存");
      // Capture the latest committed snapshot at execution time, not at input time.
      const current: AppSettings = JSON.parse(JSON.stringify(settings.value));
      edit(current);
      await api.saveSettings(current);
      settings.value = current;
    });
    queued = operation.catch(() => {});
    return operation;
  }

  let wallpaperQueue: Promise<unknown> = Promise.resolve();
  function runWallpaperTask<T>(task: () => Promise<T>) {
    const operation = wallpaperQueue.then(task);
    wallpaperQueue = operation.catch(() => {});
    return operation;
  }

  function replaceWallpaper(url: string) {
    releaseWallpaper(wallpaper.value);
    wallpaper.value = url;
  }

  function loadWallpaper() {
    return runWallpaperTask(async () => {
      wallpaperError.value = "";
      try {
        const buffer = unpackWallpaper(await api.loadWallpaper());
        replaceWallpaper(buffer.byteLength ? await prepareWallpaper(buffer) : "");
      } catch (e) {
        wallpaperError.value = describeWallpaperError(e, language.value === "en");
      }
    });
  }

  function importWallpaper(file: File) {
    return runWallpaperTask(async () => {
      const buffer = await readWallpaperFile(file);
      const next = await prepareWallpaper(buffer);
      // Keep the previously saved image if the new file cannot be displayed or written.
      try { await api.saveWallpaper(buffer); }
      catch (e) { releaseWallpaper(next); throw e; }
      replaceWallpaper(next);
      wallpaperError.value = "";
    });
  }

  function removeWallpaper() {
    return runWallpaperTask(async () => {
      await api.removeWallpaper();
      replaceWallpaper("");
      wallpaperError.value = "";
    });
  }

  return { settings, loaded, appearancePreview, activeAppearance, language, change, load, wallpaper, wallpaperError, loadWallpaper, importWallpaper, removeWallpaper };
});
