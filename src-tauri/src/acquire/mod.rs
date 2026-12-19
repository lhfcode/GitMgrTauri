pub mod history;
mod incremental;
mod network;
mod release_page;
mod segments;
mod transfer;
use network::*;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, State};
use tokio::process::Command;
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Arc<AtomicBool>>>);
struct Job<'a> {
    app: Option<tauri::AppHandle>,
    id: String,
    stop: Arc<AtomicBool>,
    jobs: &'a Jobs,
}
impl Drop for Job<'_> {
    fn drop(&mut self) {
        self.jobs.0.lock().unwrap().remove(&self.id);
    }
}
impl Jobs {
    fn begin(&self, id: String, app: tauri::AppHandle) -> R<Job<'_>> {
        let mut jobs = self.0.lock().unwrap();
        if !jobs.is_empty() {
            return Err("另一获取任务正在运行".into());
        }
        let stop = Arc::new(AtomicBool::new(false));
        jobs.insert(id.clone(), stop.clone());
        Ok(Job {
            app: Some(app),
            id,
            stop,
            jobs: self,
        })
    }
}
#[derive(Clone, Serialize)]
struct Progress<'a> {
    id: &'a str,
    message: &'a str,
    bytes: u64,
}
impl Job<'_> {
    fn check(&self) -> R<()> {
        if self.stop.load(Ordering::Relaxed) {
            Err("已取消".into())
        } else {
            Ok(())
        }
    }
    fn note(&self, message: &str, bytes: u64) {
        if let Some(app) = &self.app {
            let _ = app.emit(
                "acquire-progress",
                Progress {
                    id: &self.id,
                    message,
                    bytes,
                },
            );
        }
    }
    async fn exec(&self, cmd: Command, secs: u64, label: &str, file: Option<&Path>) -> R<Vec<u8>> {
        self.check()?;
        self.note(label, 0);
        let mut f = Box::pin(crate::proc::capture(cmd, secs, Some(8 * 1024 * 1024)));
        loop {
            tokio::select! {r=&mut f=>{let (out,cut,_)=r?;self.check()?;if !out.status.success(){let detail=String::from_utf8_lossy(&out.stderr);let line=detail.lines().last().unwrap_or("");let safe=if line.contains("://")||line.contains('?'){"请检查线路或资源权限"}else{line};return Err(format!("{label}：退出码 {:?} {safe}",out.status.code()))}if cut{return Err("服务器响应超过 8 MiB".into())}return Ok(out.stdout)}, _=tokio::time::sleep(Duration::from_millis(450))=>{self.check()?;if let Some(p)=file{self.note(label,p.metadata().map_or(0,|m|m.len()))}}}
        }
    }
}
#[tauri::command]
pub fn cancel_acquire(id: String, jobs: State<Jobs>) {
    if let Some(s) = jobs.0.lock().unwrap().get(&id) {
        s.store(true, Ordering::Relaxed)
    }
}
#[tauri::command]
pub async fn choose_directory() -> R<Option<String>> {
    tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .pick_folder()
            .map(|p| p.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())
}
#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Preferences {
    network: Network,
    directory: String,
}
fn prefs_file() -> PathBuf {
    crate::paths::data_root().join("acquisition.json")
}
fn read_prefs() -> R<Preferences> {
    crate::store::read_json(&prefs_file(), |v| v.is_object())
}
#[tauri::command]
pub fn acquisition_preferences() -> R<Preferences> {
    let mut p = read_prefs()?;
    if p.directory.is_empty() {
        p.directory = dirs::download_dir()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned()
    }
    Ok(p)
}
#[tauri::command]
pub fn save_acquisition_preferences(prefs: Preferences) -> R<()> {
    prefs.network.validate()?;
    crate::store::write_json(&prefs_file(), &prefs, || read_prefs().map(|_| ()))
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Asset {
    pub name: String,
    pub browser_download_url: String,
    pub size: Option<u64>,
    pub digest: Option<String>,
}
#[derive(Deserialize)]
struct Release {
    assets: Vec<Asset>,
}
async fn query_assets(job: &Job<'_>, network: &Network, repo: &str, tag: &str) -> R<Vec<Asset>> {
    let source = api_url(repo, tag)?;
    let prefix =
        format!("https://github.com/{}/releases/download/", slug(repo)?).to_ascii_lowercase();
    let mut errors = vec![];
    for (line, url) in network.routes(&source)? {
        let label = format!("读取 Release · {line}");
        let mut c = network.curl();
        c.args(["--max-filesize", "8388608", "--", &url]);
        let result = job
            .exec(c, 22, &label, None)
            .await
            .and_then(|bytes| {
                serde_json::from_slice::<Release>(&bytes)
                    .map_err(|_| format!("{line}：未返回 Release JSON"))
            })
            .and_then(|r| {
                if r.assets.iter().any(|a| {
                    filename(&a.name).is_err()
                        || asset_url(&a.browser_download_url).is_err()
                        || !a
                            .browser_download_url
                            .to_ascii_lowercase()
                            .starts_with(&prefix)
                }) {
                    Err(format!("{line}：附件信息无效"))
                } else {
                    Ok(r.assets)
                }
            });
        match result {
            Ok(a) => return Ok(a),
            Err(e) => errors.push(e),
        }
        job.check()?;
    }
    match release_page::fallback(job, network, repo, tag).await {
        Ok(a) => Ok(a),
        Err(e) => Err(format!(
            "{}；{}。也可粘贴 Release 附件直链。",
            errors.join("；"),
            e
        )),
    }
}
#[tauri::command]
pub async fn release_assets(
    app: tauri::AppHandle,
    jobs: State<'_, Jobs>,
    id: String,
    network: Network,
    repo: String,
    tag: String,
) -> R<Vec<Asset>> {
    query_assets(&jobs.begin(id, app)?, &network, &repo, &tag).await
}
#[tauri::command]
pub async fn probe_routes(
    app: tauri::AppHandle,
    jobs: State<'_, Jobs>,
    id: String,
    network: Network,
    repo: String,
) -> R<Vec<String>> {
    let j = jobs.begin(id, app)?;
    let mut rows = vec![];
    for (line, url) in network.git_routes(&repo)? {
        let t = Instant::now();
        let mut c = transfer::git(&network, line != "官方");
        c.args(["ls-remote", "--exit-code", "--", &url, "HEAD"]);
        let result = j.exec(c, 12, &format!("探测 Git · {line}"), None).await;
        rows.push(match result {
            Ok(_) => format!("{line} · 可读取 HEAD · {} ms", t.elapsed().as_millis()),
            Err(e) => e,
        });
        j.check()?;
    }
    Ok(rows)
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Request {
    Clone {
        repo: String,
        depth: u32,
        complete: bool,
        #[serde(default, rename = "singleBranch")]
        single_branch: bool,
    },
    Deepen {
        repo: String,
        depth: u32,
    },
    Update {
        repo: String,
    },
    File {
        name: String,
        url: String,
        digest: Option<String>,
        size: Option<u64>,
        #[serde(default)]
        parallel: bool,
        #[serde(default)]
        sidecar: bool,
    },
}
#[derive(Serialize)]
pub struct Receipt {
    path: String,
    detail: String,
    partial: bool,
}
#[tauri::command]
pub async fn acquire(
    app: tauri::AppHandle,
    jobs: State<'_, Jobs>,
    id: String,
    network: Network,
    directory: String,
    request: Request,
) -> R<Receipt> {
    let j = jobs.begin(id, app)?;
    network.validate()?;
    let dir = PathBuf::from(directory.trim());
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("请选择已存在的绝对目录".into());
    }
    match request {
        Request::Clone {
            repo,
            depth,
            complete,
            single_branch,
        } => transfer::clone_repo(&j, &network, &dir, &repo, depth, complete, single_branch).await,
        Request::Deepen { repo, depth } => transfer::deepen(&j, &network, &dir, &repo, depth).await,
        Request::Update { repo } => incremental::update(&j, &network, &dir, &repo).await,
        Request::File {
            name,
            url,
            digest,
            size,
            parallel,
            sidecar,
        } => {
            let hash = if sidecar && digest.is_none() {
                Some(published_hash(&j, &network, &url, &name).await?)
            } else {
                digest
            };
            transfer::download(
                &j,
                &network,
                &dir,
                &name,
                &url,
                hash.as_deref(),
                size,
                parallel,
            )
            .await
        }
    }
}
fn io(e: std::io::Error) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests;
// Accept a bare digest or the sha256sum entry for exactly this filename.
fn sidecar_hash(bytes: &[u8], name: &str) -> R<String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "摘要文件不是 UTF-8")?;
    for line in text.trim_start_matches('\u{feff}').lines() {
        let line = line.trim();
        let (hash, path) = line.split_once(char::is_whitespace).unwrap_or((line, ""));
        let path = path.trim_start().trim_start_matches('*');
        if (path.is_empty() || path == name)
            && hash.len() == 64
            && hash.bytes().all(|c| c.is_ascii_hexdigit())
        {
            return Ok(hash.to_ascii_lowercase());
        }
    }
    Err("发布者提供了 .sha256 文件，但未找到对应条目".into())
}
async fn published_hash(j: &Job<'_>, n: &Network, source: &str, name: &str) -> R<String> {
    let mut u = asset_url(source)?;
    if u.query().is_some() || u.host_str() != Some("github.com") {
        return Err("签名直链没有配套摘要地址".into());
    }
    let link = format!("{}.sha256", u.as_str());
    u = asset_url(&link)?;
    let mut errors = vec![];
    for (line, route) in n.routes(u.as_str())? {
        let mut c = n.curl();
        c.args(["--max-filesize", "16384", "--", &route]);
        match j
            .exec(c, 20, &format!("读取发布者 .sha256 · {line}"), None)
            .await
            .and_then(|b| sidecar_hash(&b, name))
        {
            Ok(hash) => return Ok(hash),
            Err(e) => errors.push(e),
        }
        j.check()?;
    }
    Err(errors.join("；"))
}
#[test]
fn sidecar_is_scoped_to_file() {
    let h = "1".repeat(64);
    assert_eq!(
        sidecar_hash(format!("{h} *test.bin\n").as_bytes(), "test.bin").unwrap(),
        h
    );
    assert!(sidecar_hash(format!("{h}  unrelated").as_bytes(), "test.bin").is_err());
}
