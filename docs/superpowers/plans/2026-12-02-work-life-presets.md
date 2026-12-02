# Work / Life Presets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增高覆盖的开发与生活导航预设，保留三个 `_old` 旧预设，并让开发预设成为首次启动的默认配置。

**Architecture:** 继续使用静态 JSON + Vue Options API。开发预设复用 `configs/default.json` 路径，旧配置通过重命名保留；启动时异步获取该 JSON，网络或解析失败时使用 `app.js` 内置的小型默认数据兜底。

**Tech Stack:** 静态 HTML/CSS/JavaScript、Vue 3.3.4、JSON、Node.js 内置 `node:test` / `assert`，无新增依赖。

**Spec:** `docs/superpowers/specs/2026-12-01-work-life-presets-design.md`

## Global Constraints

- 预设键和显示顺序固定为 `default`（开发）、`life`（二次元与游戏）、`default_old`、`minimal_old`、`full_old`。
- 旧文件分别改名为 `configs/default_old.json`、`configs/minimal_old.json`、`configs/full_old.json`；除顶层 `name` 添加 `_old` 外，其余字段、链接和顺序保持原值。
- 新开发配置写入 `configs/default.json`，新生活配置写入 `configs/life.json`；模块和网站以设计文档的完整清单为准，不自行删减。
- 原旧预设的 60 个唯一链接标题必须能在 `default.json` 或 `life.json` 中找到；个人网站允许在两套新预设中重复。
- 两套新配置包含 `name`、`searchEngines`、`modules`、`bgColor`、`bgImageUrl`、`bgImageData`、`bgOpacity`、`selectedSearchEngineId`；Google 是首个搜索引擎和选中项。旧配置不补加字段，继续保持除 `name` 外的原始内容。
- 模块 ID 从 1 递增，链接 ID 在每个模块内从 1 递增；同一预设内不重复 URL，图标使用 Font Awesome 4.7.0 可用类名。
- 新链接使用官方或高质量社区的 canonical URL；旧链接可以升级为 HTTPS 或当前官方域名，但不得遗漏。
- 不新增 npm 依赖，不改变现有页面布局和交互。

## Review Focus

- 旧链接改名、拆分或 canonical 更新后可能被漏掉：Task 2 用旧 JSON 的全部 60 个唯一标题做集合检查。
- 大量手写 JSON 容易产生重复 ID、非法 URL 或重复链接：Tasks 1–2 用 schema 与唯一性测试覆盖。
- 首次启动的异步 fetch 可能晚于背景应用和导出快照：Task 3 检查 `mounted()` 的调用顺序。
- 默认配置请求失败或本地 JSON 损坏时不能白屏：Task 3 覆盖内置数据回退。
- 地区限制、反爬和文档改版可能让 canonical URL 失效：Tasks 1–2 对高风险条目做浏览器或 HTTP 抽查，并记录无法确认的地址。

---

### Task 1: 开发预设与旧配置保留

**Files:**
- Create: `tests/presets.test.mjs`
- Create: `tests/app-presets.test.mjs`
- Create: `configs/default.json`（原文件先重命名，再写入新开发配置）
- Rename: `configs/default.json` → `configs/default_old.json`
- Rename: `configs/minimal.json` → `configs/minimal_old.json`
- Rename: `configs/full.json` → `configs/full_old.json`
- Modify: `configs/*_old.json` 的顶层 `name`
- Modify: `js/app.js:48-53`

**Interfaces:**
- Consumes: 设计文档 Work 预设的 37 个模块及完整网站清单；旧配置的数据结构。
- Produces: 可解析的开发配置 `configs/default.json`；三个旧配置；`data().presets` 中按顺序排列的 `default`、`default_old`、`minimal_old`、`full_old`。

- [ ] **Step 1: 编写失败的配置与注册表测试**

在 `tests/presets.test.mjs` 中使用 `node:test` 和 `node:assert/strict`：
- 读取本任务生成的四份 JSON，验证共有顶层字段、数组字段、数值 ID、URL 可由 `new URL()` 解析、`iconType` 为 `fa` 或 `image`；旧配置按原始结构验证，不要求补加 `selectedSearchEngineId`。
- 验证模块 ID 和模块内链接 ID 连续递增，同一配置内 URL 不重复；仅对新开发配置验证 `selectedSearchEngineId` 指向首个 Google。
- 验证开发配置包含设计文档 Work 表中的全部 37 个模块标题。
- 验证三个旧配置的 `name` 分别为 `默认配置_old`、`极简配置_old`、`完整配置_old`。

