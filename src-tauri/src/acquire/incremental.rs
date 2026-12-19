//! Segmented history fetch for large repositories on slow links.
//!
//! A plain `git fetch` builds a single atomic pack: an interrupted transfer
//! loses all progress, so a very large update can never finish. This module
//! anchors the missing history at commit SHAs obtained from the GitHub API and
//! fetches one small segment at a time. Each successful segment is stored in
//! the object database immediately, and a progress ref records the last
//! completed anchor so a retry resumes instead of restarting.
use super::*;
use serde_json::Value;

/// Number of commits covered by one fetch segment.
const STEP: u32 = 250;
/// Ref pointing at the last successfully fetched anchor (the resume point).
const TIP: &str = "refs/gitmgr/incremental";
const API_SECS: u64 = 30;
const FETCH_SECS: u64 = 1800;

fn valid_sha(s: &str) -> R<String> {
    if s.len() != 40 || !s.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("仓库接口返回了无效的提交号".into());
    }
    Ok(s.to_ascii_lowercase())
}

fn valid_branch(s: &str) -> R<String> {
    if s.is_empty()
        || s.starts_with('-')
        || s.starts_with('/')
        || s.ends_with('/')
        || s.contains("..")
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-/".contains(&b))
    {
        return Err("分支名无效".into());
    }
    Ok(s.to_owned())
}

fn receipt(dir: &Path, detail: String, partial: bool) -> Receipt {
    Receipt {
        path: dir.to_string_lossy().into_owned(),
        detail,
        partial,
    }
}

/// Run a git command in `dir` and return trimmed stdout.
async fn git_out(j: &Job<'_>, n: &Network, dir: &Path, args: &[&str], label: &str, secs: u64) -> R<String> {
    let mut c = transfer::git(n, false);
    c.current_dir(dir).args(args);
    let bytes = j.exec(c, secs, label, None).await?;
    Ok(String::from_utf8_lossy(&bytes).trim().to_owned())
}

/// Confirm the checkout belongs to the requested repository.
async fn check_origin(j: &Job<'_>, n: &Network, dir: &Path, repo: &str) -> R<()> {
    let remote = git_out(j, n, dir, &["remote", "get-url", "origin"], "核对 origin", 10).await?;
    if !slug(&remote)?.eq_ignore_ascii_case(&slug(repo)?) {
        return Err("所选目录的 origin 与输入仓库不匹配".into());
    }
    Ok(())
}

/// Resolve the remote branch to fetch: upstream first, then current branch.
async fn remote_branch(j: &Job<'_>, n: &Network, dir: &Path) -> R<String> {
    let upstream = git_out(
        j, n, dir,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        "读取上游分支", 10,
    )
    .await
    .unwrap_or_default();
    let name = upstream.strip_prefix("origin/").unwrap_or(&upstream);
    let name = if name.is_empty() || name == "@{u}" {
        git_out(j, n, dir, &["symbolic-ref", "--short", "HEAD"], "读取当前分支", 10).await?
    } else {
        name.to_owned()
    };
    valid_branch(&name)
}

/// Call a public GitHub API resource through the configured routes.
async fn api(j: &Job<'_>, n: &Network, url: &str, label: &str) -> R<Vec<u8>> {
    let mut errors = vec![];
    for (line, link) in n.routes(url)? {
        let mut c = n.curl();
        c.args(["--max-filesize", "2097152", "--", &link]);
        match j.exec(c, API_SECS, &format!("{label} · {line}"), None).await {
            Ok(bytes) => return Ok(bytes),
            Err(e) => {
                j.check()?;
                errors.push(e);
            }
        }
    }
    Err(format!("{label}：{}", errors.join("；")))
}

/// How many commits `base` is behind the remote branch.
async fn behind(j: &Job<'_>, n: &Network, repo: &str, base: &str, branch: &str) -> R<u64> {
    let url = format!("https://api.github.com/repos/{repo}/compare/{base}...{branch}");
    let bytes = api(j, n, &url, "比对提交").await?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| "比对结果不是有效的 JSON")?;
    value
        .get("behind_by")
        .and_then(Value::as_u64)
        .ok_or_else(|| "比对结果缺少落后提交数".into())
}

