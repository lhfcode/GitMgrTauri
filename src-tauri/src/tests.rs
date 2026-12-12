#[cfg(test)]
#[path = "mark_contract_tests.rs"]
mod mark_contract_tests;

#[cfg(test)]
mod tests {
    use crate::models::BlockChoice;
    use crate::vcs::{build_compare, parse_conflict_blocks, resolve_blocks_in_file_with_path};
    use std::{fs, path::Path, process::Command};

    // 每个场景在独立的临时目录中创建真实仓库，不依赖开发者的目录或网络。
    fn run(dir: &Path, exe: &str, args: &[&str], expected_exit: i32) {
        let output = Command::new(exe)
            .args(args)
            .current_dir(dir)
            .output()
            .unwrap_or_else(|e| panic!("failed to run {exe} {args:?}: {e}"));
        assert_eq!(
            output.status.code(),
            Some(expected_exit),
            "{exe} {args:?} in {}\nstdout: {}\nstderr: {}",
            dir.display(),
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr),
        );
    }

    fn git(dir: &Path, args: &[&str]) {
        run(dir, "git", args, 0);
    }

    fn git_fixture(file: &str, content: &str) -> tempfile::TempDir {
        let repo = tempfile::tempdir().unwrap();
        let dir = repo.path();
        git(dir, &["init", "-q", "-b", "main", "--template="]);
        for (key, value) in [
            ("user.name", "tester"),
            ("user.email", "test@example.invalid"),
            ("commit.gpgsign", "false"),
            ("core.hooksPath", ".git/test-hooks"),
            ("core.autocrlf", "false"),
            ("merge.conflictStyle", "merge"),
            ("rerere.enabled", "false"),
        ] {
            git(dir, &["config", "--local", key, value]);
        }
        fs::write(dir.join(file), content).unwrap();
        git(dir, &["add", "--", file]);
        git(dir, &["commit", "-m", "initial commit"]);
        repo
    }

    #[tokio::test]
    async fn git_status_log_and_remote_in_temporary_repo() {
        let repo = git_fixture("app.txt", "line1\n");
        let path = repo.path().to_str().unwrap();
        // 只读取 origin 配置，不连接远端。
        let origin = tauri::Url::from_file_path(repo.path().join("remote.git")).unwrap();
        git(repo.path(), &["remote", "add", "origin", origin.as_str()]);

        let st = crate::vcs::git::status(path).await;
        assert!(st.error.is_none(), "error: {:?}", st.error);
        assert_eq!(st.branch, "main");
        assert!(st.clean && st.changes.is_empty());
        assert_eq!((st.behind, st.ahead), (0, 0));

        let logs = crate::vcs::git::log(path, 10).await.unwrap();
        assert_eq!(logs.len(), 1);
        assert_eq!(logs[0].message, "initial commit");
        assert_eq!(logs[0].author, "tester");
        assert_eq!(
            crate::vcs::git::remote_url(path).await.unwrap(),
            origin.as_str()
        );
    }

    #[tokio::test]
    async fn git_status_and_diff_in_temporary_repo() {
        let repo = git_fixture("app.txt", "line1\n");
        let dir = repo.path();
        let path = dir.to_str().unwrap();
        fs::write(dir.join("app.txt"), "line1\nline2\n").unwrap();
        fs::write(dir.join("new-idea.txt"), "new stuff\n").unwrap();

        let st = crate::vcs::git::status(path).await;
        assert!(st.error.is_none(), "error: {:?}", st.error);
        let paths: Vec<_> = st.changes.iter().map(|c| c.path.as_str()).collect();
        assert!(paths.contains(&"app.txt"), "changes: {paths:?}");
        assert!(paths.contains(&"new-idea.txt"), "changes: {paths:?}");
        assert_eq!(st.conflict_count, 0);
        assert!(!st.clean);

        let diff = crate::vcs::git::diff(path, "app.txt", false).await.unwrap();
        assert!(diff.text.contains("+line2"), "diff: {}", diff.text);
        let diff = crate::vcs::git::diff(path, "new-idea.txt", true)
            .await
            .unwrap();
        assert!(diff.untracked);
        assert_eq!(diff.full_content.as_deref(), Some("new stuff\n"));
    }

    #[tokio::test]
    async fn git_merge_conflict_in_temporary_repo() {
        let repo = git_fixture("conflict.txt", "BASE\n");
        let dir = repo.path();
        let path = dir.to_str().unwrap();
        git(dir, &["checkout", "-b", "other"]);
        fs::write(dir.join("conflict.txt"), "REMOTE CHANGE\n").unwrap();
        git(dir, &["commit", "-am", "remote change"]);
        git(dir, &["checkout", "main"]);
        fs::write(dir.join("conflict.txt"), "LOCAL CHANGE\n").unwrap();
        git(dir, &["commit", "-am", "local change"]);
        run(dir, "git", &["merge", "--no-edit", "other"], 1);

        let st = crate::vcs::git::status(path).await;
        assert!(st.error.is_none(), "error: {:?}", st.error);
        assert_eq!(st.conflict_count, 1, "changes: {:?}", st.changes);
        let change = &st.changes[0];
        assert_eq!(change.path, "conflict.txt");
        assert!(change.conflict);
        assert_eq!(change.status, "conflict");

        let cf = crate::vcs::read_conflict_file(path, "conflict.txt").unwrap();
        assert_eq!(cf.blocks.len(), 1, "blocks: {:?}", cf.blocks);
        assert_eq!(cf.blocks[0].ours, vec!["LOCAL CHANGE"]);
        assert_eq!(cf.blocks[0].theirs, vec!["REMOTE CHANGE"]);
    }

    #[tokio::test]
    #[ignore = "requires svn and svnadmin on PATH"]
    async fn svn_text_conflict_in_temporary_repo() {
        let repo = tempfile::tempdir().unwrap();
        let dir = repo.path();
        let svn = "svn";
        run(dir, "svnadmin", &["create", "server"], 0);
        let url = tauri::Url::from_directory_path(dir.join("server")).unwrap();
        let wc = dir.join("local");
        let other = dir.join("other");
        let path = wc.to_str().unwrap();
        run(dir, svn, &["checkout", url.as_str(), "local"], 0);
        fs::write(wc.join("demo.txt"), "BASE\n").unwrap();
        run(&wc, svn, &["add", "demo.txt"], 0);
        run(&wc, svn, &["commit", "-m", "initial commit"], 0);
        run(dir, svn, &["checkout", url.as_str(), "other"], 0);
        fs::write(other.join("demo.txt"), "REMOTE CHANGE\n").unwrap();
        run(&other, svn, &["commit", "-m", "remote change"], 0);
        fs::write(wc.join("demo.txt"), "LOCAL CHANGE\n").unwrap();
        run(
            &wc,
            svn,
            &["update", "--non-interactive", "--accept", "postpone"],
            0,
        );

        let st = crate::vcs::svn::status(path, svn).await;
        assert!(st.error.is_none(), "error: {:?}", st.error);
        assert_eq!(st.branch, "r2 · server");
        assert_eq!(st.conflict_count, 1, "changes: {:?}", st.changes);
        assert_eq!(st.changes[0].path, "demo.txt");
        assert!(st.changes[0].conflict);

        let logs = crate::vcs::svn::log(path, 10, svn).await.unwrap();
        assert_eq!(logs.len(), 2);
        assert_eq!(logs[0].hash, "r2");
        assert_eq!(logs[0].message, "remote change");
        assert_eq!(logs[1].message, "initial commit");

        let diff = crate::vcs::svn::diff(path, "demo.txt", false, svn)
            .await
            .unwrap();
        assert!(diff.text.contains("+LOCAL CHANGE"), "diff: {}", diff.text);
        let cf = crate::vcs::read_conflict_file(path, "demo.txt").unwrap();
        assert_eq!(cf.blocks.len(), 1, "blocks: {:?}", cf.blocks);
        assert_eq!(cf.blocks[0].ours, vec!["LOCAL CHANGE"]);
        assert_eq!(cf.blocks[0].theirs, vec!["REMOTE CHANGE"]);
    }

    #[test]
    fn test_normalize_remote_url() {
        use crate::vcs::git::normalize_remote_url;
        assert_eq!(
            normalize_remote_url("git@github.com:user/repo.git"),
            "https://github.com/user/repo"
        );
        assert_eq!(
            normalize_remote_url("https://github.com/user/repo.git"),
            "https://github.com/user/repo"
        );
        assert_eq!(
            normalize_remote_url("https://gitlab.com/group/sub/repo"),
            "https://gitlab.com/group/sub/repo"
        );
        assert_eq!(
            normalize_remote_url("file:///fixtures/sample.git"),
            "file:///fixtures/sample"
        );
    }

    #[test]
    fn test_malformed_tail_rejected_without_truncation() {
        let f = std::env::temp_dir().join(format!("codemgr_tail_{}.txt", std::process::id()));
        let good = "<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> remote\n";
        for bad in ["<<<<<<< open\nimportant tail", "=======\n", ">>>>>>> stray", "||||||| stray",
                    "<<<<<<< a\n<<<<<<< b\n=======\ny\n>>>>>>> r\n",
                    "<<<<<<< a\nx\n=======\ny\n=======\n>>>>>>> r\n"] {
            let content = format!("{good}{bad}");
            std::fs::write(&f, &content).unwrap();
            let r = resolve_blocks_in_file_with_path(&f, &[BlockChoice {start_line: 1, choice: "ours".into()}], &content);
            assert!(r.is_err(), "accepted malformed tail: {bad:?}");
            assert_eq!(std::fs::read_to_string(&f).unwrap(), content);
        }
        std::fs::remove_file(&f).unwrap();
    }

    // ---------- 冲突自动求解引擎 ----------

    #[test]
    fn test_auto_uses_only_current_block_exact_bytes() {
        use crate::conflict_engine::plan_auto_resolution;
        for (ours, base, theirs, chosen) in [
            ("old\n", Some("old\n"), "new\n", Some("new\n")),
            ("mine\n", Some("old\n"), "old\n", Some("mine\n")),
            ("exact\r\n", None, "exact\r\n", Some("exact\r\n")),
            ("elsewhere\n", None, "different\n", None),
            ("elsewhere\n", Some("not here\n"), "different\n", None),
            ("old\n", Some("old\r\n"), "new\n", None),
            ("code\n", Some("code\n"), "  code\n", None),
            ("", Some(""), "inserted\n", None),
            ("deleted\n", Some("deleted\n"), "", None),
            ("", None, "", None),
        ] {
            let ancestor = base.map(|b| format!("||||||| base\n{b}")).unwrap_or_default();
            let content = format!("elsewhere\n<<<<<<< h\n{ours}{ancestor}=======\n{theirs}>>>>>>> r\nend");
            let (r, out) = plan_auto_resolution("notes.txt", &content);
            assert_eq!(r.resolved_blocks, u32::from(chosen.is_some()), "{content:?}");
            assert_eq!(out, chosen.map(|c| format!("elsewhere\n{c}end")));
        }
    }

    #[test]
    fn test_auto_resolve_protected_file() {
        let (r, out) = crate::conflict_engine::plan_auto_resolution("proj.csproj", "<<<<<<< H\nx\n=======\nx\n>>>>>>> r\n");
        assert!(r.skipped && r.skip_reason.contains("工程文件保护") && out.is_none());
    }

    #[test]
    fn test_parse_conflict_blocks_basic() {
        let content = "line1\n<<<<<<< HEAD\nours A\nours B\n=======\ntheirs A\n>>>>>>> feature\nline3\n";
        let blocks = parse_conflict_blocks(content);
        assert_eq!(blocks.len(), 1);
        let b = &blocks[0];
        assert_eq!(b.start_line, 2);
        assert_eq!(b.end_line, 7);
        assert_eq!(b.ours, vec!["ours A", "ours B"]);
        assert_eq!(b.theirs, vec!["theirs A"]);
    }

    #[test]
    fn test_parse_conflict_blocks_diff3() {
        let content = "<<<<<<< .mine\nmine\n||||||| base\nbase\n=======\nremote\n>>>>>>> .r12\n";
        let blocks = parse_conflict_blocks(content);
        assert_eq!(blocks.len(), 1);
        assert_eq!(blocks[0].ours, vec!["mine"]);
        assert_eq!(blocks[0].theirs, vec!["remote"]);
    }

    #[test]
    fn test_parse_multiple_blocks() {
        let content = "a\n<<<<<<<\n1\n=======\n2\n>>>>>>>\nb\n<<<<<<<\n3\n=======\n4\n>>>>>>>\n";
        let blocks = parse_conflict_blocks(content);
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[1].ours, vec!["3"]);
        assert_eq!(blocks[1].theirs, vec!["4"]);
    }

    // ---------- 冲突双栏对比 ----------

    #[test]
    fn test_build_compare_single_block() {
        let content = "a\n<<<<<<< HEAD\nours1\nours2\n=======\ntheirs1\n>>>>>>> feature\nb\n";
        let c = build_compare(content);
        assert_eq!(c.local, vec!["a", "ours1", "ours2", "b"]);
        assert_eq!(c.remote, vec!["a", "theirs1", "b"]);
        // 冲突块按两侧行数较大者对齐：ours 2 行 vs theirs 1 行 → 2 行
        assert_eq!(c.rows.len(), 4);
        assert_eq!(
            (c.rows[0].local, c.rows[0].remote, c.rows[0].block),
            (Some(1), Some(1), None)
        );
        assert_eq!(
            (c.rows[1].local, c.rows[1].remote, c.rows[1].block),
            (Some(2), Some(2), Some(2))
        );
        // ours 比 theirs 多出的行：右侧为 None 占位
        assert_eq!(
            (c.rows[2].local, c.rows[2].remote, c.rows[2].block),
            (Some(3), None, Some(2))
        );
        assert_eq!(
            (c.rows[3].local, c.rows[3].remote, c.rows[3].block),
            (Some(4), Some(3), None)
        );

        // theirs 比 ours 多行时，左侧多出的行为 None 占位
        let c2 = build_compare("<<<<<<< HEAD\nx\n=======\ny1\ny2\n>>>>>>> r\n");
        assert_eq!(c2.local, vec!["x"]);
        assert_eq!(c2.remote, vec!["y1", "y2"]);
        assert_eq!(c2.rows.len(), 2);
        assert_eq!(
            (c2.rows[0].local, c2.rows[0].remote, c2.rows[0].block),
            (Some(1), Some(1), Some(1))
        );
        assert_eq!(
            (c2.rows[1].local, c2.rows[1].remote, c2.rows[1].block),
            (None, Some(2), Some(1))
        );
    }

    #[test]
    fn test_build_compare_multiple_blocks_diff3() {
        let content = "<<<<<<< .mine\nmine\n||||||| base\nbase\n=======\nremote\n>>>>>>> .r12\nmid\n<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> other\n";
        let c = build_compare(content);
        assert_eq!(c.local, vec!["mine", "mid", "x"]);
        assert_eq!(c.remote, vec!["remote", "mid", "y"]);
        assert_eq!(c.rows.len(), 3);
        // 两个冲突块分别以各自 start_line 标注；中间上下文行 block 为 None
        assert_eq!(c.rows[0].block, Some(1));
        assert_eq!(c.rows[1].block, None);
        assert_eq!(c.rows[2].block, Some(9));
        assert_eq!(
            (c.rows[0].local, c.rows[0].remote),
            (Some(1), Some(1))
        );
        assert_eq!(
            (c.rows[1].local, c.rows[1].remote),
            (Some(2), Some(2))
        );
        assert_eq!(
            (c.rows[2].local, c.rows[2].remote),
            (Some(3), Some(3))
        );
    }

    #[test]
    fn test_build_compare_no_conflict() {
        let content = "only\nlines\n";
        let c = build_compare(content);
        assert_eq!(c.local, vec!["only", "lines"]);
        assert_eq!(c.remote, vec!["only", "lines"]);
        assert_eq!(c.rows.len(), 2);
        assert!(c.rows.iter().all(|r| r.block.is_none()));
        assert_eq!(
            (c.rows[0].local, c.rows[0].remote),
            (Some(1), Some(1))
        );
        assert_eq!(
            (c.rows[1].local, c.rows[1].remote),
            (Some(2), Some(2))
        );

        // 空内容返回默认空数据
        let empty = build_compare("");
        assert!(empty.local.is_empty() && empty.remote.is_empty() && empty.rows.is_empty());
    }

    #[test]
    fn test_build_compare_empty_block() {
        // 两侧都为空的冲突块（手改标记等极端情况）：保留一行占位，块头仍可见
        let c = build_compare("<<<<<<< HEAD\n=======\n>>>>>>> r\n");
        assert!(c.local.is_empty() && c.remote.is_empty());
        assert_eq!(c.rows.len(), 1);
        assert_eq!(
            (c.rows[0].local, c.rows[0].remote, c.rows[0].block),
            (None, None, Some(1))
        );
    }

    #[test]
    fn test_build_compare_crlf_and_unclosed() {
        // CRLF 文件：行文本不应残留 \r
        let content = "a\r\n<<<<<<< H\r\nL\r\n=======\r\nR\r\n>>>>>>> X\r\nb\r\n";
        let c = build_compare(content);
        assert_eq!(c.local, vec!["a", "L", "b"]);
        assert_eq!(c.remote, vec!["a", "R", "b"]);
        assert_eq!(c.rows.len(), 3);
        assert_eq!(c.rows[1].block, Some(2));

        // 未闭合的冲突标记：parse 不出块，按普通行处理
        let unclosed = build_compare("<<<<<<< HEAD\na\n");
        assert_eq!(unclosed.local, vec!["<<<<<<< HEAD", "a"]);
        assert_eq!(unclosed.remote, vec!["<<<<<<< HEAD", "a"]);
        assert_eq!(unclosed.rows.len(), 2);
        assert!(unclosed.rows.iter().all(|r| r.block.is_none()));
    }

    #[test]
    fn test_resolve_blocks_ours() {
        let dir = std::env::temp_dir().join(format!("codemgr_test_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("c.txt");
        std::fs::write(
            &f,
            "head\n<<<<<<< HEAD\nours line\n=======\ntheirs line\n>>>>>>> other\ntail\n",
        )
        .unwrap();

        resolve_blocks_in_file_with_path(
            &f,
            &[BlockChoice {
                start_line: 2,
                choice: "theirs".into(),
            }],
            &std::fs::read_to_string(&f).unwrap(),
        )
        .unwrap();

        let out = std::fs::read_to_string(&f).unwrap();
        assert_eq!(out, "head\ntheirs line\ntail\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_resolve_blocks_both() {
        let dir = std::env::temp_dir().join(format!("codemgr_test_both_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("c.txt");
        std::fs::write(
            &f,
            "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> x\n",
        )
        .unwrap();

        resolve_blocks_in_file_with_path(
            &f,
            &[BlockChoice {
                start_line: 1,
                choice: "both".into(),
            }],
            &std::fs::read_to_string(&f).unwrap(),
        )
        .unwrap();

        let out = std::fs::read_to_string(&f).unwrap();
        assert_eq!(out, "ours\ntheirs\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---------- 冲突块计数 / 部分解决 ----------

    #[test]
    fn test_count_conflict_blocks_parser_based() {
        use crate::vcs::git::count_conflict_blocks;
        let dir = std::env::temp_dir().join(format!("codemgr_blocks_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // 2 个 git 风格块 + 1 个 diff3 块 → 3 块（marker 行数是 3+3+4=10，不能拿来当块数）
        let content = "a\n<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> b\nm\n<<<<<<< HEAD\np\n=======\nq\n>>>>>>> b\n<<<<<<< ours\nd\n||||||| base\ne\n=======\nf\n>>>>>>> theirs\n";
        std::fs::write(dir.join("c.txt"), content).unwrap();
        assert_eq!(count_conflict_blocks(dir.to_str().unwrap(), "c.txt"), Some(3));
        // 非 UTF-8（二进制）→ None
        std::fs::write(dir.join("b.bin"), [0xFFu8, 0xFE, 0x00]).unwrap();
        assert_eq!(count_conflict_blocks(dir.to_str().unwrap(), "b.bin"), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_is_binary_file() {
        use crate::vcs::git::is_binary_file;
        let dir = std::env::temp_dir().join(format!("codemgr_binary_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("text.txt"), "普通文本\r\n第二行\n").unwrap();
        assert!(!is_binary_file(dir.to_str().unwrap(), "text.txt"));
        // 前 8000 字节含 NUL → 二进制
        std::fs::write(dir.join("nul.bin"), [0u8, 1, 2, 3, 0, 0]).unwrap();
        assert!(is_binary_file(dir.to_str().unwrap(), "nul.bin"));
        // 不含 NUL 但不是合法 UTF-8（如 GBK / 其它编码）→ 也按二进制处理
        std::fs::write(dir.join("gbk.txt"), [0xC4, 0xE3, 0xBA, 0xC3]).unwrap();
        assert!(is_binary_file(dir.to_str().unwrap(), "gbk.txt"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_manual_rejects_incomplete_invalid_duplicate_unknown_choices_and_stale_snapshot() {
        let f = std::env::temp_dir().join(format!("codemgr_stale_{}.txt", std::process::id()));
        let block = "<<<<<<< a\nx\n=======\ny\n>>>>>>> b\n";
        let content = block.repeat(2);
        let choice = |start_line, s: &str| BlockChoice {start_line, choice: s.into()};
        for choices in [vec![], vec![choice(1,"ours")], vec![choice(1,"ours"), choice(1,"both")],
                        vec![choice(1,"ours"), choice(6,"bad")], vec![choice(1,"ours"), choice(7,"both")]] {
            std::fs::write(&f, &content).unwrap();
            assert!(resolve_blocks_in_file_with_path(&f, &choices, &content).is_err());
            assert_eq!(std::fs::read_to_string(&f).unwrap(), content);
        }
        std::fs::write(&f, "external edit").unwrap();
        assert!(resolve_blocks_in_file_with_path(&f, &[choice(1,"ours"), choice(6,"theirs")], &content).is_err());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "external edit");
        std::fs::remove_file(&f).unwrap();
    }

    #[test]
    fn test_auto_partial_preserves_remaining_bytes_and_mixed_eol() {
        let untouched = "<<<<<<< a\nXXXXX\r\n||||||| b\nZ\n=======\r\nYYYYY\n>>>>>>> r\r\n尾部";
        let working = format!("\u{feff}α\r\ncontext\n<<<<<<< H\nold\r\n||||||| b\nold\r\n=======\r\nNEW\n>>>>>>> r\n{untouched}");
        let (r, out) = crate::conflict_engine::plan_auto_resolution("p.txt", &working);
        assert_eq!((r.total_blocks, r.resolved_blocks), (2,1));
        assert!(r.skipped && r.skip_reason.contains("仍有 1 块"));
        assert_eq!(out.unwrap(), format!("\u{feff}α\r\ncontext\nNEW\n{untouched}"));
    }
}