在 `tests/app-presets.test.mjs` 中通过 `global.Vue = { createApp(options) { captured = options; return { mount() {} }; } }` 加载 `js/app.js`，直接检查 `captured.data().presets` 的键和顺序，不启动浏览器。

- [ ] **Step 2: 运行测试并确认 RED**

Run: `node --test tests/presets.test.mjs tests/app-presets.test.mjs`
Expected: FAIL；新 `default.json` / `*_old.json` 尚不存在，或注册表仍是旧三键。

- [ ] **Step 3: 重命名旧配置并编写开发配置**

先用 `mv` 完成三个 `_old` 重命名，只修改旧文件顶层 `name`。随后按设计文档编写新的 `configs/default.json`：名称为 `开发`，使用浅灰蓝纯色背景，完整覆盖 Work 表中的 37 个模块。迁移旧链接时保留旧标题；新增网站采用官方 canonical URL。所有链接使用明确的 Font Awesome 图标，避免空图标。

将 `js/app.js` 的 `presets` 改为本任务 Interfaces 中的四项，显示名称分别为 `开发`、`默认配置_old`、`极简配置_old`、`完整配置_old`。

- [ ] **Step 4: 运行测试并确认 GREEN**

Run: `node --test tests/presets.test.mjs tests/app-presets.test.mjs`
Expected: 全部 PASS，0 failures。

- [ ] **Step 5: 核对旧快照除名称外未变化**

Run:

```bash
for pair in 'default default_old' 'minimal minimal_old' 'full full_old'; do
  set -- $pair
  diff -u <(git show "HEAD:configs/$1.json" | sed '2s/"name": "\([^"]*\)"/"name": "\1_old"/') "configs/$2.json"
done
```

Expected: 三个 diff 均无输出，命令退出 0。

- [ ] **Step 6: 抽查高风险 URL**

检查 NVIDIA、Arm、Qualcomm、TI、STM32MPU、PMCAFF 等研究标记的地址。HTTP 403/405 可记录为反爬，不能据此删除；发现明确 404 或域名迁移时使用新官方地址。

- [ ] **Step 7: 提交本任务**

```bash
git add configs/default.json configs/default_old.json configs/minimal_old.json configs/full_old.json js/app.js tests/presets.test.mjs tests/app-presets.test.mjs
git commit -m "feat: add comprehensive development preset"
```

### Task 2: 生活预设与旧链接完整迁移

**Files:**
- Create: `configs/life.json`
- Modify: `tests/presets.test.mjs`
- Modify: `tests/app-presets.test.mjs`
- Modify: `js/app.js:48-53`

**Interfaces:**
- Consumes: Task 1 的配置 schema、测试辅助函数、开发配置和三个 `_old` 配置。
- Produces: `configs/life.json`；`data().presets` 的最终五键顺序 `default`、`life`、`default_old`、`minimal_old`、`full_old`。

- [ ] **Step 1: 添加失败的生活预设与旧链接覆盖测试**

扩展 `tests/presets.test.mjs`：
- 对 `life.json` 运行 Task 1 的相同 schema 和唯一性检查。
- 验证 Life 包含设计文档中的全部 14 个模块标题。
- 从三个 `_old` 文件收集所有唯一链接标题，断言每个标题都出现在新 `default.json` 或 `life.json` 中，预期旧标题集合大小为 60。

扩展 `tests/app-presets.test.mjs`，断言最终五键及显示名称：`开发`、`二次元与游戏`、`默认配置_old`、`极简配置_old`、`完整配置_old`。

- [ ] **Step 2: 运行测试并确认 RED**

Run: `node --test tests/presets.test.mjs tests/app-presets.test.mjs`
Expected: FAIL，原因是 `life.json` 不存在且注册表缺少 `life`。

- [ ] **Step 3: 编写生活配置并注册入口**

按设计文档 Life 表编写 `configs/life.json`：名称为 `二次元与游戏`，使用深色靛紫纯色背景，完整覆盖 14 个模块。主流二游 Wiki、正版漫画/轻小说平台、独立游戏商店、折扣数据、引擎和素材站均不得删减；保留旧生活链接的原始标题。将 `life` 入口插入 `default` 之后。

- [ ] **Step 4: 运行测试并确认 GREEN**

Run: `node --test tests/presets.test.mjs tests/app-presets.test.mjs`
Expected: 全部 PASS，旧链接覆盖为 60/60，0 failures。

- [ ] **Step 5: 抽查高风险 URL**

检查观测枢、库街区/鸣潮 Wiki、各 BWIKI、PRTS、FGO Wiki、yuc.wiki、巴哈姆特动画疯和地区限制站点。记录需要浏览器复核的项目，不用无法自动访问替代人工确认。

