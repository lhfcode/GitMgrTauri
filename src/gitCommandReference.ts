// Offline snapshot of Git's documented command index (excluding guides and
// file/protocol reference pages), plus the deprecated Git for Windows survey.
// Keep names in sync with command-list.txt:
// https://github.com/git/git/blob/v2.56.1/command-list.txt
export const GIT_REFERENCE_VERSION = "2.56.1";

type Labels = readonly [zh: string, en: string];
type Command = readonly [name: string, ...description: Labels];
type CommandGroup = { id: string; label: Labels; commands: readonly Command[] };

export const GIT_COMMAND_GROUPS = [
  {
    id: "main", label: ["日常操作", "Everyday commands"], commands: [
      ["add", "将文件变更加入暂存区", "Stage file changes for the next commit"],
      ["am", "将邮件中的补丁应用为提交", "Turn patches from a mailbox into commits"],
      ["archive", "将指定版本导出为 ZIP 或 TAR 等归档", "Export a revision as a ZIP, TAR, or other archive"],
      ["backfill", "下载部分克隆中缺失的对象", "Fill in missing objects in a partial clone"],
      ["bisect", "用二分查找定位引入问题的提交", "Bisect history to find the first bad commit"],
      ["branch", "列出、创建或删除分支", "Show, create, or remove branches"],
      ["bundle", "打包对象和引用，用于离线传输", "Bundle objects and refs for offline transfer"],
      ["checkout", "切换分支或还原文件", "Check out a branch or restore files"],
      ["cherry-pick", "将指定提交的改动应用到当前分支", "Apply selected commits to the current branch"],
      ["citool", "打开图形化提交工具", "Open the graphical commit tool"],
      ["clean", "删除工作区里未跟踪的文件", "Delete untracked files from the working tree"],
      ["clone", "将仓库克隆到新目录", "Make a new local copy of a repository"],
      ["commit", "把暂存区的内容记录为提交", "Save the staged changes as a commit"],
      ["describe", "根据附近的标签生成可读的版本名", "Describe a revision using a nearby tag"],
      ["diff", "比较工作区、暂存区或提交之间的差异", "Compare working tree, index, or revision contents"],
      ["fetch", "获取远程对象和引用，不自动合并", "Download remote objects and refs without integrating them"],
      ["format-patch", "将提交导出成可通过邮件发送的补丁", "Export commits as patches suitable for email"],
      ["gc", "清理和优化本地仓库", "Clean up and optimize repository storage"],
      ["gitk", "图形化浏览仓库和提交历史", "Browse a repository and its history graphically"],
      ["grep", "在文件或指定版本中搜索文本", "Search files or a specified revision for text"],
      ["gui", "打开 Git 图形界面", "Open the Git graphical interface"],
      ["history", "改写历史（实验性功能）", "Rewrite existing history (experimental)"],
      ["init", "创建或重新初始化 Git 仓库", "Initialize a Git repository"],
      ["log", "查看提交历史", "Inspect the commit history"],
      ["maintenance", "执行或安排仓库维护任务", "Run or schedule repository maintenance"],
      ["merge", "将其他开发历史合并到当前分支", "Combine another line of history with the current branch"],
      ["mv", "移动或重命名文件，并更新暂存区", "Move or rename a path and update the index"],
      ["notes", "添加或查看对象的附注，不改写提交本身", "Attach or read notes without rewriting commits"],
      ["pull", "获取远程更新并整合到当前分支", "Fetch updates and integrate them into the current branch"],
      ["push", "将本地对象和引用更新推送到远程", "Send local objects and ref updates to a remote"],
      ["range-diff", "对比两组提交序列，例如变基前后", "Compare two versions of a series of commits"],
      ["rebase", "将一组提交重放到新的基点", "Replay commits onto a new base"],
      ["reset", "重设分支指针、暂存区或工作区状态", "Reset branch, index, or working tree state"],
      ["restore", "还原工作区文件或暂存区内容", "Restore working tree files or index entries"],
      ["revert", "创建新提交来撤销之前的改动", "Undo earlier changes by creating a new commit"],
      ["rm", "从暂存区或工作区移除已跟踪文件", "Remove tracked paths from the index or working tree"],
      ["scalar", "配置和维护大型 Git 仓库", "Set up and maintain large Git repositories"],
      ["shortlog", "按作者等维度汇总提交记录", "Group commit summaries by author or other identity"],
      ["show", "查看提交、标签或其他 Git 对象", "Inspect commits, tags, or other Git objects"],
      ["sparse-checkout", "让工作区只检出指定的部分文件", "Check out only selected parts of the working tree"],
      ["stage", "暂存文件变更，等同于 git add", "Stage file changes; a synonym for git add"],
      ["stash", "临时保存未提交的改动，稍后恢复", "Set uncommitted work aside for later"],
      ["status", "查看分支、暂存区和工作区状态", "Check branch, index, and working tree status"],
      ["submodule", "初始化、更新或查看子模块", "Set up, update, or inspect submodules"],
      ["switch", "切换或创建分支", "Change to or create a branch"],
      ["survey", "统计仓库规模（Git for Windows，已弃用）", "Measure repository scale (Git for Windows; deprecated)"],
      ["tag", "创建、查看、删除或验证标签", "Create, inspect, remove, or verify tags"],
      ["worktree", "为同一仓库管理多个工作区", "Manage multiple working trees for one repository"],
    ],
  },
  {
    id: "management", label: ["配置与管理", "Configuration & management"], commands: [
      ["config", "读取或修改 Git 配置", "Read or change Git settings"],
      ["fast-export", "将仓库历史导出为适合迁移的数据流", "Serialize Git history for transfer or conversion"],
      ["fast-import", "从数据流批量导入仓库历史", "Import repository history from a data stream"],
      ["filter-branch", "按规则批量改写分支历史", "Rewrite branch history with filters"],
      ["mergetool", "启动外部工具处理合并冲突", "Launch a merge tool to resolve conflicts"],
      ["pack-refs", "将引用打包以提高访问效率", "Consolidate refs for efficient access"],
      ["prune", "删除不再被引用的对象", "Remove unreachable objects from the object database"],
      ["reflog", "查看或管理引用的本地变更记录", "Inspect or manage local ref update logs"],
      ["refs", "查询或维护引用存储", "Inspect or maintain the ref storage"],
      ["remote", "管理远程仓库地址和跟踪关系", "Manage configured remotes and their tracking settings"],
      ["repack", "重新打包对象以优化存储", "Reorganize objects into packfiles"],
      ["replace", "设置或管理对象的替换引用", "Manage refs that substitute one object for another"],
    ],
  },
  {
    id: "inspection", label: ["检查与诊断", "Inspection & diagnostics"], commands: [
      ["annotate", "标注文件各行对应的提交信息", "Annotate file lines with their revision information"],
      ["blame", "查看文件每一行最后由谁在哪个提交中修改", "Find the revision and author responsible for each line"],
      ["bugreport", "收集提交 Git 问题报告所需的信息", "Gather information for reporting a Git bug"],
      ["count-objects", "统计对象数量和磁盘占用", "Report object counts and storage usage"],
      ["diagnose", "将 Git 诊断信息打包为 ZIP", "Save diagnostic information in a ZIP archive"],
      ["difftool", "用外部对比工具查看差异", "Open changes in a configured diff tool"],
      ["fsck", "检查对象的完整性和引用关系", "Check object integrity and connectivity"],
      ["gitweb", "通过网页浏览 Git 仓库的 CGI 程序", "Serve a web interface for browsing Git repositories"],
      ["help", "查看命令手册及帮助主题", "Look up command manuals and help topics"],
      ["instaweb", "临时启动 gitweb 浏览当前仓库", "Launch a temporary gitweb view of the repository"],
      ["merge-tree", "计算合并结果，不改动工作区和暂存区", "Compute a merge without updating the working tree or index"],
      ["rerere", "记录并复用以前的冲突解决方案", "Record and reuse prior conflict resolutions"],
      ["show-branch", "比较多个分支及其提交历史", "Inspect the relationship between branch histories"],
      ["verify-commit", "验证提交的签名", "Validate signatures on commits"],
      ["verify-tag", "验证标签的签名", "Validate signatures on tags"],
      ["version", "显示 Git 版本和可选的构建信息", "Print Git version and optional build details"],
      ["whatchanged", "显示带文件变化的提交历史（旧式命令）", "Show history with file changes (legacy command)"],
    ],
  },
  {
    id: "interop", label: ["补丁协作与其他版本库", "Patches & other VCS"], commands: [
      ["archimport", "从 GNU Arch 导入仓库", "Migrate a GNU Arch repository to Git"],
      ["cvsexportcommit", "将一个 Git 提交导出到 CVS 工作区", "Export a Git commit to a CVS checkout"],
      ["cvsimport", "从 CVS 导入历史", "Import history from CVS"],
      ["cvsserver", "为 Git 仓库模拟 CVS 服务端", "Emulate a CVS server backed by Git"],
      ["imap-send", "将补丁邮件发送到指定的 IMAP 文件夹", "Place patch emails in an IMAP mailbox"],
      ["p4", "在 Git 和 Perforce 之间导入或提交变更", "Transfer changes between Git and Perforce"],
      ["quiltimport", "将 Quilt 补丁序列导入当前分支", "Import a Quilt patch series into the current branch"],
      ["request-pull", "生成一份供对方拉取的变更摘要", "Prepare a summary asking someone to pull changes"],
      ["send-email", "通过邮件发送补丁序列", "Send a patch series by email"],
      ["svn", "在 Git 和 Subversion（SVN）之间同步变更", "Exchange revisions with a Subversion (SVN) repository"],
    ],
  },
  {
    id: "plumbing-write", label: ["底层 · 对象与索引操作", "Plumbing · Object & index operations"], commands: [
      ["apply", "直接将补丁应用到文件或暂存区，不创建提交", "Apply a patch to files or the index without committing"],
      ["checkout-index", "将暂存区里的文件写入工作区", "Write paths from the index to the working tree"],
      ["commit-graph", "读写或校验提交图文件", "Read, write, or verify commit-graph files"],
      ["commit-tree", "由树对象及父提交创建提交对象", "Build a commit object from a tree and its parents"],
      ["hash-object", "计算对象 ID，也可将内容写入对象库", "Compute an object ID and optionally store the object"],
      ["index-pack", "为已有对象包建立索引", "Index an existing object pack"],
      ["merge-file", "对单个文件执行三方合并", "Perform a three-way merge on file contents"],
      ["merge-index", "对暂存区中需要合并的条目运行合并程序", "Run a merge program for index entries needing resolution"],
      ["mktag", "根据输入数据创建并校验标签对象", "Create a validated tag object from input"],
      ["mktree", "根据条目列表创建树对象", "Build a tree object from a list of entries"],
      ["multi-pack-index", "维护跨多个对象包的索引", "Maintain an index spanning multiple packfiles"],
      ["pack-objects", "将指定对象写入对象包", "Write selected objects into a packfile"],
      ["prune-packed", "移除已经存在于包中的松散对象", "Drop loose copies of objects already packed"],
      ["read-tree", "将树对象内容读入暂存区", "Populate the index from tree objects"],
      ["replay", "直接重放提交，不需要检出工作区", "Replay commits without checking out a working tree"],
      ["symbolic-ref", "读取、设置或删除符号引用", "Read, set, or remove a symbolic ref"],
      ["unpack-objects", "从对象包读取并解包对象", "Extract objects from a pack"],
      ["update-index", "直接修改暂存区的索引条目", "Modify entries in the index directly"],
      ["update-ref", "安全地更新或删除引用", "Update or delete refs with checks"],
      ["write-tree", "根据当前暂存区创建树对象", "Write a tree object representing the current index"],
    ],
  },
  {
    id: "plumbing-read", label: ["底层 · 对象与引用查询", "Plumbing · Object & ref queries"], commands: [
      ["cat-file", "查询对象的类型、大小或内容", "Query an object's type, size, or contents"],
      ["cherry", "查找尚未以等价补丁进入上游的提交", "Find commits with no equivalent patch upstream"],
      ["diff-files", "比较工作区文件和暂存区索引", "Compare the working tree against the index"],
      ["diff-index", "比较树与工作区或暂存区", "Compare a tree against the working tree or index"],
      ["diff-pairs", "批量对比预先列出的文件对", "Diff pairs of files described by input records"],
      ["diff-tree", "比较两个树对象的内容", "Compare contents between two trees"],
      ["for-each-ref", "按指定格式遍历、排序和筛选引用", "Filter, order, and format a list of refs"],
      ["for-each-repo", "在配置的多个仓库中逐个运行 Git 子命令", "Run a Git subcommand across configured repositories"],
      ["format-rev", "按指定模板格式化修订信息", "Format revision information using a template"],
      ["get-tar-commit-id", "从 Git 生成的 TAR 归档中读取提交 ID", "Recover the commit ID stored in a Git-generated TAR archive"],
      ["last-modified", "查询各路径最后一次修改对应的提交", "Find the most recent modifying commit for each path"],
      ["ls-files", "列出索引和工作区中的文件信息", "List file information from the index and working tree"],
      ["ls-remote", "列出远程仓库公开的引用", "List refs advertised by a remote repository"],
      ["ls-tree", "列出树对象的条目", "List entries in a tree object"],
      ["merge-base", "查找适合作为合并基点的共同祖先", "Find common ancestors suitable as merge bases"],
      ["name-rev", "用已有引用为提交生成可读名称", "Name commits relative to existing refs"],
      ["pack-redundant", "查找可由其他对象包替代的冗余包", "Identify packfiles whose objects are already covered by other packs"],
      ["repo", "以便于脚本使用的格式查询仓库信息", "Query repository information in a script-friendly format"],
      ["rev-list", "按范围和筛选条件遍历提交", "Walk commits using revision ranges and filters"],
      ["rev-parse", "解析修订名、参数或仓库路径", "Resolve revision names, arguments, or repository paths"],
      ["show-index", "查看对象包索引中的条目", "Display the entries in a pack index"],
      ["show-ref", "列出或验证本地引用", "List or verify local refs"],
      ["unpack-file", "将 Blob 的内容写到临时文件", "Write a blob's contents to a temporary file"],
      ["var", "显示 Git 的逻辑变量值", "Print a Git logical variable"],
      ["verify-pack", "检查对象包和索引文件是否有效", "Check the validity of a packfile and its index"],
    ],
  },
  {
    id: "transport", label: ["底层 · 仓库同步", "Plumbing · Repository sync"], commands: [
      ["daemon", "启动 Git 原生协议服务", "Serve repositories over the native Git protocol"],
      ["fetch-pack", "从远程获取打包的对象", "Download packed objects from a remote"],
      ["http-backend", "提供 Git 的 HTTP 服务端接口", "Provide the server side of Git over HTTP"],
      ["send-pack", "向远程发送对象和引用更新", "Send objects and ref updates to a remote"],
      ["update-server-info", "生成供静态 HTTP 传输使用的仓库信息", "Generate repository metadata for dumb HTTP clients"],
    ],
  },
  {
    id: "transport-helpers", label: ["底层 · 传输辅助", "Plumbing · Transport helpers"], commands: [
      ["http-fetch", "通过 HTTP 下载仓库对象", "Retrieve Git objects over HTTP"],
      ["http-push", "使用旧式 HTTP 传输上传对象", "Upload objects using dumb HTTP transport"],
      ["receive-pack", "在服务端接收推送并更新引用", "Accept a push and update refs on the server"],
      ["shell", "仅允许 Git 相关操作的受限 SSH 登录 Shell", "Restrict an SSH login to Git-related operations"],
      ["upload-archive", "为远程归档请求生成文件包", "Serve archives requested by remote clients"],
      ["upload-pack", "响应克隆或获取请求，发送对象包", "Serve packed objects to cloning or fetching clients"],
    ],
  },
  {
    id: "helpers", label: ["底层 · 脚本与内部辅助", "Plumbing · Script & internal helpers"], commands: [
      ["check-attr", "查询文件匹配的 Git 属性", "Query Git attributes that apply to paths"],
      ["check-ignore", "找出忽略规则及其来源", "Explain which ignore rules apply to paths"],
      ["check-mailmap", "按 mailmap 规范化姓名和邮箱", "Resolve canonical identities using mailmap"],
      ["check-ref-format", "校验引用名格式", "Validate the syntax of a ref name"],
      ["column", "将文本按多列排版", "Lay out input text in columns"],
      ["credential", "查询、保存或删除 Git 认证凭据", "Query, save, or erase Git credentials"],
      ["credential-cache", "在内存中临时缓存凭据", "Keep credentials temporarily in memory"],
      ["credential-store", "在本地文件中保存明文凭据", "Persist credentials in an unencrypted local file"],
      ["fmt-merge-msg", "根据输入生成合并提交说明", "Compose a merge commit message from input"],
      ["hook", "运行 Git 仓库钩子", "Run Git repository hooks"],
      ["interpret-trailers", "解析或编辑提交说明末尾的结构化字段", "Parse or edit structured trailers in commit messages"],
      ["mailinfo", "从邮件中提取补丁和提交说明", "Extract a patch and commit message from email"],
      ["mailsplit", "将邮箱文件拆分成独立邮件", "Split a mailbox into individual messages"],
      ["merge-one-file", "供 merge-index 使用的单文件合并程序", "Merge one file on behalf of merge-index"],
      ["patch-id", "计算用于识别等价补丁的 ID", "Compute an identifier for patch equivalence"],
      ["sh-i18n", "为 Git Shell 脚本提供本地化辅助", "Provide localization functions for Git shell scripts"],
      ["sh-setup", "为 Git Shell 脚本提供通用初始化", "Provide shared setup for Git shell scripts"],
      ["stripspace", "清理多余空白行及行尾空格", "Clean up extra blank lines and trailing whitespace"],
      ["url-parse", "按 Git 的规则解析 URL 组成部分", "Parse URL components using Git's rules"],
    ],
  },
] as const satisfies readonly CommandGroup[];