/// Commit SHA at a 1-based position from the tip of the remote branch.
async fn anchor(j: &Job<'_>, n: &Network, repo: &str, branch: &str, page: u32) -> R<String> {
    let url = format!(
        "https://api.github.com/repos/{repo}/commits?sha={branch}&per_page=1&page={page}"
    );
    let bytes = api(j, n, &url, "读取提交锚点").await?;
    let value: Value = serde_json::from_slice(&bytes).map_err(|_| "提交列表不是有效的 JSON")?;
    let sha = value
        .get(0)
        .and_then(|v| v.get("sha"))
        .and_then(Value::as_str)
        .ok_or("提交列表为空")?;
    valid_sha(sha)
}

/// The anchor pages to walk, from closest to local HEAD towards the tip.
fn pages(behind: u64) -> Vec<u32> {
    if behind == 0 {
        return vec![];
    }
    let mut out = Vec::new();
    let mut page = behind.min(u32::MAX as u64) as u32;
    while page > STEP {
        out.push(page);
        page -= STEP;
    }
    out.push(1);
    out.dedup();
    out
}

/// Fetch one anchor through the available routes; keep successful objects on failure.
async fn fetch_sha(
    j: &Job<'_>,
    n: &Network,
    dir: &Path,
    repo: &str,
    sha: &str,
    index: usize,
    total: usize,
) -> R<()> {
    let mut errors = vec![];
    for (line, url) in n.git_routes(repo)? {
        let mut c = transfer::git(n, line != "官方");
        c.current_dir(dir)
            .args(["fetch", "--no-tags", "--", &url, sha]);
        let label = format!("分段 {index}/{total} · {line}");
        match j.exec(c, FETCH_SECS, &label, None).await {
            Ok(_) => return Ok(()),
            Err(e) => {
                j.check()?;
                errors.push(e);
            }
        }
    }
    Err(errors.join("；"))
}

/// Current resume point: the progress ref when present, otherwise HEAD.
async fn resume_base(j: &Job<'_>, n: &Network, dir: &Path) -> R<String> {
    let tip = git_out(j, n, dir, &["rev-parse", "--verify", TIP], "读取续传位置", 10)
        .await
        .unwrap_or_default();
    if !tip.is_empty() {
        return valid_sha(&tip);
    }
    let head = git_out(j, n, dir, &["rev-parse", "HEAD"], "读取当前提交", 10).await?;
    valid_sha(&head)
}

/// Fetch missing history in segments. Returns the number of segments fetched.
async fn fetch_missing(j: &Job<'_>, n: &Network, dir: &Path, repo: &str, branch: &str) -> R<usize> {
    let base = resume_base(j, n, dir).await?;
    let count = behind(j, n, repo, &base, branch).await?;
    let todo = pages(count);
    if todo.is_empty() {
        return Ok(0);
    }
    j.note(&format!("需要补齐 {count} 个提交，分为 {} 段", todo.len()), 0);
    for (i, page) in todo.iter().copied().enumerate() {
        j.check()?;
        let sha = anchor(j, n, repo, branch, page).await?;
        fetch_sha(j, n, dir, repo, &sha, i + 1, todo.len()).await?;
        // Save the completed anchor before moving on so a retry resumes here.
        git_out(j, n, dir, &["update-ref", TIP, &sha], "保存续传位置", 10).await?;
    }
    Ok(todo.len())
}

/// Run a plain fetch over the routes.
async fn plain_fetch(j: &Job<'_>, n: &Network, dir: &Path, repo: &str, branch: &str) -> R<()> {
    let mut errors = vec![];
    for (line, url) in n.git_routes(repo)? {
        let mut c = transfer::git(n, line != "官方");
        c.current_dir(dir)
            .args(["fetch", "--no-tags", "--", &url, branch]);
        match j.exec(c, FETCH_SECS, &format!("拉取 · {line}"), None).await {
            Ok(_) => return Ok(()),
            Err(e) => {
                j.check()?;
                errors.push(e);
            }
        }
    }
    Err(errors.join("；"))
}

/// Fetch the remote tip with all objects already local; this only updates refs.
async fn refresh_tip(j: &Job<'_>, n: &Network, dir: &Path, repo: &str, branch: &str) -> R<()> {
    for (line, url) in n.git_routes(repo)? {
        let mut c = transfer::git(n, line != "官方");
        c.current_dir(dir)
            .args(["fetch", "--no-tags", "--", &url, branch]);
        match j.exec(c, 600, &format!("刷新远端引用 · {line}"), None).await {
            Ok(_) => return Ok(()),
            Err(e) => {
                j.check()?;
                if line == "官方" || n.git_ssh {
                    return Err(e);
                }
            }
        }
    }
    Ok(())
}