- [ ] **Step 6: 提交本任务**

```bash
git add configs/life.json js/app.js tests/presets.test.mjs tests/app-presets.test.mjs
git commit -m "feat: add comprehensive life preset"
```

### Task 3: 默认启动加载与文档收尾

**Files:**
- Modify: `js/app.js:73-78,106-136`
- Modify: `tests/app-presets.test.mjs`
- Modify: `configs/codemap.md`
- Modify: `codemap.md`
- Update: `.slim/codemap.json`（通过 codemap 工具生成）

**Interfaces:**
- Consumes: Tasks 1–2 的最终五预设注册表和 `configs/default.json`。
- Produces: `async mounted()`、`async loadConfig()`、`async loadDefaultConfig()`；无有效本地配置时加载开发预设，fetch/解析失败时调用 `getDefaultSearchEngines()`、`getDefaultModules()` 和 `setBackgroundSettings({})` 兜底。

- [ ] **Step 1: 编写失败的启动行为测试**

在 `tests/app-presets.test.mjs` 中复用捕获的 Vue options。用 `options.data()` 创建状态，把 `options.methods` 绑定到该状态，并替换全局 `localStorage`、`fetch`、`document.body.style`：
- 无 `naviConfig` 时，`loadConfig()` 请求 `configs/default.json` 并加载测试 fixture。
- 本地配置 JSON 损坏时走相同的默认配置加载路径。
- 默认请求 reject 或 `response.ok === false` 时使用内置默认数组，不再次请求，也不抛出未捕获异常。
- 有效本地配置存在时不请求默认 JSON，并保留保存的选中引擎和背景。
- `mounted()` 的记录顺序为 `loadConfig` 完成后才执行 `initSortable`、`updateExportedConfig`、`applyBackground`。

每个测试恢复全局 stub，避免跨测试污染。

- [ ] **Step 2: 运行启动测试并确认 RED**

Run: `node --test tests/app-presets.test.mjs`
Expected: FAIL；当前启动只读取内置数据，`loadConfig()` 尚未等待异步默认配置。

- [ ] **Step 3: 实现最小异步默认加载**

将 `mounted()`、`loadConfig()`、`loadDefaultConfig()` 改为异步函数。`mounted()` 首先 `await this.loadConfig()`，再执行现有三个初始化调用。`loadDefaultConfig()` 使用 `fetch("configs/default.json", { cache: "no-cache" })`，检查 `response.ok` 并解析 JSON，按现有规则设置引擎、模块、背景和选中项；catch 中直接使用内置默认数据。不要复制整份开发 JSON 到 `app.js`，也不要改变有效本地配置的优先级。

- [ ] **Step 4: 运行完整验证**

Run:

```bash
node --check js/app.js
node --test tests/*.test.mjs
git diff --check
```

Expected: 语法检查退出 0；所有测试 PASS、0 failures；diff 检查退出 0。

- [ ] **Step 5: 更新仓库地图与 codemap 状态**

更新 `configs/codemap.md` 和根 `codemap.md`：说明五个入口、两套新高覆盖配置、三个 `_old` 快照，以及开发配置的启动加载与内置回退。随后运行：

```bash
node /home/jimmy/.cache/opencode/npm/oh-my-opencode-slim@latest/1794032102691/node_modules/oh-my-opencode-slim/src/skills/codemap/scripts/codemap.mjs changes --root ./
node /home/jimmy/.cache/opencode/npm/oh-my-opencode-slim@latest/1794032102691/node_modules/oh-my-opencode-slim/src/skills/codemap/scripts/codemap.mjs update --root ./
```

Expected: update 保存当前源码哈希；再次运行 `changes` 返回 `No changes detected.`。

- [ ] **Step 6: 浏览器 smoke test**

通过静态 HTTP 服务打开页面。启动命令：`python3 -m http.server 8000`，访问 `http://localhost:8000/`。分别验证：首次访问加载开发配置；五个预设按钮顺序正确；加载 Life 后搜索与链接可点击；刷新后保留当前配置；清除 `naviConfig` 后重新加载开发配置；停用网络或让默认 JSON 请求失败时出现内置回退而非白屏。记录实际执行的检查和无法自动验证的项目。

- [ ] **Step 7: 提交本任务**

```bash
git add js/app.js tests/app-presets.test.mjs codemap.md configs/codemap.md .slim/codemap.json docs/superpowers/specs/2026-12-01-work-life-presets-design.md docs/superpowers/plans/2026-12-02-work-life-presets.md
git commit -m "feat: load development preset by default"
```
