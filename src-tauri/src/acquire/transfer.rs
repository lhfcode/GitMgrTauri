use super::*;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::Read,
};
pub(super) fn git(n: &Network, mirror: bool) -> Command {
    let mut c = n.command("git");
    c.env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .args([
            "-c",
            "http.lowSpeedLimit=1024",
            "-c",
            "http.lowSpeedTime=20",
            "-c",
            "protocol.allow=never",
            "-c",
            "protocol.https.allow=always",
        ]);
    if n.git_ssh {
        c.args([
            "-c",
            "protocol.ssh.allow=always",
            "-c",
            "core.sshCommand=ssh -o BatchMode=yes -o ConnectTimeout=8 -o StrictHostKeyChecking=yes",
        ]);
    }
    if mirror && !n.git_ssh {
        c.env("GIT_CONFIG_NOSYSTEM", "1")
            .env(
                "GIT_CONFIG_GLOBAL",
                if cfg!(windows) { "NUL" } else { "/dev/null" },
            )
            .args(["-c", "credential.helper=", "-c", "http.extraHeader="]);
    }
    c
}
pub(super) fn clone_command(n: &Network, mirror: bool, depth: u32, single_branch: bool) -> Command {
    let mut c = git(n, mirror);
    c.arg("clone");
    if depth > 0 {
        c.args(["--depth", &depth.to_string()]);
    }
    if single_branch {
        c.arg("--single-branch");
    }
    c
}
fn receipt(p: &Path, msg: &str) -> Receipt {
    Receipt {
        path: p.to_string_lossy().into_owned(),
        detail: msg.into(),
        partial: false,
    }
}
pub(super) async fn clone_repo(
    j: &Job<'_>,
    n: &Network,
    dir: &Path,
    repo: &str,
    depth: u32,
    complete: bool,
    single_branch: bool,
) -> R<Receipt> {
    let repo = slug(repo)?;
    let dest = dir.join(repo.split('/').next_back().unwrap());
    if dest.try_exists().map_err(io)? {
        return Err("目标已存在；请选择其他目录，或用「补历史」处理已有浅仓库".into());
    }
    let origin = n.git_origin(&repo);
    let mut errors = vec![];
    for (line, url) in n.git_routes(&repo)? {
        j.check()?;
        let temp = tempfile::Builder::new()
            .prefix(".gitmgr-clone-")
            .tempdir_in(dir)
            .map_err(io)?;
        let stage = temp.path().join("repo");
        let mut c = clone_command(n, line != "官方", depth, single_branch);
        c.args(["--", &url]).arg(&stage);
        match j.exec(c, 7200, &format!("克隆 · {line}"), None).await {
            Ok(_) => {
                let mut c = git(n, false);
                c.current_dir(&stage)
                    .args(["remote", "set-url", "origin", &origin]);
                j.exec(c, 10, "恢复官方 origin", None).await?;
                if dest.try_exists().map_err(io)? {
                    return Err("目标目录已被占用".into());
                }
                fs::rename(&stage, &dest).map_err(io)?;
                if complete && depth > 0 {
                    if let Err(e) = deepen(j, n, &dest, &repo, 0).await {
                        let mut r = receipt(
                            &dest,
                            &format!("浅克隆已保存，但补历史未完成：{e}。可选此目录重试补历史。"),
                        );
                        r.partial = true;
                        return Ok(r);
                    }
                }
                return Ok(receipt(
                    &dest,
                    &format!("克隆完成 · {line} · origin 指向 GitHub"),
                ));
            }
            Err(e) => errors.push(e),
        }
    }
    j.check()?;
    Err(errors.join("；"))
}
/// Commits fetched per `--deepen` step. Small steps keep each pack bounded so a
/// weak link can finish one step at a time; every successful step permanently
/// moves the shallow boundary, so a retry resumes instead of restarting.
const DEEPEN_STEP: u32 = 250;

