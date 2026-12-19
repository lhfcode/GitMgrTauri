use super::*;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    thread,
};
fn job(jobs: &Jobs) -> Job<'_> {
    Job {
        id: "test".into(),
        app: None,
        stop: Arc::new(AtomicBool::new(false)),
        jobs,
    }
}
fn serve(mut stream: TcpStream, data: &[u8], range_ok: bool) {
    let mut rdr = BufReader::new(&stream);
    let mut line = String::new();
    let mut range = None;
    while rdr.read_line(&mut line).unwrap_or(0) > 0 {
        let text = line.trim().to_ascii_lowercase();
        if text.starts_with("get /unavailable ") {
            let _ = stream.write_all(
                b"HTTP/1.1 503 Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            return;
        }
        if let Some(s) = text.strip_prefix("range: bytes=") {
            let (lo, hi) = s.split_once('-').unwrap();
            range = Some((
                lo.parse::<usize>().unwrap(),
                hi.parse().unwrap_or(data.len() - 1),
            ))
        }
        if text.is_empty() {
            break;
        }
        line.clear()
    }
    let (lo, hi) = if range_ok {
        range.unwrap_or((0, data.len() - 1))
    } else {
        (0, data.len() - 1)
    };
    let code = if range_ok && range.is_some() {
        "206 Partial Content"
    } else {
        "200 OK"
    };
    let body = &data[lo..=hi];
    let _=write!(stream,"HTTP/1.1 {code}\r\nContent-Length: {}\r\nContent-Range: bytes {lo}-{hi}/{}\r\nConnection: close\r\n\r\n",body.len(),data.len());
    let _ = stream.write_all(body);
}
struct Server {
    addr: String,
    stop: Arc<AtomicBool>,
    thread: Option<thread::JoinHandle<()>>,
}
impl Server {
    fn new(data: Vec<u8>, range_ok: bool) -> Self {
        let sock = TcpListener::bind("127.0.0.1:0").unwrap();
        sock.set_nonblocking(true).unwrap();
        let addr = format!("http://{}", sock.local_addr().unwrap());
        let stop = Arc::new(AtomicBool::new(false));
        let quit = stop.clone();
        let data = Arc::new(data);
        let thread = Some(thread::spawn(move || {
            while !quit.load(Ordering::Relaxed) {
                if let Ok((s, _)) = sock.accept() {
                    let d = data.clone();
                    thread::spawn(move || serve(s, &d, range_ok));
                } else {
                    thread::sleep(Duration::from_millis(2))
                }
            }
        }));
        Self { addr, stop, thread }
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        self.thread.take().unwrap().join().unwrap();
    }
}
const URL: &str = "https://github.com/test/test/releases/download/v1/demo.bin";
fn hex(data: &[u8]) -> String {
    Sha256::digest(data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
#[tokio::test]
async fn segmented_and_no_range_fallback_produce_exact_bytes() {
    for ranges in [true, false] {
        let bytes = (0..(8 * 1024 * 1024 + 3))
            .map(|i| (i % 251) as u8)
            .collect::<Vec<_>>();
        let size = bytes.len() as u64;
        let hash = hex(&bytes);
        let srv = Server::new(bytes, ranges);
        let net = Network {
            fixture: Some(srv.addr.clone()),
            ..Default::default()
        };
        let dir = tempfile::tempdir().unwrap();
        let jobs = Jobs::default();
        let j = job(&jobs);
        let receipt = transfer::download(
            &j,
            &net,
            dir.path(),
            "demo.bin",
            URL,
            Some(&hash),
            Some(size),
            true,
        )
        .await
        .unwrap();
        assert!(receipt.detail.contains(&hash));
        assert_eq!(hex(&fs::read(receipt.path).unwrap()), hash);
        assert!(
            transfer::download(&j, &net, dir.path(), "demo.bin", URL, None, None, false)
                .await
                .is_err()
        );
    }
}
#[tokio::test]
async fn resumes_verified_partial_and_refuses_mismatch() {
    let bytes = b"data from deterministic fixture";
    let hash = hex(bytes);
    let srv = Server::new(bytes.to_vec(), true);
    let n = Network {
        fixture: Some(srv.addr.clone()),
        ..Default::default()
    };
    let d = tempfile::tempdir().unwrap();
    let work = d.path().join(format!(".gitmgr-{hash}-single"));
    fs::create_dir(&work).unwrap();
    fs::write(work.join("payload"), &bytes[..3]).unwrap();
    let jobs = Jobs::default();
    let j = job(&jobs);
    transfer::download(
        &j,
        &n,
        d.path(),
        "resume.bin",
        URL,
        Some(&hash),
        Some(bytes.len() as u64),
        false,
    )
    .await
    .unwrap();
    assert_eq!(fs::read(d.path().join("resume.bin")).unwrap(), bytes);
    let bad = "f".repeat(64);
    assert!(
        transfer::download(&j, &n, d.path(), "bad.bin", URL, Some(&bad), None, false)
            .await
            .is_err()
    );
    assert!(!d.path().join("bad.bin").exists());
    j.stop.store(true, Ordering::Relaxed);
    assert!(
        transfer::download(&j, &n, d.path(), "stop.bin", URL, None, None, false)
            .await
            .is_err()
    );
    assert!(!d.path().join("stop.bin").exists());
}
#[tokio::test]
#[ignore = "live GitHub smoke test"]
async fn live_release_smoke() {
    let jobs = Jobs::default();
    let j = job(&jobs);
    let n = Network {
        revoke_best_effort: true,
        ..Default::default()
    };
    let assets = query_assets(&j, &n, "BurntSushi/ripgrep", "latest")
        .await
        .unwrap();
    let a = assets.iter().min_by_key(|a| a.size).unwrap();
    let d = tempfile::tempdir().unwrap();
    transfer::download(
        &j,
        &n,
        d.path(),
        &a.name,
        &a.browser_download_url,
        a.digest.as_deref(),
        a.size,
        false,
    )
    .await
    .unwrap();
}
#[test]
fn clone_requests_accept_old_history_and_round_trip_single_branch() {
    for (flag, expected) in [(None, false), (Some(true), true)] {
        let mut data = serde_json::json!({
            "kind": "clone", "repo": "alice/repo", "depth": 0, "complete": false
        });
        if let Some(flag) = flag {
            data["singleBranch"] = flag.into();
        }
        let request: Request = serde_json::from_value(data).unwrap();
        assert!(
            matches!(&request, Request::Clone { single_branch, .. } if *single_branch == expected)
        );
        assert_eq!(serde_json::to_value(request).unwrap()["singleBranch"], expected);
    }
}
#[tokio::test]
async fn clone_modes_respect_branch_scope_and_depth() {
    async fn run(c: &mut Command) -> String {
        let out = c.output().await.unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8(out.stdout).unwrap().trim().to_owned()
    }

    let tmp = tempfile::tempdir().unwrap();
    let source = tmp.path().join("source");
    fs::create_dir(&source).unwrap();
    let n = Network::default();
    let git = || transfer::git(&n, true);
    run(git().current_dir(&source).args(["init", "-b", "trunk"])).await;
    for message in ["first", "second"] {
        run(git().current_dir(&source).args([
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "--allow-empty",
            "-m",
            message,
        ]))
        .await;
    }
    run(git().current_dir(&source).args(["branch", "side"])).await;
    let url = url::Url::from_directory_path(&source).unwrap();

    let default_refspec = "+refs/heads/trunk:refs/remotes/origin/trunk";
    let all_refspec = "+refs/heads/*:refs/remotes/origin/*";
    for (name, depth, single_branch, is_shallow, count, refspec) in [
        ("full-default", 0, true, "false", "2", default_refspec),
        ("full-all", 0, false, "false", "2", all_refspec),
        ("shallow", 1, false, "true", "1", default_refspec),
    ] {
        let dest = tmp.path().join(name);
        run(transfer::clone_command(&n, true, depth, single_branch)
            .env("GIT_ALLOW_PROTOCOL", "file")
            .args(["--", url.as_str()])
            .arg(&dest))
        .await;
        let cloned_git = || {
            let mut c = git();
            c.current_dir(&dest);
            c
        };
        assert_eq!(
            run(cloned_git().args(["rev-parse", "--is-shallow-repository"])).await,
            is_shallow
        );
        assert_eq!(run(cloned_git().args(["rev-list", "--count", "HEAD"])).await, count);
        assert_eq!(
            run(cloned_git().args(["config", "--get-all", "remote.origin.fetch"])).await,
            refspec
        );
        let side = run(cloned_git().args(["branch", "-r", "--list", "origin/side"])).await;
        assert_eq!(!side.is_empty(), name == "full-all");
    }
}
#[tokio::test]
#[ignore = "live GitHub clone and deepen"]
async fn live_clone_smoke() {
    let jobs = Jobs::default();
    let j = job(&jobs);
    let d = tempfile::tempdir().unwrap();
    let n = Network::default();
    let r = transfer::clone_repo(&j, &n, d.path(), "octocat/Hello-World", 1, true, false)
        .await
        .unwrap();
    assert_eq!(
        std::process::Command::new("git")
            .current_dir(r.path)
            .args(["rev-parse", "--is-shallow-repository"])
            .output()
            .unwrap()
            .stdout
            .trim_ascii(),
        b"false"
    );
}
#[test]
fn ssh_mode_never_falls_back_to_a_mirror() {
    let n = Network {
        git_ssh: true,
        mirrors: vec!["https://mirror.example/".into()],
        ..Default::default()
    };
    let routes = n.git_routes("alice/repo").unwrap();
    assert_eq!(routes.len(), 1);
    assert_eq!(slug(&routes[0].1).unwrap(), "alice/repo");
    assert!(routes[0].1.starts_with("ssh://git@ssh.github.com:443/"));
}
#[test]
fn update_request_round_trips_kind() {
    let data = serde_json::json!({ "kind": "update", "repo": "alice/repo" });
    let request: Request = serde_json::from_value(data).unwrap();
    assert!(matches!(&request, Request::Update { repo } if repo == "alice/repo"));
    assert_eq!(serde_json::to_value(request).unwrap()["kind"], "update");
}

/// Build `count` empty commits in a local repository and return its file URL.
fn seed_repo(dir: &std::path::Path, count: usize) -> String {
    fs::create_dir_all(dir).unwrap();
    let git = |a: &[&str]| {
        std::process::Command::new("git")
            .current_dir(dir)
            .args(a)
            .output()
            .unwrap()
    };
    git(&["init", "-b", "trunk"]);
    for i in 0..count {
        git(&[
            "-c", "user.name=Test", "-c", "user.email=t@e.invalid",
            "commit", "--allow-empty", "-m", &format!("c{i}"),
        ]);
    }
    url::Url::from_directory_path(dir).unwrap().to_string()
}

/// Apply a fast-forward only when the checkout is clean and not ahead.
#[tokio::test]
async fn incremental_update_fast_forwards_only_when_safe() {
    let tmp = tempfile::tempdir().unwrap();
    let src = tmp.path().join("src");
    let source = seed_repo(&src, 1);
    let n = Network::default();
    let jobs = Jobs::default();
    let j = job(&jobs);

    // Clone the first commit locally, then add two commits to the source.
    let work = tmp.path().join("work");
    let mut c = transfer::git(&n, true);
    c.env("GIT_ALLOW_PROTOCOL", "file")
        .args(["clone", "--", &source])
        .arg(&work);
    assert!(c.output().await.unwrap().status.success());
    for i in 1..3 {
        let mut c = transfer::git(&n, true);
        c.current_dir(&src)
            .args(["-c", "user.name=Test", "-c", "user.email=t@e.invalid",
                  "commit", "--allow-empty", "-m", &format!("c{i}")]);
        assert!(c.output().await.unwrap().status.success());
    }
    // Fetch remote tip so FETCH_HEAD is set, without touching the working tree.
    let mut c = transfer::git(&n, true);
    c.current_dir(&work)
        .env("GIT_ALLOW_PROTOCOL", "file")
        .args(["fetch", "--no-tags", "--", &source, "trunk"]);
    assert!(c.output().await.unwrap().status.success());

    // Dirty worktree: must refuse to fast-forward, keeping objects only.
    fs::write(work.join("dirty.txt"), "x").unwrap();
    let (applied, detail) = incremental::apply(&j, &n, &work).await.unwrap();
    assert!(!applied && detail.contains("未快进"));
    fs::remove_file(work.join("dirty.txt")).unwrap();

    // Clean checkout: fast-forward two commits.
    let (applied, detail) = incremental::apply(&j, &n, &work).await.unwrap();
    assert!(applied && detail.contains("快进 2"));
    let mut c = transfer::git(&n, false);
    c.current_dir(&work).args(["rev-list", "--count", "HEAD"]);
    assert_eq!(String::from_utf8(c.output().await.unwrap().stdout).unwrap().trim(), "3");
}

#[tokio::test]
async fn unavailable_mirror_falls_back_to_official() {
    let data = b"verified fallback";
    let srv = Server::new(data.to_vec(), true);
    let net = Network {
        fixture: Some(srv.addr.clone()),
        mirrors: vec!["https://offline.example".into()],
        mirror_first: true,
        ..Default::default()
    };
    let dir = tempfile::tempdir().unwrap();
    let jobs = Jobs::default();
    let r = transfer::download(
        &job(&jobs),
        &net,
        dir.path(),
        "demo.bin",
        URL,
        Some(&hex(data)),
        None,
        false,
    )
    .await
    .unwrap();
    assert!(r.detail.starts_with("官方"));
    assert_eq!(fs::read(r.path).unwrap(), data);
}
