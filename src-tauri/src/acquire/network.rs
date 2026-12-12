//! Public GitHub resources only. Third-party routes are explicit and never see signed URLs.
use serde::{Deserialize, Serialize};
use tokio::process::Command;
use url::Url;
pub type R<T> = Result<T, String>;
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Network {
    #[cfg(test)]
    #[serde(skip)]
    pub fixture: Option<String>,
    pub proxy: String,
    pub mirrors: Vec<String>,
    pub revoke_best_effort: bool,
    pub mirror_first: bool,
    pub git_ssh: bool,
}
fn bare_url(s: &str, schemes: &[&str]) -> R<Url> {
    let u = Url::parse(s).map_err(|_| "地址格式不正确")?;
    if !schemes.contains(&u.scheme())
        || u.host_str().is_none()
        || !u.username().is_empty()
        || u.password().is_some()
        || u.fragment().is_some()
    {
        return Err("地址协议不支持，或含账号、密码或片段".into());
    }
    Ok(u)
}
impl Network {
    pub fn validate(&self) -> R<()> {
        if !self.proxy.is_empty() {
            let u = bare_url(&self.proxy, &["http", "https", "socks5", "socks5h"])?;
            if u.query().is_some() || u.path() != "/" && !u.path().is_empty() {
                return Err("代理只需填写协议、主机和端口".into());
            }
        }
        if self.mirrors.len() > 6 {
            return Err("最多配置 6 个可信镜像".into());
        }
        for m in &self.mirrors {
            if bare_url(m, &["https"])?.query().is_some() {
                return Err("镜像前缀不能带查询参数".into());
            }
        }
        Ok(())
    }
    pub fn routes(&self, source: &str) -> R<Vec<(String, String)>> {
        self.validate()?;
        let u = bare_url(source, &["https"])?;
        let mut r = Vec::new();
        if u.query().is_none() && matches!(u.host_str(), Some("github.com" | "api.github.com")) {
            for m in &self.mirrors {
                r.push((
                    bare_url(m, &["https"])?.host_str().unwrap().to_owned(),
                    format!("{}/{source}", m.trim_end_matches('/')),
                ))
            }
        }
        r.insert(
            if self.mirror_first { r.len() } else { 0 },
            ("官方".into(), source.into()),
        );
        #[cfg(test)]
        if let Some(origin) = &self.fixture {
            for (label, url) in &mut r {
                let path = if label == "offline.example" {
                    "unavailable"
                } else {
                    "asset"
                };
                *url = format!("{origin}/{path}");
            }
        }
        Ok(r)
    }
    pub fn git_origin(&self, repo: &str) -> String {
        if self.git_ssh {
            format!("ssh://git@ssh.github.com:443/{repo}.git")
        } else {
            format!("https://github.com/{repo}.git")
        }
    }
    pub fn git_routes(&self, repo: &str) -> R<Vec<(String, String)>> {
        self.validate()?;
        let repo = slug(repo)?;
        let origin = self.git_origin(&repo);
        if self.git_ssh {
            Ok(vec![("官方 SSH:443".into(), origin)])
        } else {
            self.routes(&origin)
        }
    }
    pub fn command(&self, bin: &str) -> Command {
        let mut c = Command::new(bin);
        if !self.proxy.is_empty() {
            for k in [
                "HTTPS_PROXY",
                "https_proxy",
                "HTTP_PROXY",
                "http_proxy",
                "ALL_PROXY",
                "all_proxy",
            ] {
                c.env(k, &self.proxy);
            }
            c.env_remove("NO_PROXY").env_remove("no_proxy");
        }
        c
    }
    pub fn curl(&self) -> Command {
        let mut c = self.command("curl");
        c.arg("-q");
        if cfg!(windows) && self.revoke_best_effort {
            c.arg("--ssl-revoke-best-effort");
        }
        c.args([
            "--globoff",
            "--fail",
            "--location",
            "--silent",
            "--show-error",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--connect-timeout",
            "8",
            "--speed-limit",
            "1024",
            "--speed-time",
            "20",
            "--user-agent",
            "GitMgr/0.1",
        ]);
        #[cfg(test)]
        if self.fixture.is_some() {
            c.args(["--proto", "=http,https", "--noproxy", "*"]);
        }
        c
    }
}
pub fn filename(s: &str) -> R<&str> {
    let base = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    if s.is_empty()
        || s.len() > 220
        || s.ends_with(['.', ' '])
        || s.chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        || matches!(
            base.as_str(),
            "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
        )
        || ((base.starts_with("COM") || base.starts_with("LPT"))
            && base[3..].chars().count() == 1
            && base[3..]
                .chars()
                .all(|c| c.is_ascii_digit() || "¹²³".contains(c)))
    {
        return Err("无效的 Windows 文件名".into());
    }
    Ok(s)
}
pub fn slug(input: &str) -> R<String> {
    let s = input.trim().trim_end_matches('/');
    let s = s
        .strip_prefix("https://github.com/")
        .or_else(|| s.strip_prefix("git@github.com:"))
        .or_else(|| s.strip_prefix("ssh://git@ssh.github.com:443/"))
        .unwrap_or(s);
    let (a, b) = s
        .split_once('/')
        .ok_or("请输入 owner/repo 或 GitHub 仓库网址")?;
    let b = b.strip_suffix(".git").unwrap_or(b);
    for part in [a, b] {
        if part.starts_with(['.', '-'])
            || !part
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        {
            return Err("仓库名称无效".into());
        }
        filename(part)?;
    }
    Ok(format!("{a}/{b}"))
}
pub fn asset_url(input: &str) -> R<Url> {
    let u = bare_url(input, &["https"])?;
    if !matches!(
        u.host_str(),
        Some(
            "github.com" | "release-assets.githubusercontent.com" | "objects.githubusercontent.com"
        )
    ) || u.port().is_some()
    {
        return Err("仅接受 GitHub Release 或官方附件 CDN 的 HTTPS 链接".into());
    }
    if u.host_str() == Some("github.com")
        && !u.path().contains("/releases/download/")
        && !u.path().contains("/releases/latest/download/")
    {
        return Err("请填写 Release 附件链接，而非仓库页面".into());
    }
    Ok(u)
}
pub fn api_url(repo: &str, tag: &str) -> R<String> {
    let mut url = Url::parse(&format!(
        "https://api.github.com/repos/{}/releases/",
        slug(repo)?
    ))
    .unwrap();
    if tag.is_empty() || tag == "latest" {
        url.path_segments_mut()
            .unwrap()
            .pop_if_empty()
            .push("latest");
    } else {
        if tag == "." || tag == ".." {
            return Err("无效 Tag".into());
        }
        url.path_segments_mut()
            .unwrap()
            .pop_if_empty()
            .push("tags")
            .push(tag);
    }
    Ok(url.into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn route_privacy() {
        let n = Network {
            mirrors: vec!["https://example.org/".into()],
            mirror_first: true,
            ..Default::default()
        };
        assert_eq!(
            n.routes("https://github.com/a/b").unwrap()[0].1,
            "https://example.org/https://github.com/a/b"
        );
        assert_eq!(n.routes("https://github.com/a/b?sig=x").unwrap().len(), 1);
        assert_eq!(
            n.routes("https://objects.githubusercontent.com/file")
                .unwrap()
                .len(),
            1
        );
    }
    #[test]
    fn validate_paths() {
        for s in ["..", "CON.txt", "a/b", "foo.", "LPT1.zip", "C:xxx"] {
            assert!(filename(s).is_err())
        }
        assert!(slug("https://evil.com/a/b").is_err());
        assert!(asset_url("https://github.com.evil.test/a/releases/download/f").is_err());
        assert_eq!(slug("git@github.com:a/b.git").unwrap(), "a/b");
        assert!(api_url("a/b", "v/2").unwrap().ends_with("tags/v%2F2"));
    }
}
