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
- 如果使用 GitHub Pages，从 `site/` 发布应将 **Settings → Pages → Source** 设为 **GitHub Actions**，并在 Pages 工作流中把 `site/` 作为上传的 artifact 目录。分支发布模式只能选仓库根目录或 `/docs`，不能直接选 `/site`。私有仓库能否启用 Pages 取决于帐号的套餐与权限；启用前请确认网站允许的可见范围。
- 下载区当前指向项目的 Releases 列表，不假设已有安装包。发布 Windows 安装程序后再填入核实过的资产链接；如提供备用下载地址，同时标明版本和可信 SHA-256。
- `index.html` 是内容和演示示例，`style.css` 管理响应式布局与动效，`demo.js` 负责鼠标、触控、键盘切换及下载流程模拟。修改后检查桌面、手机、键盘导航及系统减少动画设置。
