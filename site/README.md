# GitMgr 落地页

独立静态站点，参考 Oil Git 首页的「字标 → 产品演示 → 功能 → 下载」结构，按本地 Oil UI 轻路径完成设计与截图检查。产品演示是 HTML / CSS 模拟界面，不访问 GitHub API、不读取本机仓库，也不会启动下载。

## 本地预览

可以直接打开 `site/index.html`。也可以在项目根目录用 Python 3 启动本地静态服务：

```powershell
py -3 -m http.server 4173 --bind 127.0.0.1 --directory site
```

浏览器打开 `http://127.0.0.1:4173/`。不需要安装前端依赖或构建桌面应用。

## 发布及维护

- 将 `site/` 作为静态站点的发布根目录。样式、图标与脚本都用相对路径，也可部署在项目子路径下。
- GitHub Pages 使用 **Settings → Pages → Source → GitHub Actions**。推送到 `main` 后，只要 `site/` 或 Pages 工作流有改动，`.github/workflows/pages.yml` 就会上传 `site/` 并直接发布；也可以在 **Actions → Deploy landing page → Run workflow** 手动从 `main` 发布。不需要切换或维护 `gh-pages` 分支，也不需要配置个人访问令牌。
- 下载区当前指向项目的 Releases 列表，不假设已有安装包。发布 Windows 安装程序后再填入核实过的资产链接；如提供备用下载地址，同时标明版本和可信 SHA-256。
- `index.html` 是内容和演示示例，`style.css` 管理响应式布局与动效，`demo.js` 负责鼠标、触控、键盘切换及下载流程模拟。修改后检查桌面、手机、键盘导航及系统减少动画设置。