const standalone = new Set(["gitk", "gitweb", "scalar"]);
const dashed = new Set(["shell", "sh-i18n", "sh-setup"]);

export function gitCommandName(name: string): string {
  if (standalone.has(name)) return name;
  return `${dashed.has(name) ? "git-" : "git "}${name}`;
}

export const GIT_COMMAND_COUNT = GIT_COMMAND_GROUPS.reduce((total, group) => total + group.commands.length, 0);

type CommandName = (typeof GIT_COMMAND_GROUPS)[number]["commands"][number][0];
type CommandUsage = readonly [args: string, ...description: Labels];
type CommandUsages = Partial<Record<CommandName, readonly CommandUsage[]>>;

// Common, copyable forms, not a full matrix of options and operands.
const usageByCommand: Readonly<Partial<Record<string, readonly CommandUsage[]>>> = {
  branch: [
    ["--all", "列出本地分支及远程跟踪分支", "List local and remote-tracking branches"],
  ],
  clone: [
    ['--depth=1 "<repository-url>"', "浅克隆，只下载一层提交历史；复制后请替换 URL", "Make a depth-one shallow clone; replace the URL before use"],
    ['--filter=blob:none "<repository-url>"', "部分克隆，按需下载文件对象；需要服务端支持，使用前替换 URL", "Defer downloading file blobs; requires server support. Replace the URL before use"],
    ['--recurse-submodules "<repository-url>"', "克隆时一并初始化并检出子模块；使用前替换 URL", "Also initialize and check out submodules; replace the URL before use"],
  ],
  diff: [
    ["--staged", "查看已暂存、即将提交的改动", "Inspect changes staged for the next commit"],
    ["--stat", "只查看文件改动量统计", "Show a summary of how much each file changed"],
  ],
  fetch: [
    ["--unshallow", "补齐浅克隆缺失的历史：远端历史完整时，将浅仓库转为完整仓库", "Fetch missing history and convert a shallow clone to a complete clone if the source has full history"],
    ["--deepen=50", "从当前浅克隆边界向历史深处再获取 50 层提交", "Extend history by 50 commits from the current shallow boundary"],
    ["--depth=50", "从远程分支最新提交起设置深度为 50，可能加深或缩短现有浅克隆历史", "Set depth to 50 from remote tips, potentially deepening or shortening shallow history"],
    ["--all", "依次获取已配置的远程仓库，跳过设置为不参与此操作的远程", "Fetch configured remotes except those marked to skip this operation"],
    ["--prune", "删除远端已不存在的本地远程跟踪引用", "Remove local remote-tracking refs that no longer exist on the remote"],
    ["--tags", "额外获取远程仓库的所有标签", "Also fetch all tags from the remote"],
    ["--dry-run", "预览将发生的获取操作，不实际更新", "Preview the fetch without applying updates"],
  ],
  log: [
    ["--oneline", "将每个提交压缩成一行显示", "Display each commit on one line"],
    ["--graph --oneline --all", "用简洁的提交图查看分支和合并关系", "Visualize branch and merge history as a compact graph"],
  ],
  pull: [
    ["--ff-only", "仅允许快进更新，本地与远端分叉时停止", "Update only if the current branch can fast-forward"],
    ["--rebase", "获取远程更新后，将本地提交变基到远端历史上", "Fetch, then rebase local commits onto the upstream history"],
  ],
  "rev-parse": [
    ["--is-shallow-repository", "检查当前仓库是不是浅克隆，输出 true 或 false", "Print true or false to indicate whether the repository is shallow"],
    ["--show-toplevel", "输出当前工作区的根目录", "Print the root directory of the working tree"],
  ],
  status: [
    ["--short", "简洁显示工作区和暂存区状态", "Show working tree and index status in short form"],
    ["--short --branch", "简洁显示状态，并附上分支及跟踪信息", "Show short status with branch and tracking information"],
  ],
} satisfies CommandUsages;

