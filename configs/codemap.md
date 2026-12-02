# configs/

## Responsibility

`configs/` 存放导航页的静态 JSON 预设。入口是 `index.html` 设置窗口的“预设配置”页签，按钮把 `preset.key` 传给 `js/app.js` 的 `loadPreset(presetKey)`。其中 `default.json` 同时承担第二个角色：页面首次启动且没有有效本地配置时，`loadDefaultConfig()` 会主动请求它作为默认配置。

| 文件 | 内容与差异 |
| --- | --- |
| `configs/default.json` | 新开发预设，`name` 为“开发”；含 Google、Bing、Baidu、GitHub 4 个搜索引擎及 37 个模块（291 条链接）；背景为 `#E8EEF7`，无背景图片，`bgOpacity` 为 `0.6`；`selectedSearchEngineId` 为 `1`（Google）。**同时是启动时的默认配置。** |
| `configs/life.json` | 新生活预设，`name` 为“二次元与游戏”；含 Google、Bing、Baidu、Bilibili 4 个搜索引擎及 14 个模块（105 条链接）；背景为 `#1A103C`，无背景图片，`bgOpacity` 为 `0.85`；`selectedSearchEngineId` 为 `1`（Google）。 |
| `configs/default_old.json` | 旧“默认配置”的快照，`name` 为“默认配置_old”；含 Baidu、Google、Bing 3 个搜索引擎及 8 个模块（60 条链接）；背景为 `#FFFFFF`，无背景图片，`bgOpacity` 为 `0.5`。 |
| `configs/minimal_old.json` | 旧“极简配置”的快照，`name` 为“极简配置_old”；仅含 Google 和“常用链接”模块，模块内为 GitHub、Gmail；背景为 `#f5f5f5`，无背景图片，`bgOpacity` 为 `0.9`。 |
| `configs/full_old.json` | 旧“完整配置”的快照，`name` 为“完整配置_old”；搜索引擎及 8 个模块的内容与 `default_old.json` 相同；背景为 `#1a237e`，`bgImageUrl` 指向一张 Unsplash 图片，`bgOpacity` 为 `0.6`。 |

五份文件均包含空的 `bgImageData`。两套新预设（`default.json`、`life.json`）额外提供 `selectedSearchEngineId`；三个 `_old` 快照保持除顶层 `name` 外的原始内容，未补加任何字段。

`loadDefaultConfig()` 请求 `configs/default.json` 失败（网络错误、非 2xx 或 JSON 解析失败）时，页面回退到 `js/app.js` 内置的 `getDefaultSearchEngines()`、`getDefaultModules()` 和 `setBackgroundSettings({})`。这份内置数据是一个小型保底集合，不等同于任何一份预设文件。

## Design

### 配置结构

五份预设共有的顶层字段如下：

| 字段 | 数据约定与用途 |
| --- | --- |
| `name` | 字符串，记录预设名称。`loadPreset()` 和 `loadDefaultConfig()` 都不读取它；页面按钮名称来自 `js/app.js` 中硬编码的 `presets`。 |
| `searchEngines` | 搜索引擎数组，元素字段为数值 `id`、字符串 `name`、`searchUrl`、`homeUrl`、`queryParam`、`icon`。 |
| `modules` | 链接模块数组，元素字段为数值 `id`、字符串 `title` 和 `links` 数组。 |
| `modules[].links[]` | 链接字段为数值 `id`、字符串 `title`、`url`、`icon`、`iconType`。预设中的 `iconType` 为 `fa` 或 `image`。 |
| `bgColor` | 六位十六进制颜色字符串；无背景图时由 `hexToRgb()` 转换后应用。 |
| `bgImageUrl` | 背景图片 URL 字符串，空字符串表示不使用远程背景图。 |
| `bgImageData` | 背景图片 Data URL 字符串；上传图片时由 `handleBgImageUpload()` 通过 `FileReader` 生成。 |
| `bgOpacity` | 数值；五份预设均在 `0` 到 `1` 之间。纯色背景应用时作为 alpha 值。 |

可选字段 `selectedSearchEngineId` 仅由两套新预设提供，三个 `_old` 快照不含该字段；所有加载路径在缺省时都回退为搜索引擎数组首项的 `id`，空数组则为 `null`。

`id` 被用于 Vue 列表键、查找、选择及拖拽定位。新增搜索引擎和模块时，`saveSearchEngine()`、`saveModule()` 分别取当前数组最大 `id` 加一；新增链接时，`saveLink()` 只在所属模块的 `links` 内取最大 `id` 加一，因此预设中的链接 `id` 也按模块重新编号。两套新预设中模块 `id` 从 1 递增，链接 `id` 在每个模块内从 1 递增，同一预设内不重复 URL。

图标由 `index.html` 按 `iconType` 消费：`image` 且 `icon` 非空时渲染 `<img>`，否则使用 Font Awesome 类名，缺省类名为 `fa-link`。通过编辑界面保存 `image` 类型链接时，`saveLink()` 会在 `icon` 为空且 `url` 有效的情况下补为 `${url.origin}/favicon.ico`；加载预设本身不执行此补全。