/// Deepen in bounded steps. `depth == 0` means "fetch until complete";
/// otherwise at most `depth` additional commits are requested.
async fn deepen_steps(
    j: &Job<'_>,
    n: &Network,
    dir: &Path,
    url: &str,
    mirror: bool,
    depth: u32,
    line: &str,
) -> R<()> {
    let mut done = 0u32;
    loop {
        j.check()?;
        let mut c = git(n, false);
        c.current_dir(dir)
            .args(["rev-parse", "--is-shallow-repository"]);
        let out = j.exec(c, 10, "检查浅仓库", None).await?;
        if out.trim_ascii() != b"true" {
            return Ok(());
        }
        if depth > 0 && done >= depth {
            return Ok(());
        }
        let step = if depth == 0 {
            DEEPEN_STEP
        } else {
            DEEPEN_STEP.min(depth - done)
        };
        let mut c = git(n, mirror);
        c.current_dir(dir).args([
            "fetch",
            "--no-tags",
            "--deepen",
            &step.to_string(),
            "--",
            url,
        ]);
        j.exec(c, 1800, &format!("补历史 · {line} · 累计 {done}"), None)
            .await?;
        done = done.saturating_add(step);
        j.note(&format!("补历史 · {line} · 已取 {done} 个提交"), 0);
    }
}

