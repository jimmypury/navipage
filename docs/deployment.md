# 部署与验收

Jimmy’s Navi v2.2.0 开发版沿用静态托管，主页放在域名根路径。站点不需要 Node 或 Python 后端。Node 用于运行测试，Python 可选用于本地预览。当前 GitHub 仓库的 `main` 推送会触发 Cloudflare Workers Builds，合入生产分支前先在独立目录验收。

## 本地预览

在仓库根目录运行以下命令，用浏览器打开 <http://127.0.0.1:8000/>。不要用 `file://` 打开页面，浏览器需要经 HTTP(S) 加载 ES 模块和配置。按 Ctrl+C 结束本地服务。

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

## 发布清单

| 发布路径 | 内容和验证方法 |
| --- | --- |
| `index.html` | 页面入口，确认 Vue、SortableJS 加载完成后再执行 `js/app.js` |
| `js/` | 复制整个目录，含所有 `.mjs`。每个脚本应返回 200 和 `text/javascript` 或 `application/javascript` |
| `css/` | 复制整个目录，样式表应返回 200 和 `text/css` |
| `assets/` | 包含 `fa-4.7.json`，中文图标检索依赖此目录。缺失时仍可选择内置类名 |
| `configs/` | 包含开发、二次元与游戏和三套旧预设。检查 `application/json`、内容和预设切换 |
| `favicon.png`、`robots.txt`、`sitemap.xml` | 站点图标与爬虫相关文件。换域名时检查其中的站点地址 |

使用 Cloudflare Workers 从仓库根目录发布时，`.assetsignore` 用于排除测试样例、开发文档、脚本和本地文件。上线后确认这些目录没有暴露。其他托管平台建议只上传清单内的文件，尤其勿公开配置备份。

当前入口使用 `https://cdn.jimmyho.net` 上的 Vue 3.3.4、SortableJS 1.15.0、Bootstrap 3.3.7 和 Font Awesome 4.7.0。检查字体文件、跨域响应头和 CSP。页面使用 Vue 的浏览器模板编译器。若部署环境禁止运行时编译，需要先预编译模板。自选的远程图标和背景会联系对应主机，HTTP 资源在 HTTPS 站点上可能被拦截。页面保留原站点的 Google Analytics 页面访问统计。统一搜索的本地匹配和书签解析本身不发出网络请求。

## 在干净的目录验收

### Node 测试

```bash
node --test tests/*.test.mjs
```

### 可选的 Chromium 整页测试

在有 Chromium 和 npm 的机器上，从仓库根目录在同一个终端运行以下命令。若 Chromium 不在 `PATH` 中，将 `CHROMIUM_PATH` 改成本机可执行文件路径。

```bash
qa_dir="$(mktemp -d)"
npm install --prefix "$qa_dir" --ignore-scripts playwright-core@1.56.1 vue@3.3.4 sortablejs@1.15.0 bootstrap@3.3.7 font-awesome@4.7.0
export NAVI_TEST_MODULES="$qa_dir/node_modules"
export CHROMIUM_PATH="$(command -v chromium)"
mkdir "$qa_dir/public"
cp -R index.html favicon.png robots.txt sitemap.xml css js assets configs "$qa_dir/public/"
NAVI_SITE_ROOT="$qa_dir/public" NAVI_BENCH=1 node tests/browser.mjs
```

`tests/browser.mjs` 在 `127.0.0.1` 随机端口启停测试站点，使用独立浏览器上下文。测试拦截 CDN 和外部请求，通过本地依赖提供相同版本的脚本、样式及字体。省略 `NAVI_SITE_ROOT` 可直接测试工作区。`NAVI_SCREENSHOTS` 指定截图目录。省略 `NAVI_BENCH` 可跳过性能测试。

### 本轮验收记录

