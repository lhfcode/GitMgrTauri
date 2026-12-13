use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct UiPreferences {
    pub language: Language,
    pub startup_page: StartupPage,
    pub start_hidden: bool,
    pub close_to_tray: KeepRunning,
    pub appearance: Appearance,
    pub shortcuts: Shortcuts,
    pub motion: Motion,
    pub library_view: LibraryView,
    pub git_command_favorites: Vec<String>,
    pub project_list_width: u16,
}

impl Default for UiPreferences {
    fn default() -> Self {
        Self {
            language: Language::default(),
            startup_page: StartupPage::default(),
            start_hidden: false,
            close_to_tray: KeepRunning::default(),
            appearance: Appearance::default(),
            shortcuts: Shortcuts::default(),
            motion: Motion::default(),
            library_view: LibraryView::default(),
            git_command_favorites: Vec::new(),
            project_list_width: 288,
        }
    }
}

macro_rules! choices {
    ($name:ident, $first:ident $(, $choice:ident)+) => {
        #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
        #[serde(rename_all = "kebab-case")]
        pub enum $name { #[default] $first, $($choice),+ }
    };
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LibraryView {
    LargeIcons,
    MediumIcons,
    SmallIcons,
    Details,
    Tiles,
    #[default]
    #[serde(other)]
    List,
}

choices!(Language, Zh, En, System);
choices!(StartupPage, Home, Studio, Acquire);
choices!(KeepRunning, Tray, Quit);
choices!(Theme, System, Light, Dark);
choices!(Accent, Jade, Blue, Orange, Violet, Rose, Arctic, Gray);
choices!(Texture, Plain, Mist, Grid);
choices!(Tint, Neutral, Cool, Warm, Accent);
choices!(Font, System, Yahei, Mono);
choices!(Motion, System, Full, Reduced, Off);
choices!(PaletteKey, P, K, Off);
choices!(SettingsKey, Comma, Period, Off);
choices!(NavigationKey, Numbers, Off);
choices!(RefreshKey, ShiftR, ShiftU, Off);

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Shortcuts {
    pub palette: PaletteKey,
    pub settings: SettingsKey,
    pub navigation: NavigationKey,
    pub refresh: RefreshKey,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Appearance {
    pub theme: Theme,
    pub accent: Accent,
    pub texture: Texture,
    pub tint: Tint,
    pub font: Font,
    pub zoom: u16,
    pub compact_nav: bool,
    pub sidebar_width: u16,
    pub page_opacity: u16,
    pub panel_opacity: u16,
    pub control_opacity: u16,
    pub panel_color: Option<String>,
    pub border_opacity: u16,
    pub border_color: Option<String>,
    pub font_scale: u16,
    pub text_color: Option<String>,
    pub muted_color: Option<String>,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            theme: Theme::default(),
            accent: Accent::default(),
            texture: Texture::default(),
            tint: Tint::default(),
            font: Font::default(),
            zoom: 100,
            compact_nav: false,
            sidebar_width: 208,
            page_opacity: 90,
            panel_opacity: 100,
            control_opacity: 100,
            panel_color: None,
            border_opacity: 100,
            border_color: None,
            font_scale: 100,
            text_color: None,
            muted_color: None,
        }
    }
}

const MAX_IMAGE_BYTES: u64 = 8 * 1024 * 1024;

fn wallpaper_path() -> PathBuf {
    crate::paths::data_root().join("wallpaper.image")
}

fn read_raster(file: File) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    file.take(MAX_IMAGE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("无法读取背景图片：{e}"))?;
    validate_raster(&bytes)?;
    Ok(bytes)
}

fn validate_raster(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err("背景图片不能超过 8 MiB".into());
    }
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        && !bytes.starts_with(b"\xff\xd8\xff")
        && !(bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"))
    {
        return Err("背景图片必须是 PNG、JPEG 或 WebP".into());
    }
    Ok(())
}

