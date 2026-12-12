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
#[tokio::test]
#[ignore = "live GitHub clone and deepen"]
async fn live_clone_smoke() {
    let jobs = Jobs::default();
    let j = job(&jobs);
    let d = tempfile::tempdir().unwrap();
    let n = Network::default();
    let r = transfer::clone_repo(&j, &n, d.path(), "octocat/Hello-World", 1, true)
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