2026-12-30 在 Linux x86_64、Intel i5-14600KF、Node 26.15.1、无头 Chromium 158 环境进行。页面采用中文字体。以下性能值为单机测量，实际耗时取决于设备、数据和缓存。

| 场景 | 结果 |
| --- | --- |
| 独立发布目录 | 页面、模块、图标目录、内置预设可用。整页测试通过 |
| 1440 × 900 开发预设，全部展开 | 普通模式完整可见 35 条，紧凑模式 48 条，增加约 37% |
| 搜索输入到下一帧，分别采样 50 次 | 开发预设 291 条和合成 1,000 条的 P95 均约 17 毫秒，低于 50 毫秒目标 |
| 10,000 条合成书签 | 解析约 23 毫秒，生成合并计划约 18 毫秒，校验约 19 毫秒，写入约 8 毫秒。重新载入并显示 10,000 条约 654 毫秒 |
| 回归测试 | 覆盖引擎清空后新增、别名和网络搜索分流、图片调整、折叠、图标、反复切换编辑、跨模块拖放、单条删除、导入导出、存储保护 |
| 升级和回滚 | 五套预设分别经 v2.1.1 与新版本的配置逻辑往返，原备份和兼容副本均可恢复旧字段 |

### 生产发布前仍需单独验证

- [ ] 用真实 Chrome、Edge、Firefox 导出的脱敏书签和收藏栏拖拽复测。当前使用手工构造的格式样例与模拟外部 `DataTransfer`，页内拖拽使用 Chromium 鼠标操作。
- [ ] 在桌面真实输入法及 iOS Safari、Android Chrome 上验证候选确认、快捷键、触控滚动、文件选择和下载。375 × 812 视口检查覆盖布局，未覆盖真机行为。
- [ ] 在线确认真实 CDN、字体、MIME、缓存和主域名配置。更新时整批切换资源，入口及没有内容摘要的模块和 JSON 建议使用 `Cache-Control: no-cache`。抽查旧数据和空白浏览器两种初始状态。

## 上线检查与故障定位

将 `site` 设为目标域名，再检查状态码、内容类型和缓存头。

```bash
site=https://navi.jimmyho.net
curl -fsSI "$site/js/app.mjs"
curl -fsSI "$site/assets/fa-4.7.json"
curl -fsSI "$site/configs/default.json"
```

| 症状 | 处理 |
| --- | --- |
| 页面空白或模块加载被拒绝 | 核对脚本路径、CDN、CSP 和 `.mjs` 类型。禁止用返回首页的规则掩盖模块或 JSON 的 404 |
| 页面下的预设、图标不可用 | 检查资源清单和缓存。若挂在子路径，需调整根绝对路径和模块资源的解析基准，再在目标路径验证 |
| 迁移后收藏消失 | 检查协议、域名、端口。回到原来源导出后再导入。不要先清除站点数据 |
| 页面暂停写入或空间不足 | 先下载原文和本页数据，按[配置恢复流程](configuration.md)操作。背景图可缩小后再试 |

## 回滚

1. 升级前在浏览器导出旧备份，保存在站点存储之外。回滚前另存当前新版导出或可恢复的原文。
2. 优先使用旧备份。若没有，保留新版原件并另做兼容副本。副本提取 `searchEngines`、`selectedSearchEngineId`、`modules`、`bgColor`、`bgImageUrl`、`bgImageData` 和 `bgOpacity`。从各模块移除 `collapsed`，从各链接移除 `aliases`。
3. 在独立来源运行旧版，验证备份导入、刷新、导出均正常。原文已损坏且不能转换时，先保存原文并恢复可用记录，暂停覆盖。
4. 整体切回 `v2.1.1`（`7a027ce`）静态资源，刷新缓存，在原来源导入已验证的备份。核对模块、链接、选中引擎和背景。使用升级前备份时，需要另迁升级后新增的收藏。保留新版备份供恢复主题、紧凑布局、别名、折叠、遮罩和模糊设置。