/// Fast-forward the current branch when the checkout is clean and not ahead.
/// Returns (applied, explanation).
pub(super) async fn apply(j: &Job<'_>, n: &Network, dir: &Path) -> R<(bool, String)> {
    let head = git_out(j, n, dir, &["rev-parse", "--verify", "FETCH_HEAD"], "检查远端提交", 10)
        .await
        .unwrap_or_default();
    if head.is_empty() {
        return Ok((false, "远端引用未就绪".into()));
    }
    let status = git_out(j, n, dir, &["status", "--porcelain"], "检查工作区", 10).await?;
    if !status.is_empty() {
        return Ok((false, "工作区有未提交改动，仅拉取对象，未快进".into()));
    }
    let ahead = git_out(j, n, dir, &["rev-list", "--count", "FETCH_HEAD..HEAD"], "检查领先提交", 10).await?;
    if ahead != "0" {
        return Ok((false, "本地有领先提交，仅拉取对象，未快进".into()));
    }
    let behind = git_out(j, n, dir, &["rev-list", "--count", "HEAD..FETCH_HEAD"], "检查落后提交", 10).await?;
    if behind == "0" {
        return Ok((true, "已是最新".into()));
    }
    let mut c = transfer::git(n, false);
    c.current_dir(dir).args(["merge", "--ff-only", "FETCH_HEAD"]);
    j.exec(c, 120, "快进到最新", None).await?;
    Ok((true, format!("已快进 {behind} 个提交")))
}

/// Clear the resume ref after a completed update.
async fn clear_tip(j: &Job<'_>, n: &Network, dir: &Path) {
    let _ = git_out(j, n, dir, &["update-ref", "-d", TIP], "清理续传位置", 10).await;
}

/// Update an existing checkout, falling back to segmented fetch on failure.
pub(super) async fn update(j: &Job<'_>, n: &Network, dir: &Path, repo: &str) -> R<Receipt> {
    let repo = slug(repo)?;
    if !dir.join(".git").exists() {
        return Err("所选目录不是 Git 仓库".into());
    }
    check_origin(j, n, dir, &repo).await?;
    let branch = remote_branch(j, n, dir).await?;

    let plain_error = match plain_fetch(j, n, dir, &repo, &branch).await {
        Ok(()) => {
            j.note("普通拉取完成", 0);
            let _ = clear_tip(j, n, dir).await;
            None
        }
        Err(e) => {
            j.check()?;
            j.note("普通拉取失败，改用分段拉取", 0);
            Some(e)
        }
    };

    let segmented = if plain_error.is_none() {
        0
    } else {
        fetch_missing(j, n, dir, &repo, &branch).await?
    };
    if segmented > 0 {
        j.check()?;
        refresh_tip(j, n, dir, &repo, &branch).await?;
    }

    let (applied, detail) = apply(j, n, dir).await?;
    if applied {
        let _ = clear_tip(j, n, dir).await;
    }
    let mut message = if segmented > 0 {
        format!("分段补齐 {segmented} 段；{detail}")
    } else {
        detail
    };
    if !applied && segmented > 0 {
        message.push_str("；对象已保留，可重跑继续");
    }
    if !applied {
        if let Some(e) = plain_error {
            message = format!("{e}；{message}");
        }
    }
    Ok(receipt(dir, message, !applied))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_are_descending_cover_tip_and_are_bounded() {
        assert!(pages(0).is_empty());
        assert_eq!(pages(1), vec![1]);
        assert_eq!(pages(STEP as u64), vec![1]);
        assert_eq!(pages(STEP as u64 + 1), vec![251, 1]);
        let p = pages(7488);
        assert_eq!(p[0], 7488);
        assert_eq!(p[p.len() - 1], 1);
        assert!(p.windows(2).all(|w| w[0] > w[1]));
        assert!(p.iter().all(|&x| x > 0));
    }

    #[test]
    fn sha_and_branch_are_validated() {
        let good = "a".repeat(40);
        assert_eq!(valid_sha(&good).unwrap(), good);
        assert!(valid_sha(&good[..39]).is_err());
        assert!(valid_sha(&format!("{good}z")).is_err());
        assert_eq!(valid_branch("main").unwrap(), "main");
        assert_eq!(valid_branch("feature/a-b_2").unwrap(), "feature/a-b_2");
        for bad in ["", "-x", "a..b", "../x", "a b", "a?b", "a\\b"] {
            assert!(valid_branch(bad).is_err(), "accepted {bad:?}");
        }
    }
}