fn install_wallpaper(bytes: &[u8], dest: &Path) -> Result<(), String> {
    validate_raster(bytes)?;
    let parent = dest.parent().ok_or("背景图片目录无效")?;
    let write = || -> io::Result<()> {
        fs::create_dir_all(parent)?;
        let mut file = tempfile::NamedTempFile::new_in(parent)?;
        file.write_all(bytes)?;
        file.as_file().sync_all()?;
        file.persist(dest)?;
        Ok(())
    };
    write().map_err(|e| format!("无法保存背景图片：{e}"))
}

#[tauri::command]
pub fn save_wallpaper(request: Request<'_>) -> Result<(), String> {
    let dest = wallpaper_path();
    match request.body() {
        InvokeBody::Raw(bytes) => install_wallpaper(bytes, &dest),
        // Tauri serializes nested ArrayBuffers as numeric arrays in its postMessage fallback.
        InvokeBody::Json(value) => {
            let bytes = value.as_array().ok_or("背景图片数据格式无效")?;
            if bytes.len() as u64 > MAX_IMAGE_BYTES {
                return Err("背景图片不能超过 8 MiB".into());
            }
            let bytes = bytes
                .iter()
                .map(|v| {
                    v.as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or("背景图片数据格式无效")
                })
                .collect::<Result<Vec<_>, _>>()?;
            install_wallpaper(&bytes, &dest)
        }
    }
}

#[tauri::command]
pub async fn load_wallpaper() -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(|| match File::open(wallpaper_path()) {
        Ok(file) => read_raster(file).map(Response::new),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Response::new(Vec::<u8>::new())),
        Err(e) => Err(format!("无法打开背景图片：{e}")),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn remove_wallpaper() -> Result<(), String> {
    match fs::remove_file(wallpaper_path()) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("无法移除背景图片：{e}")),
    }
}

