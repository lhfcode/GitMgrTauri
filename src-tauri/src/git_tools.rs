#[derive(Clone, Copy)]
pub(super) enum Tool {
    Gui,
    Bash,
}

impl Tool {
    fn name(self) -> &'static str {
        match self {
            Self::Gui => "Git GUI",
            Self::Bash => "Git Bash",
        }
    }
}

#[cfg(any(windows, test))]
use std::{
    path::{Path, PathBuf},
    process::Command,
};

#[cfg(any(windows, test))]
impl Tool {
    fn launcher(self, root: &Path) -> Option<PathBuf> {
        let exe = root.join(match self {
            Self::Gui => "cmd/git-gui.exe",
            Self::Bash => "git-bash.exe",
        });
        (exe.is_absolute() && exe.is_file()).then_some(exe)
    }

    fn command(self, exe: &Path, path: &str) -> Command {
        let mut cmd = Command::new(exe);
        cmd.current_dir(path);
        // Match Git for Windows' Explorer verbs, passing the worktree path as literal argv.
        match self {
            Self::Gui => {
                cmd.args(["--working-dir", path]);
            }
            Self::Bash => {
                cmd.arg(format!("--cd={path}"));
            }
        }
        cmd
    }

    fn find_on_path(self, entries: impl Iterator<Item = PathBuf>) -> Option<PathBuf> {
        entries
            .filter(|dir| dir.is_absolute() && dir.join("git.exe").is_file())
            .find_map(|dir| {
                // Accept Git's cmd/, bin/, or architecture-specific bin/ on PATH.
                dir.ancestors()
                    .take(3)
                    .filter(|root| root.join("cmd/git.exe").is_file())
                    .find_map(|root| self.launcher(root))
            })
    }
}

#[cfg(windows)]
fn find_registered(tool: Tool) -> Option<PathBuf> {
    use std::{ffi::OsString, os::windows::ffi::OsStringExt, ptr::null_mut};
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6432KEY,
        RRF_SUBKEY_WOW6464KEY,
    };

    let key: Vec<_> = "SOFTWARE\\GitForWindows\0".encode_utf16().collect();
    let value: Vec<_> = "InstallPath\0".encode_utf16().collect();
    let mut data = vec![0u16; 32768];
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [0, RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY] {
            let mut size = (data.len() * size_of::<u16>()) as u32;
            // Both strings are NUL-terminated, and data has size bytes of writable space.
            let result = unsafe {
                RegGetValueW(
                    hive,
                    key.as_ptr(),
                    value.as_ptr(),
                    RRF_RT_REG_SZ | view,
                    null_mut(),
                    data.as_mut_ptr().cast(),
                    &mut size,
                )
            };
            if result != 0 {
                continue;
            }
            let data = &data[..size as usize / size_of::<u16>()];
            let end = data.iter().position(|&c| c == 0).unwrap_or(data.len());
            let root = PathBuf::from(OsString::from_wide(&data[..end]));
            if let Some(exe) = tool.launcher(&root) {
                return Some(exe);
            }
        }
    }
    None
}

#[cfg(windows)]
pub(super) fn open(tool: Tool, path: &str) -> Result<(), String> {
    let exe = find_registered(tool)
        .or_else(|| {
            std::env::var_os("PATH").and_then(|path| tool.find_on_path(std::env::split_paths(&path)))
        })
        .ok_or_else(|| format!("找不到 {}，请确认已安装包含该工具的 Git for Windows。", tool.name()))?;
    tool.command(&exe, path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("无法启动 {}：{e}", tool.name()))
}

#[cfg(not(windows))]
pub(super) fn open(tool: Tool, _path: &str) -> Result<(), String> {
    Err(format!("在此打开 {} 仅支持 Windows。", tool.name()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{ffi::OsStr, fs};

    #[test]
    fn resolves_both_launchers_from_a_portable_git_on_path() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("Portable Git");
        let cmd_dir = root.join("cmd");
        fs::create_dir_all(&cmd_dir).unwrap();
        fs::write(cmd_dir.join("git.exe"), "").unwrap();
        fs::write(cmd_dir.join("git-gui.exe"), "").unwrap();
        fs::write(root.join("git-bash.exe"), "").unwrap();

        assert_eq!(
            Tool::Gui.find_on_path([cmd_dir.clone()].into_iter()),
            Some(cmd_dir.join("git-gui.exe"))
        );
        assert_eq!(
            Tool::Bash.find_on_path([cmd_dir].into_iter()),
            Some(root.join("git-bash.exe"))
        );
        assert!(Tool::Gui.launcher(Path::new("relative/git")).is_none());
    }

    #[test]
    fn passes_the_worktree_directory_without_shell_parsing() {
        let worktree = r"D:\工作 副本 & %TEMP%";
        let exe = Path::new(r"C:\Program Files\Git\launcher.exe");
        let gui = Tool::Gui.command(exe, worktree);
        assert_eq!(gui.get_program(), exe.as_os_str());
        assert_eq!(gui.get_current_dir(), Some(Path::new(worktree)));
        assert_eq!(
            gui.get_args().collect::<Vec<_>>(),
            [OsStr::new("--working-dir"), OsStr::new(worktree)]
        );
        let bash = Tool::Bash.command(exe, worktree);
        assert_eq!(bash.get_current_dir(), Some(Path::new(worktree)));
        assert_eq!(
            bash.get_args().collect::<Vec<_>>(),
            [OsStr::new(&format!("--cd={worktree}"))]
        );
    }
}
