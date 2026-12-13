# GitMgr · 仓库工作台

面向 Windows 的 Git / SVN 工作副本与 GitHub 资源管理器。基于 Rust、Tauri 2、Vue 3、TypeScript、Pinia 和 Vite；部分仓库操作面板使用 Naive UI。运行时不调用 GitHubDownloader 的 PowerShell 脚本，也不依赖三个原项目的路径。

## 先用起来

- 运行 `src-tauri\target\release\gitmgr.exe`，或用 `src-tauri\target\release\bundle\nsis\` 下的安装包。运行需要 WebView2；Git 管理和克隆需要 `git.exe`，下载需要 Windows 的 `curl.exe`，管理 SVN 才需要 SVN 客户端。发布版无需 Node 或 Rust。
- **仓库总览**：添加一个工作副本、扫描目录，或将文件夹拖入窗口；可按名称、分组或路径搜索，并用类型和分组下拉框筛选；点击仓库进入详情。仓库目录的「查看」菜单可切换大图标、中图标、小图标、列表、详细信息和平铺，重启后保留上次选择。单击名称、类型、状态、分组或路径可排序，再次单击切换升序 / 降序；切换查看方式不会改变排序。
- **工作副本**：拖动列表和详情之间的分隔线可调整列表宽度，双击恢复默认，宽度独立保存。查看状态、分支、diff、日志，拉取或批量更新，勾选文件提交/推送；处理 Git / SVN 文本冲突，保留工作文件快照校验和已暂存文件保护。支持 VS Code、终端、资源管理器及托盘。按 `Ctrl+P` 打开命令面板。
- **获取中心**：填 `owner/repo` 或 GitHub 仓库 URL，选择保存目录，支持浅克隆、完整克隆（仅默认分支或所有分支）和先浅后补。成功后直接登记到仓库目录；补历史失败也保留已完成的浅克隆。「补历史」选已有的仓库目录，追加深度填 `0` 表示补全。Release 按 `latest` 或指定 Tag 列出附件，可多选顺序下载，也可直接粘贴附件 URL。
- **Git 命令汇总**：提供「全部命令」和「我的收藏」两个页签；命令按分类分组，可在当前页签内搜索。右键命令可加入或取消收藏，在「我的收藏」中集中查看；收藏保存在本地设置中。
- 默认关闭窗口会隐藏到托盘，后台任务继续；可在「设置 → 常规」改成直接退出，也可使用托盘菜单退出。任务记录支持搜索、重跑、打开位置及 CSV / JSON 导出。意外退出遗留的记录会显示「上次未完成」，由用户决定是否重跑。

## 侧栏与设置

- 左侧工作区导航可收起为图标栏。展开时拖动右边缘调整宽度，双击恢复默认；聚焦分隔线后也可用 ← / → 微调。宽度会保存，收起或重启后再展开会恢复上次的宽度。「设置」与收起按钮放在左下角。单击「设置」在右侧打开包含五个分类的滚动页面；悬停「设置」可从浮动菜单直达相应区块。键盘聚焦「设置」后，可用 ↓ 或 → 打开分类菜单。
- **常规**：简体中文、English 或跟随系统；选择启动页、是否启动到托盘、关窗行为；查看数据目录和自动更新记录。工具路径需要单独点击「保存工具路径」。语言切换覆盖导航、设置及主要页面，旧功能的部分详细提示和命令日志仍保留原文。
- **外观**：即时切换浅色、深色或跟随系统，选择强调色、纯色/柔雾/网格、背景色调、背景图片、字体和 85%–135% 缩放。背景图片在本地复制保存，不依赖原始图片路径（PNG / JPEG / WebP，最大 8 MiB）。
- **动画**：跟随系统、完整、减少或关闭工作台页面动效。**快捷键**：调整或关闭 Ctrl+P / Ctrl+K、Ctrl+逗号、Ctrl+1/2/3、Ctrl+Shift+R。**关于**：应用版本、技术栈和数据位置。

## 国内网络：先验证线路，再开始大任务

1. 打开 **获取中心 → 网络线路**。默认不经过第三方。已有本机代理可填写实际监听地址，例如 `http://127.0.0.1:7890`；不填则沿用命令行工具的代理环境。设置不改系统代理、Git 全局配置或其他软件。
2. 若官方线路不稳定，添加你信任的 HTTPS 前缀镜像，或点「填入旧工具的候选镜像」再检查。支持官方优先或镜像优先，按顺序切换。镜像会知道公开仓库名/资源地址；不要把私有仓库交给第三方。候选是配置示例而非可用性承诺。
3. 点 **检测 Git 线路**。它实际读取所填仓库的远端 HEAD（未填时使用公开示例），而非只测镜像首页。Git 能用不代表 Release API、网页或大附件也能用；Release 列表会依次尝试 API、附件网页，两者都失败时可粘贴附件直链。
4. 有 GitHub SSH 密钥时，可选 **Git 仅用官方 SSH 443**；需要在本机预先核对并信任主机指纹，不弹出接受未知主机提示，也不把该 Git 请求转交镜像。HTTP 代理字段不代理 SSH。Release 仍走自己配置的 HTTPS 线路。
5. 如果 Windows curl 明确报吊销服务不可用，可按需开启 **吊销服务不可达时继续**，仍验证证书，不使用 `--insecure`。设置在当前会话即时用于获取任务；「保存线路与当前目录」使其跨启动生效。工作副本中的常规 pull/push 仍使用 Git 自己的网络配置，不经第三方下载镜像。