### 运行时扩展字段

- `saveConfig()` 把 `searchEngines`、`modules`、四个背景字段及 `selectedSearchEngineId` 写入 `localStorage` 的 `naviConfig`，不保存 `name`。
- `updateExportedConfig()` 在上述持久化字段外增加 `version`（取 `VERSION.CONFIG_EXPORT`）和 `exportDate`；这两个字段不属于静态预设的必备结构。

## Flow

1. **启动加载**：`js/app.js` 的 `mounted()` 先 `await loadConfig()`，完成后才依次调用 `initSortable()`、`updateExportedConfig()` 和 `applyBackground()`。`loadConfig()` 读取并解析 `localStorage["naviConfig"]`；没有已存配置或解析失败时 `await loadDefaultConfig()`。后者以 `fetch("configs/default.json", { cache: "no-cache" })` 请求开发预设，`response.ok` 为假时抛错，成功则 `response.json()`，随后按与预设加载相同的规则整体替换 `searchEngines`、`modules`（缺失或假值才用内置数组）、设置选中引擎并调用 `setBackgroundSettings(config)`。请求或解析失败被 `catch` 捕获并记录 `console.error`，页面改用 `getDefaultSearchEngines()`、`getDefaultModules()` 和 `setBackgroundSettings({})`，不会白屏。已有配置中的 `searchEngines` 或 `modules` 为假值时，分别回退到对应的内置数组；背景由 `setBackgroundSettings(config)` 逐字段处理。
2. **用户选择预设**：`index.html` 的预设按钮调用 `loadPreset(preset.key)`。确认覆盖后，函数以 `fetch()` 请求 `configs/${presetKey}.json?v=${Date.now()}`，并设置 `cache: "no-cache"`；HTTP 状态不成功时抛出错误，成功后调用 `response.json()`。
3. **替换而非深合并**：`loadPreset()` 用配置中的 `searchEngines`、`modules` 整体替换当前数组，缺失或假值才使用内置数组；随后设置选中的搜索引擎并调用 `setBackgroundSettings(config)`。背景字段按是否存在取值，缺省为 `#46a3ff`、两个空图片字段和 `0.5`；`bgOpacity` 不是数值时也回退为 `0.5`。预设与当前配置之间没有逐项或深合并。
4. **持久化与应用**：`saveConfig()` 写入 `naviConfig`，`applyBackground()` 更新 `document.body` 并再次保存。背景优先级为 `bgImageData` > `bgImageUrl` > `bgColor`；请求或解析失败由 `loadPreset()` 捕获并提示。
5. **页面消费**：`index.html` 遍历 `searchEngines` 渲染引擎标签，遍历 `modules` 和 `links` 渲染链接。`handleUnifiedSearch()` 对非空查询拼接 `searchUrl?queryParam=encodeURIComponent(query)`；空查询且 `homeUrl` 非空时打开引擎首页。
6. **后续保存与导入导出**：对 `searchEngines`、`modules` 的深度监听及 `selectedSearchEngineId` 的监听会调用 `saveConfig()`。`importFromJSON()` 对导入 JSON 采用与预设加载相同的数组替换、内置回退和背景处理方式；`handleConfigUpload()` 用 `FileReader` 读取文件后进入同一导入流程。导出文本由 `updateExportedConfig()` 生成，`downloadConfig()` 下载。

## Integration

- **`index.html` → `js/app.js`**：页面提供 `#app` 挂载点，加载 Vue 3.3.4、SortableJS 1.15.0 后引入 `/js/app.js`。设置页签中的 `loadPreset(preset.key)` 是五个 JSON 文件中由用户主动加载的入口；`default.json` 另由启动流程自动请求。
- **`js/app.js` → `configs/*.json`**：`data()` 的 `presets` 固定声明 `default`（开发）、`life`（二次元与游戏）、`default_old`、`minimal_old`、`full_old` 五个键，顺序即按钮顺序；`loadPreset()` 按该键拼接文件路径。`loadDefaultConfig()` 独立于 `presets`，硬编码请求 `configs/default.json`。
- **配置消费者**：`handleUnifiedSearch()` 消费搜索引擎 URL 与查询参数；`index.html` 的引擎、模块、链接模板消费名称、标题、URL 和图标；`setBackgroundSettings()`、`applyBackground()`、`hexToRgb()` 消费背景字段。
- **持久化与迁移路径**：`loadConfig()`/`saveConfig()` 使用浏览器 `localStorage`；`importFromJSON()`、`handleConfigUpload()`、`updateExportedConfig()`、`downloadConfig()` 分别接入文本导入、文件导入、导出文本和文件下载。静态预设、本地持久化和导出配置的字段集合并不完全相同，详见上文。
- **图标依赖**：`index.html` 引入 Font Awesome 4.7.0 CSS，对应配置中的 `fa-*` 类名；`image` 类型则直接使用配置或运行时生成的图片 URL。
