//! GitHub's Release page is a second discovery path when the JSON API is rate-limited.
//! Parse only repository-scoped attachment links, never execute or render remote HTML.
use super::*;
use regex::Regex;
use std::sync::LazyLock;
static LINK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"href="([^"]+)""#).unwrap());
static SHA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#">(sha256:[a-fA-F0-9]{64})<"#).unwrap());
static EXPANDED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"src="([^"]+/releases/expanded_assets/[^"?#]+)""#).unwrap());
fn parse(repo: &str, html: &str) -> R<Vec<Asset>> {
    let prefix = format!("/{repo}/releases/download/").to_ascii_lowercase();
    let mut assets = vec![];
    for row in html.split("</li>") {
        for m in LINK.captures_iter(row) {
            let href = &m[1];
            if !href.to_ascii_lowercase().starts_with(&prefix) || href.contains(['?', '#', '\\']) {
                continue;
            }
            let link = format!("https://github.com{href}");
            let u = asset_url(&link)?;
            let name = percent_encoding::percent_decode_str(
                u.path_segments()
                    .and_then(|mut p| p.next_back())
                    .unwrap_or(""),
            )
            .decode_utf8()
            .map_err(|_| "附件名编码错误")?;
            assets.push(Asset {
                name: filename(&name)?.to_owned(),
                browser_download_url: link,
                size: None,
                digest: SHA.captures(row).map(|c| c[1].to_owned()),
            });
            break;
        }
    }
    if assets.is_empty() {
        return Err("页面中没有可识别的 Release 附件".into());
    }
    Ok(assets)
}
async fn page(j: &Job<'_>, n: &Network, link: &str, label: &str) -> R<String> {
    let mut c = n.curl();
    c.args(["--max-filesize", "8388608", "--", link]);
    String::from_utf8(j.exec(c, 22, label, None).await?)
        .map_err(|_| "Release 页面不是 UTF-8".into())
}
pub async fn fallback(j: &Job<'_>, n: &Network, repo: &str, tag: &str) -> R<Vec<Asset>> {
    let repo = slug(repo)?;
    let root = format!("https://github.com/{repo}/releases/");
    let latest = tag.is_empty() || tag == "latest";
    let base = if latest {
        format!("{root}latest")
    } else {
        let mut u = url::Url::parse(&format!("{root}expanded_assets/")).unwrap();
        u.path_segments_mut().unwrap().pop_if_empty().push(tag);
        u.to_string()
    };
    let mut errors = vec![];
    for (line, route) in n.routes(&base)? {
        let label = format!("读取 Release 页面 · {line}");
        let result = async {
            let mut body = page(j, n, &route, &label).await?;
            if latest {
                let prefix = format!("/{repo}/releases/expanded_assets/").to_lowercase();
                let target = EXPANDED
                    .captures_iter(&body)
                    .find_map(|c| {
                        let url = url::Url::parse("https://github.com")
                            .ok()?
                            .join(&c[1])
                            .ok()?;
                        if url.origin().ascii_serialization() == "https://github.com"
                            && url.path().to_lowercase().starts_with(&prefix)
                            && url.query().is_none()
                        {
                            Some(url.to_string())
                        } else {
                            None
                        }
                    })
                    .ok_or("无法识别 latest 的附件页")?;
                let link = format!("{}{}", route.strip_suffix(&base).unwrap_or(""), target);
                body = page(j, n, &link, &label).await?
            }
            parse(&repo, &body)
        }
        .await;
        match result {
            Ok(a) => return Ok(a),
            Err(e) => errors.push(e),
        }
        j.check()?;
    }
    Err(errors.join("；"))
}
#[test]
fn html_only_uses_scoped_assets() {
    let hash = "a".repeat(64);
    let html = format!(
        r#"<li><a href="/o/r/releases/download/v/file%20name.zip">file</a><span>sha256:{hash}</span></li><li><a href="/other/r/releases/download/v/bad.zip">bad</a></li>"#
    );
    let a = parse("o/r", &html).unwrap();
    assert_eq!(a.len(), 1);
    assert_eq!(a[0].name, "file name.zip");
    assert_eq!(a[0].digest, Some(format!("sha256:{hash}")));
}