### 完整性和弱网恢复

- 优先用 Release 摘要；未提供摘要时，附件列表里如有同名 `.sha256` 就读取并比对。直链可手填可信 SHA256。没有预期摘要时，只显示「仅计算，未比对」；从同一第三方取得文件和摘要不能独立证明发布者身份。
- 有摘要的任务在目标目录的 `.gitmgr-<摘要>-single/multi` 保留中间数据；取消/断网后用同一目录和分段设置重跑即可复用。已知大小、至少 8 MiB 且有摘要时可开 6 路 Range；不支持分段时退回单连接。最终大小或摘要不符不会发布为目标文件，已有文件/仓库不覆盖。
- **无摘要时重试从头下载**，不拼接可能换过版本的内容。签名链接不进第三方镜像，也不保存到可重跑历史；过期后需粘贴新地址。仅处理 GitHub Release 及受支持的官方附件 CDN，未实现私有 Release 的 Token 登录。

## 数据与迁移

默认数据目录 `%APPDATA%\com.lhfly.gitmgr`；在程序同目录放一个名为 `portable` 的空文件，则下次启动使用同目录的 `data\`。`projects.json` 为仓库目录，`settings.json` 为管理偏好，`acquisition.json` 与 `transfers.json` 分别保存获取偏好和任务历史；已导入背景图片保存在 `wallpaper.image`。不会读取、迁移或覆盖旧工具的个人配置/下载历史。

如要复用 CodeMgr 清单，可重新扫描相同目录；也可在**两端退出且目标清单已备份**后只复制旧版 `projects.json` 到新数据目录。仓库本体不用搬。旧下载器的托盘完成气泡、定时清理临时文件、自动迁移历史不在此版中；大文件加速也改为按摘要和长度启用，不复刻原来的测速阈值。

## 开发与验证

Windows 开发需要 Node.js（本机验证 22.22）、pnpm、Rust MSVC 工具链、Visual Studio C++ 构建工具及 WebView2。

```powershell
pnpm install --frozen-lockfile
pnpm desktop       # 或双击 run-dev.bat；pnpm dev 仅运行 Vite
pnpm build         # 版本一致性、Vue / TS 类型检查、生产前端
pnpm test          # 项目管理前端回归
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
pnpm package       # 构建可执行文件及 NSIS 安装包
node scripts/smoke-wallpaper-windows.mjs # 打包后在隔离 WebView2 中回归仓库排序、设置导航、侧栏和背景图片
```

桌面开发只需启动一次，不用另开 `pnpm dev`。若提示 `localhost:1430` 被占用，先检查系统托盘或原开发终端；需要重启时，在原终端按 `Ctrl+C` 后再启动。启动检查不会自动关闭现有进程。

Git 集成测试使用 `PATH` 上的 `git` 自动创建临时仓库，不需要准备测试目录。安装 `svn` 和 `svnadmin` 后，可以单独运行离线 SVN 集成测试：

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib svn_text_conflict_in_temporary_repo -- --ignored
```

独立临时工作区/本地 HTTP 测试覆盖分段、回退、续传、损坏拒收和已有目标保护。另有两项显式联网 smoke test（在临时目录克隆并补历史、枚举并下载小型 Release 附件）：

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib acquire::tests::live -- --ignored
```

- `src/components/{Library,MainWindow,Acquisition}.vue`：总览、工作副本与获取中心。
- `src-tauri/src/acquire/`：GitHub 输入/线路策略、Git 与 curl 任务、分段与校验、Release 回退和历史。
- `src-tauri/src/{vcs,conflict_engine.rs,commands.rs,store.rs}`：来自 CodeMgr 的仓库内核与保护措施；独立应用标识和数据目录。