#[tauri::command]
pub fn open_data_directory(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_path(crate::paths::data_root().to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_config_keeps_legacy_close_behavior_and_gets_appearance_defaults() {
        let s: crate::models::Settings =
            serde_json::from_str(r#"{"scan_depth":4,"auto_refresh_secs":30}"#).unwrap();
        assert_eq!(s.scan_depth, 4);
        assert_eq!(s.ui.close_to_tray, KeepRunning::Tray);
        assert_eq!(s.ui.appearance.zoom, 100);
        assert_eq!(s.ui.appearance.page_opacity, 90);
        assert_eq!(s.ui.appearance.panel_opacity, 100);
        assert_eq!(s.ui.appearance.control_opacity, 100);
        assert_eq!(s.ui.appearance.font_scale, 100);
        assert_eq!(s.ui.appearance.panel_color, None);
        assert_eq!(s.ui.appearance.border_opacity, 100);
        assert_eq!(s.ui.appearance.border_color, None);
        assert_eq!(s.ui.appearance.text_color, None);
        assert_eq!(s.ui.appearance.muted_color, None);
        assert_eq!(s.ui.appearance.theme, Theme::System);
        assert_eq!(s.ui.language, Language::Zh);
        assert_eq!(s.ui.library_view, LibraryView::List);
        assert!(s.ui.git_command_favorites.is_empty());
    }

    #[test]
    fn appearance_tuning_round_trips_through_settings_serialization() {
        let raw = serde_json::json!({
            "pageOpacity": 25, "panelOpacity": 55, "controlOpacity": 60, "panelColor": "#181c24",
            "borderOpacity": 40, "borderColor": "#c0d6ee",
            "fontScale": 120, "textColor": "#ffffff", "mutedColor": "#d0d6de"
        });
        let appearance: Appearance = serde_json::from_value(raw.clone()).unwrap();
        let saved = serde_json::to_value(appearance).unwrap();
        for (field, value) in raw.as_object().unwrap() {
            assert_eq!(&saved[field], value);
        }
    }

    #[test]
    fn new_settings_round_trip_and_partial_preferences_have_defaults() {
        let prefs: UiPreferences = serde_json::from_str(r#"{"language":"en","startupPage":"acquire","startHidden":true,"closeToTray":"quit","appearance":{"theme":"dark","zoom":115},"shortcuts":{"refresh":"shift-u"}}"#).unwrap();
        let prefs: UiPreferences =
            serde_json::from_value(serde_json::to_value(prefs).unwrap()).unwrap();
        assert_eq!(prefs.language, Language::En);
        assert!(prefs.start_hidden);
        assert_eq!(prefs.close_to_tray, KeepRunning::Quit);
        assert_eq!(prefs.startup_page, StartupPage::Acquire);
        assert_eq!(prefs.appearance.theme, Theme::Dark);
        assert_eq!(prefs.appearance.zoom, 115);
        assert_eq!(prefs.appearance.font, Font::System);
        assert_eq!(prefs.shortcuts.refresh, RefreshKey::ShiftU);
    }

    #[test]
    fn sidebar_width_defaults_for_existing_settings_and_round_trips() {
        let legacy: UiPreferences =
            serde_json::from_str(r#"{"appearance":{"compactNav":true}}"#).unwrap();
        assert_eq!(legacy.appearance.sidebar_width, 208);
        assert!(legacy.appearance.compact_nav);

        let custom: UiPreferences =
            serde_json::from_str(r#"{"appearance":{"sidebarWidth":312}}"#).unwrap();
        assert_eq!(custom.appearance.sidebar_width, 312);
        assert_eq!(
            serde_json::to_value(custom).unwrap()["appearance"]["sidebarWidth"],
            312
        );
    }

    #[test]
    fn project_list_width_defaults_for_existing_settings_and_round_trips_independently() {
        assert_eq!(UiPreferences::default().project_list_width, 288);
        let legacy: UiPreferences =
            serde_json::from_str(r#"{"appearance":{"sidebarWidth":260}}"#).unwrap();
        assert_eq!(legacy.project_list_width, 288);

        let custom: UiPreferences =
            serde_json::from_str(r#"{"projectListWidth":350,"appearance":{"sidebarWidth":260}}"#)
                .unwrap();
        let saved = serde_json::to_value(custom).unwrap();
        assert_eq!(saved["projectListWidth"], 350);
        assert_eq!(saved["appearance"]["sidebarWidth"], 260);
    }

    #[test]
    fn library_view_round_trips_all_modes_and_unknown_modes_keep_other_preferences() {
        for (value, view) in [
            ("large-icons", LibraryView::LargeIcons),
            ("medium-icons", LibraryView::MediumIcons),
            ("small-icons", LibraryView::SmallIcons),
            ("list", LibraryView::List),
            ("details", LibraryView::Details),
            ("tiles", LibraryView::Tiles),
        ] {
            let prefs: UiPreferences =
                serde_json::from_value(serde_json::json!({"libraryView": value})).unwrap();
            assert_eq!(prefs.library_view, view);
            assert_eq!(serde_json::to_value(prefs).unwrap()["libraryView"], value);
        }
        let prefs: UiPreferences =
            serde_json::from_str(r#"{"libraryView":"future-view","language":"en"}"#).unwrap();
        assert_eq!(prefs.library_view, LibraryView::List);
        assert_eq!(prefs.language, Language::En);
    }

    #[test]
    fn git_command_favorites_round_trip_through_preferences() {
        let input = serde_json::json!({"gitCommandFavorites": ["fetch", "rev-parse"]});
        let prefs: UiPreferences = serde_json::from_value(input.clone()).unwrap();
        assert_eq!(prefs.git_command_favorites, ["fetch", "rev-parse"]);
        let saved = serde_json::to_value(prefs).unwrap();
        assert_eq!(saved["gitCommandFavorites"], input["gitCommandFavorites"]);
    }

    #[test]
    fn only_bounded_raster_images_replace_the_wallpaper() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("wallpaper.image");
        let source = dir.path().join("example");
        let png = b"\x89PNG\r\n\x1a\n test data";
        install_wallpaper(png, &dest).unwrap();
        assert!(install_wallpaper(b"<svg/>", &dest).is_err());
        let large = File::create(&source).unwrap();
        large.set_len(MAX_IMAGE_BYTES + 1).unwrap();
        drop(large);
        assert!(read_raster(File::open(&source).unwrap()).is_err());
        assert_eq!(fs::read(dest).unwrap(), png);
    }
}