const noUsages: readonly CommandUsage[] = [];
const searchTokens = (text: string) => text.toLowerCase().split(/[\s=]+/).filter(Boolean);

export function filterGitCommands(query: string, category = "", favorites?: ReadonlySet<string>) {
  const normalized = query.trim().toLowerCase();
  const invocation = /^git[\s-]+(\S+)(?:\s+(.+))?$/.exec(normalized);
  const terms = searchTokens(invocation ? invocation[2] ?? "" : normalized);
  const matches = (text: string) => {
    const haystack = text.toLowerCase().replace(/=/g, " ");
    return terms.every(term => haystack.includes(term));
  };
  return GIT_COMMAND_GROUPS.flatMap((group: CommandGroup) => {
    if (category && group.id !== category) return [];
    const commands = group.commands.flatMap(([name, zh, en]) => {
      if (favorites && !favorites.has(name)) return [];
      if (invocation && !name.startsWith(invocation[1])) return [];
      const baseMatches = invocation ? terms.length === 0 : matches(`${gitCommandName(name)} git-${name} ${zh} ${en}`);
      const available = usageByCommand[name] ?? noUsages;
      const usageMatches = terms.length > 0 ? available.filter(([args, usageZh, usageEn]) =>
        matches(`${gitCommandName(name)} ${args} ${usageZh} ${usageEn}`)) : noUsages;
      if (!baseMatches && usageMatches.length === 0) return [];
      return [{
        name, zh, en,
        usages: usageMatches.length > 0 ? usageMatches : available,
        expandUsages: invocation?.[1] === name ||
          (usageMatches.length > 0 && (!baseMatches || usageMatches.length < available.length)),
      }];
    });
    return commands.length > 0 ? [{ ...group, commands }] : [];
  });
}
