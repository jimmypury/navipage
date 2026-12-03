# Jimmy's Navi 仓库地图

## Responsibility

本仓库实现一个纯静态的个人导航首页：统一搜索框可切换搜索引擎，链接按模块展示，并支持在浏览器中编辑、拖拽排序、自定义背景以及导入/导出配置。页面无需后端应用服务，部署入口为 `index.html`。

## Root Assets

| 文件 | 职责 |
| --- | --- |
| `index.html` | 单页入口与 Vue 模板；包含搜索区、链接模块、悬浮菜单、设置及编辑模态框，并加载全部本地和第三方前端资源。 |
| `favicon.png` | 站点图标，由 `index.html` 的 `<link rel="icon">` 引用。 |
| `robots.txt` | 声明站点地图地址 `https://navi.jimmyho.net/sitemap.xml`。 |
| `sitemap.xml` | 发布站点首页的 sitemap 条目。 |
| `.slim/codemap.json` | codemap 工具生成的文件哈希状态，用于后续变更检测；不是应用运行时依赖。 |

## Design

- **无构建静态架构**：仓库没有 `package.json` 或构建脚本。HTML、CSS、JavaScript 和 JSON 可直接由静态 HTTP 服务器托管；启动时的默认配置和预设加载都使用 `fetch`，不宜通过 `file://` 打开页面验证完整功能。测试使用 Node 内置的 `node:test` 与 `node:assert/strict`，无第三方测试框架，运行方式为 `node --test tests/*.test.mjs`。
- **单页 Options API**：`js/app.js` 使用全局 `Vue.createApp` 创建应用并挂载到 `#app`。`index.html` 负责声明式模板与事件绑定，脚本集中保存业务状态、编辑暂存和界面状态。
- **分层呈现**：Bootstrap 提供容器、网格、按钮等基础样式，Font Awesome 提供图标，`css/index.css` 实现本地布局、状态样式与响应式补充。
- **浏览器端持久化**：搜索引擎、模块、背景及选中引擎保存在 `localStorage["naviConfig"]`；SortableJS 只在编辑模式驱动拖拽排序。读写 `localStorage` 被浏览器拒绝（如禁用站点存储）时不会中止启动：读取失败视同没有本地配置，写入失败则配置仅在当前页面有效。
- **版本常量**：`VERSION.APP` 与 `VERSION.CONFIG_EXPORT` 当前均为 `2.0.0`，分别用于页脚展示和配置导出快照。

## Flow

1. 浏览器打开 `index.html`，先加载 Bootstrap、Font Awesome 和本地 CSS，再加载 Vue 3.3.4、SortableJS 1.15.0 与 `/js/app.js`。
2. Vue 挂载后，`mounted()` 先 `await loadConfig()`，待配置就位后再依次执行 `initSortable()`、`updateExportedConfig()` 和 `applyBackground()`。
3. 启动配置优先读取 `localStorage["naviConfig"]`；没有有效本地配置时，`loadDefaultConfig()` 请求 `configs/default.json`（开发预设）作为默认配置。请求失败或 JSON 无法解析时回退到 `js/app.js` 内置的小型搜索引擎、模块和背景默认值，不会白屏。这份内置回退带有临时的 `isFallback` 标记：只要用户没有修改它，下次启动会重新请求默认配置；用户在回退状态下编辑后，它就作为普通配置保留。其余 `configs/*.json` 是用户主动选择的预设，不参与自动启动加载。
   - 启动请求在途时，若用户已明确加载预设或导入配置，晚到的启动结果（无论成功或失败）会被丢弃，不会覆盖或持久化用户的选择。
   - 本地配置、默认响应、预设和导入的 JSON 在写入状态前都会校验结构：`searchEngines` 与 `modules` 若提供则必须是数组，缺省字段维持内置回退；非数组值不会进入渲染状态。
4. 模板根据 `searchEngines` 和 `modules` 渲染页面。搜索引擎与模块的深度 watch 自动保存变更；选中引擎的 watch 保存选择；背景由 `applyBackground()` 显式应用并保存。
5. 搜索表单按当前引擎拼接查询 URL；普通导航使用链接自身的 `url`。编辑模式开放增删改和拖拽，设置窗口支持背景、JSON 导入/导出及五个预设按钮。

## Integration

- **第三方 CDN**：Vue、SortableJS、Bootstrap、Font Awesome 以及旧版 IE 条件资源来自 `cdn.jimmyho.net`；页面另加载 Google Analytics。
- **浏览器 API**：使用 `localStorage`、`fetch`、`FileReader`、`Blob`、对象 URL、`confirm`/`alert` 和 DOM 样式/类操作。
- **配置交换**：导出文件包含运行时配置、`version` 与 `exportDate`；文本导入、文件导入和预设加载最终都替换当前业务配置并持久化。
- **部署约定**：本地资源使用根路径 `/css/index.css`、`/js/app.js` 和 `/favicon.png`，预设请求使用相对路径 `configs/<key>.json`。

## Repository Directory Map

| Directory | Responsibility |
| --- | --- |
| `configs/` | 存放五个静态 JSON 预设：开发（`default`）与生活（`life`）两套高覆盖配置，以及 `default_old`、`minimal_old`、`full_old` 三个旧配置快照及其背景、引擎、模块数据；`default.json` 同时是启动时的默认配置。详见 `configs/codemap.md`。 |
| `css/` | 定义导航页的本地布局、视觉状态、编辑控件、模态框、悬浮菜单与响应式样式；当前只有 `css/index.css` 一个文件，由 `index.html` 直接引用。 |
| `js/` | 实现 Vue 应用状态、初始化、搜索导航、编辑拖拽、背景、持久化及配置交换；当前只有 `js/app.js` 一个文件，由 `index.html` 直接引用。 |
| `tests/` | Node 内置 `node:test` 测试（`app-presets.test.mjs` 校验启动与加载行为，`presets.test.mjs` 校验五份配置的结构与迁移完整性）；`tests/fixtures/` 存放 Font Awesome 4.7.0 图标白名单等静态测试数据。 |
