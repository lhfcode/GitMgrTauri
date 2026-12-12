use super::*;
use crate::store::{read_json, write_json};
use std::sync::Mutex;
#[derive(Serialize, Deserialize, Clone)]
pub struct Entry {
    pub id: String,
    pub time: String,
    pub title: String,
    pub directory: String,
    pub status: String,
    pub detail: String,
    pub path: String,
    pub request: Option<Request>,
}
static LOCK: Mutex<()> = Mutex::new(());
fn path() -> PathBuf {
    crate::paths::data_root().join("transfers.json")
}
#[tauri::command]
pub fn transfer_history() -> R<Vec<Entry>> {
    read_json(&path(), |v| v.is_array())
}
#[tauri::command]
pub fn save_transfer(mut entry: Entry) -> R<()> {
    let _guard = LOCK.lock().unwrap();
    let mut rows = transfer_history()?;
    if let Some(Request::File { url, .. }) = &entry.request {
        if asset_url(url).is_err() || url.contains('?') {
            entry.request = None;
        }
    }
    rows.retain(|r| r.id != entry.id);
    rows.insert(0, entry);
    write_json(&path(), &rows, || Ok(()))
}
#[tauri::command]
pub fn delete_transfer(id: String) -> R<()> {
    let _guard = LOCK.lock().unwrap();
    let mut rows = transfer_history()?;
    rows.retain(|r| r.id != id);
    write_json(&path(), &rows, || Ok(()))
}
fn cell(s: &str) -> String {
    let prefix = if s.trim_start().starts_with(['=', '+', '-', '@']) || s.starts_with(['\r', '\t'])
    {
        "'"
    } else {
        ""
    };
    format!("\"{prefix}{}\"", s.replace('"', "\"\""))
}
#[tauri::command]
pub async fn export_transfers(csv: bool) -> R<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        let rows = transfer_history()?;
        let (ext, bytes) = if csv {
            let mut text = String::from("\u{feff}时间,任务,状态,路径,详情\r\n");
            for r in rows {
                let fields = [r.time, r.title, r.status, r.path, r.detail];
                text.push_str(&fields.iter().map(|s| cell(s)).collect::<Vec<_>>().join(","));
                text.push_str("\r\n");
            }
            ("csv", text.into_bytes())
        } else {
            (
                "json",
                serde_json::to_vec_pretty(&rows).map_err(|e| e.to_string())?,
            )
        };
        if let Some(path) = rfd::FileDialog::new()
            .add_filter(ext, &[ext])
            .set_file_name(format!("gitmgr-transfers.{ext}"))
            .save_file()
        {
            std::fs::write(path, bytes).map_err(io)?;
            Ok(true)
        } else {
            Ok(false)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn open_transfer_folder(app: tauri::AppHandle, id: String) -> R<()> {
    use tauri_plugin_opener::OpenerExt;
    let rows = transfer_history()?;
    let entry = rows.iter().find(|r| r.id == id).ok_or("未找到任务")?;
    let p = if entry.path.is_empty() {
        Path::new(&entry.directory)
    } else {
        Path::new(&entry.path)
    };
    let dir = if p.is_file() {
        p.parent().ok_or("文件没有上级目录")?
    } else {
        p
    };
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("本地目录不存在".into());
    }
    app.opener()
        .open_path(dir.to_string_lossy().as_ref(), None::<&str>)
        .map_err(|e| e.to_string())
}
