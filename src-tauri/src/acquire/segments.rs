//! Bounded, checksum-gated Range transfers. An origin without Range support falls back to one stream.
use super::*;
use std::{
    fs,
    io::{Read, Write},
};
const LANES: u64 = 6;
pub fn plan(size: u64) -> Vec<(u64, u64)> {
    if size == 0 {
        return vec![];
    }
    let chunk = size.div_ceil(LANES);
    (0..LANES)
        .map(|i| i.saturating_mul(chunk))
        .take_while(|&start| start < size)
        .map(|start| (start, start.saturating_add(chunk - 1).min(size - 1)))
        .collect()
}
fn segment(work: &Path, i: usize) -> PathBuf {
    work.join(format!("range-{i}"))
}
pub fn clear(work: &Path) {
    for i in 0..LANES as usize {
        let _ = fs::remove_file(segment(work, i));
    }
}
pub async fn fetch(
    j: &Job<'_>,
    n: &Network,
    work: &Path,
    link: &str,
    size: u64,
    line: &str,
) -> R<()> {
    let ranges = plan(size);
    let mut workers = Vec::new();
    for (i, (lo, hi)) in ranges.iter().copied().enumerate() {
        let dest = segment(work, i);
        let length = hi - lo + 1;
        workers.push(async move {
            if let Ok(m) = fs::symlink_metadata(&dest) {
                if !m.is_file() {
                    return Err("分段缓存不是普通文件".into());
                }
                if m.len() == length {
                    return Ok(());
                }
            }
            // A range is reusable only after both curl and the HTTP status have been validated.
            let tmp = tempfile::Builder::new()
                .prefix("chunk-")
                .tempfile_in(work)
                .map_err(io)?
                .into_temp_path();
            let mut c = n.curl();
            c.args([
                "--range",
                &format!("{lo}-{hi}"),
                "--max-filesize",
                &length.to_string(),
                "--output",
            ])
            .arg(&tmp)
            .args(["--write-out", "%{http_code}", "--", link]);
            let (out, _, _) = crate::proc::capture(c, 7200, Some(2048)).await?;
            if !out.status.success()
                || out.stdout != b"206"
                || fs::metadata(&tmp).map_err(io)?.len() != length
            {
                return Err("线路不支持可靠的分段响应，或分段中断".to_string());
            }
            tmp.persist(&dest).map_err(|e| e.error.to_string())?;
            Ok(())
        });
    }
    let mut all = Box::pin(futures_util::future::try_join_all(workers));
    let label = format!("并行下载 · {line} · {} 路", ranges.len());
    j.note(&label, 0);
    loop {
        tokio::select! {r=&mut all=>{r?;break},_=tokio::time::sleep(Duration::from_millis(500))=>{j.check()?;let bytes=fs::read_dir(work).map_err(io)?.flatten().filter(|e|{let name=e.file_name();let s=name.to_string_lossy();s.starts_with("range-")||s.starts_with("chunk-")}).filter_map(|e|e.metadata().ok()).map(|m|m.len()).sum();j.note(&label,bytes)}}
    }
    j.check()?;
    j.note("合并已完成分段", size);
    let work = work.to_path_buf();
    let stop = j.stop.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut dst = fs::File::create(work.join("payload")).map_err(io)?;
        let mut buf = vec![0u8; 256 * 1024];
        for i in 0..ranges.len() {
            let mut part = fs::File::open(segment(&work, i)).map_err(io)?;
            loop {
                if stop.load(Ordering::Relaxed) {
                    return Err("已取消".into());
                }
                let k = part.read(&mut buf).map_err(io)?;
                if k == 0 {
                    break;
                }
                dst.write_all(&buf[..k]).map_err(io)?;
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn inclusive_ranges_cover_once() {
        for size in [0, 1, 5, 6, 7, 12345678, u32::MAX as u64] {
            let p = plan(size);
            assert_eq!(p.iter().map(|(a, b)| b - a + 1).sum::<u64>(), size);
            assert!(p.windows(2).all(|w| w[0].1 + 1 == w[1].0));
            assert!(p.len() <= 6);
        }
    }
}