pub(super) async fn deepen(
    j: &Job<'_>,
    n: &Network,
    dir: &Path,
    repo: &str,
    depth: u32,
) -> R<Receipt> {
    let repo = slug(repo)?;
    let mut c = git(n, false);
    c.current_dir(dir).args(["remote", "get-url", "origin"]);
    let remote = j.exec(c, 10, "核对 origin", None).await?;
    if !slug(String::from_utf8_lossy(&remote).trim())?.eq_ignore_ascii_case(&repo) {
        return Err("所选目录的 origin 与输入仓库不匹配".into());
    }
    let mut c = git(n, false);
    c.current_dir(dir)
        .args(["rev-parse", "--is-shallow-repository"]);
    if j.exec(c, 10, "检查浅仓库", None).await?.trim_ascii() != b"true" {
        return Ok(receipt(dir, "已是完整仓库，无需补历史"));
    }
    let mut errors = vec![];
    for (line, url) in n.git_routes(&repo)? {
        match deepen_steps(j, n, dir, &url, line != "官方", depth, &line).await {
            Ok(()) => return Ok(receipt(dir, "历史已更新，未切换分支或修改工作文件")),
            Err(e) => {
                j.check()?;
                errors.push(e);
            }
        }
    }
    Err(errors.join("；"))
}
fn sha_file(path: &Path, stop: &AtomicBool) -> R<String> {
    let mut h = Sha256::new();
    let mut f = File::open(path).map_err(io)?;
    let mut buf = vec![0; 256 * 1024];
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err("已取消".into());
        }
        let k = f.read(&mut buf).map_err(io)?;
        if k == 0 {
            break;
        }
        h.update(&buf[..k]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
fn digest(s: Option<&str>) -> R<Option<String>> {
    s.filter(|v| !v.is_empty())
        .map(|v| {
            let v = v.strip_prefix("sha256:").unwrap_or(v);
            if v.len() == 64 && v.bytes().all(|x| x.is_ascii_hexdigit()) {
                Ok(v.to_ascii_lowercase())
            } else {
                Err("SHA256 应为 64 位十六进制".into())
            }
        })
        .transpose()
}
fn remove_partial(path: &Path) -> R<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(io(e)),
    }
}
async fn verify(j: &Job<'_>, part: &Path, expected: Option<&str>, size: Option<u64>) -> R<String> {
    if size.is_some_and(|v| part.metadata().map(|m| m.len()).ok() != Some(v)) {
        return Err("附件长度与 Release 列表不一致".into());
    }
    j.note("计算 SHA256", part.metadata().map_or(0, |m| m.len()));
    let p = part.to_owned();
    let stop = j.stop.clone();
    let hash = tauri::async_runtime::spawn_blocking(move || sha_file(&p, &stop))
        .await
        .map_err(|e| e.to_string())??;
    if expected.is_some_and(|v| v != hash) {
        Err("SHA256 不匹配，拒绝发布文件".into())
    } else {
        Ok(hash)
    }
}
#[allow(clippy::too_many_arguments)]
pub(super) async fn download(
    j: &Job<'_>,
    n: &Network,
    dir: &Path,
    name: &str,
    source: &str,
    expected: Option<&str>,
    size: Option<u64>,
    parallel: bool,
) -> R<Receipt> {
    let dest = dir.join(filename(name)?);
    if dest.try_exists().map_err(io)? {
        return Err("同名文件已存在，不覆盖".into());
    }
    let url = asset_url(source)?;
    let expected = digest(expected)?;
    let mut errors = vec![];
    // Only resume when the final byte sequence can be independently checked against the requested hash.
    let fresh = tempfile::Builder::new()
        .prefix(".gitmgr-transfer-")
        .tempdir_in(dir)
        .map_err(io)?;
    let persistent = dir.join(format!(
        ".gitmgr-{}-{}",
        expected.as_deref().unwrap_or("unused"),
        if parallel { "multi" } else { "single" }
    ));
    let work = if expected.is_some() {
        if !persistent.exists() {
            fs::create_dir(&persistent).map_err(io)?;
        }
        if !fs::symlink_metadata(&persistent).map_err(io)?.is_dir() {
            return Err("无效的续传目录".into());
        }
        &persistent
    } else {
        fresh.path()
    };
    for leaf in ["lock", "payload"] {
        if let Ok(meta) = fs::symlink_metadata(work.join(leaf)) {
            if !meta.is_file() {
                return Err("续传位置不是普通文件".into());
            }
        }
    }
    let lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(work.join("lock"))
        .map_err(io)?;
    lock.try_lock().map_err(|_| "相同下载正在其他进程中运行")?;
    let part = work.join("payload");
    for (line, link) in n.routes(url.as_str())? {
        for pass in 0..2 {
            j.check()?;
            let existing = part.metadata().map_or(0, |m| m.len());
            let label = format!("下载 · {line}{}", if pass == 1 { " · 重试" } else { "" });
            let mut fetched = existing > 0 && size == Some(existing) && expected.is_some();
            if !fetched && parallel && pass == 0 && existing == 0 && expected.is_some() {
                if let Some(size) = size.filter(|s| *s >= 8 * 1024 * 1024) {
                    match segments::fetch(j, n, work, &link, size, &line).await {
                        Ok(()) => fetched = true,
                        Err(e) => {
                            j.check()?;
                            j.note(&format!("{e}，改为单连接"), 0);
                        }
                    }
                }
            }
            if !fetched {
                let mut c = n.curl();
                c.args(["--output"])
                    .arg(&part)
                    .args(["--write-out", "%{http_code}\n%{content_type}"]);
                if expected.is_some() && existing > 0 {
                    c.args(["--continue-at", "-"]);
                }
                c.args(["--", &link]);
                match j.exec(c, 14400, &label, Some(&part)).await {
                    Err(e) => {
                        j.check()?;
                        if existing > 0 && e.contains("Some(33)") {
                            remove_partial(&part)?;
                        }
                        errors.push(e);
                        continue;
                    }
                    Ok(info) => {
                        let reply = String::from_utf8_lossy(&info);
                        if !reply.starts_with('2')
                            || reply.to_ascii_lowercase().contains("text/html")
                                && !name.to_ascii_lowercase().ends_with(".html")
                        {
                            errors.push(format!("{line}：响应不是附件"));
                            remove_partial(&part)?;
                            break;
                        }
                    }
                }
            }
            match verify(j, &part, expected.as_deref(), size).await {
                Ok(hash) => {
                    j.check()?;
                    let tmp = tempfile::TempPath::try_from_path(&part).map_err(io)?;
                    if let Err(e) = tmp.persist_noclobber(&dest) {
                        let reason = e.error.to_string();
                        let _ = e.path.keep();
                        return Err(format!("无法发布附件，不覆盖已有文件：{reason}"));
                    }
                    segments::clear(work);
                    drop(lock);
                    if expected.is_some() {
                        let _ = fs::remove_file(work.join("lock"));
                        let _ = fs::remove_dir(work);
                    }
                    return Ok(receipt(
                        &dest,
                        &format!(
                            "{line} · SHA256{}：{hash}",
                            if expected.is_some() {
                                " 已比对"
                            } else {
                                " 仅计算，未比对"
                            }
                        ),
                    ));
                }
                Err(e) => {
                    j.check()?;
                    errors.push(e);
                    remove_partial(&part)?;
                    segments::clear(work);
                }
            }
        }
    }
    Err(errors.join("；"))
}
