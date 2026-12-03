import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readConfig = (file) =>
  JSON.parse(readFileSync(new URL(`../configs/${file}`, import.meta.url), "utf8"));

const FA_FIXTURE_URL = new URL("./fixtures/font-awesome-4.7.0-icons.txt", import.meta.url);

// 解析图标白名单：兼容 LF 与 CRLF 行尾，并忽略空白行。
// 返回解析出的类名集合，供测试与行尾兼容性检查共用。
function parseFaIconList(text) {
  return new Set(
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  );
}

// 独立的 Font Awesome 4.7.0 图标类名白名单（见 tests/fixtures/README.md）。
// 静态数据，不从被测配置生成，测试期间不发网络请求。
const FA_4_7_0_ICONS = parseFaIconList(readFileSync(FA_FIXTURE_URL, "utf8"));

// 设计文档 Work 预设的全部模块标题，顺序固定。
const WORK_MODULE_TITLES = [
  "高频工作台",
  "代码托管与 CI/CD",
  "AI 助手与模型平台",
  "NVIDIA / CUDA",
  "AMD / Intel GPU 计算",
  "机器学习框架与模型生态",
  "分布式训练",
  "LLM 推理与本地运行",
  "AI on Kubernetes",
  "MLOps 与数据版本",
  "云原生与可观测性",
  "GPU 监控与性能分析",
  "AI 论文、评测与深度内容",
  "AI 官方技术博客",
  "Linux 内核",
  "内核源码阅读与学习",
  "Bootloader 与安全固件",
  "DeviceTree 与指令集架构",
  "构建系统与发行版",
  "交叉工具链与 C 库",
  "模拟、调试与烧录",
  "芯片厂商与 BSP",
  "Web 标准与开发基础",
  "前端与全栈框架",
  "JavaScript 运行时与构建",
  "CSS 与界面资源",
  "后端框架",
  "数据库与 ORM",
  "API 与开发协作",
  "云部署",
  "产品设计与协作",
  "产品分析与 PM 社区",
  "技术社区与算法",
  "学术与在线教育",
  "翻译、开发工具与镜像",
  "邮箱",
  "我的网站",
];

// 设计文档 Life 预设的全部模块标题，顺序固定。
const LIFE_MODULE_TITLES = [
  "番剧与正版观看",
  "动画数据库与资讯",
  "漫画与轻小说",
  "二游综合社区",
  "二游 Wiki",
  "独立游戏与商店",
  "游戏资讯与开发社区",
  "游戏评测、数据与折扣",
  "游戏引擎与关卡工具",
  "美术、素材与音频",
  "日常社交与创作社区",
  "生活与消费",
  "云盘",
  "我的网站",
];

// 设计文档 Life 表「计划收录」的站名，按模块逐一列出。
// 设计表写的是 Bilibili / SF 轻小说 / YouTube / X/Twitter，但这四条是旧链接，
// brief 要求保留旧标题原文，因此这里使用 _old 配置中的写法：BiliBili / SF轻小说 / Youtube / Twitter。
// 仅核对模块标题无法发现站名遗漏或错位，这里逐模块比对站名（含顺序）。
const LIFE_MODULE_SITES = [
  ["番剧与正版观看", ["BiliBili", "哔哩哔哩番剧", "AcFun", "巴哈姆特动画疯", "Crunchyroll"]],
  [
    "动画数据库与资讯",
    ["Bangumi", "MyAnimeList", "AniList", "AniDB", "萌娘百科", "Anime News Network", "yuc.wiki", "Comic Natalie", "巴哈姆特 GNN"],
  ],
  [
    "漫画与轻小说",
    ["哔哩哔哩漫画", "少年 Jump+", "コミック DAYS", "BookWalker", "MangaUpdates", "小説家になろう", "カクヨム", "SF轻小说"],
  ],
  [
    "二游综合社区",
    ["米游社", "HoYoLAB", "TapTap 国内版", "TapTap 国际版", "GameKee", "NGA", "巴哈姆特", "库街区", "BWIKI"],
  ],
  [
    "二游 Wiki",
    [
      "观测枢",
      "原神 BWIKI",
      "星穹铁道 BWIKI",
      "绝区零 BWIKI",
      "PRTS",
      "鸣潮 Wiki",
      "碧蓝航线 BWIKI",
      "少女前线 GFwiki",
      "FGO Wiki",
      "基沃托斯古书馆",
      "Blue Archive Wiki",
    ],
  ],
  ["独立游戏与商店", ["Steam", "itch.io", "GOG", "Epic Games Store", "IndieDB", "Game Jolt", "Newgrounds", "DLsite"]],
  [
    "游戏资讯与开发社区",
    ["indienova", "机核 GCORES", "游研社", "TIGSource", "Game Developer", "GDC", "r/gamedev", "Alpha Beta Gamer", "GitHub"],
  ],
  [
    "游戏评测、数据与折扣",
    ["Metacritic", "OpenCritic", "SteamDB", "SteamCharts", "HowLongToBeat", "GG.deals", "IsThereAnyDeal", "Backloggd"],
  ],
  ["游戏引擎与关卡工具", ["Godot", "Unity", "Unreal Engine", "LDtk"]],
  [
    "美术、素材与音频",
    ["Aseprite", "Krita", "Blender", "Kenney", "OpenGameArt", "Lospec", "Game-icons.net", "Freesound", "Poly Haven", "Mixamo"],
  ],
  ["日常社交与创作社区", ["知乎", "Youtube", "Twitter", "Facebook", "Telegram", "Pixiv"]],
  [
    "生活与消费",
    ["网易云音乐", "淘宝", "闲鱼", "京东", "苏宁易购", "亚马逊国际", "小米商城", "小米社区", "中国电信", "Apple"],
  ],
  ["云盘", ["iCloud", "Dropbox", "OneDrive"]],
  ["我的网站", ["Jimmy's Blog", "Jimmy's Wiki", "Jimmy's Forum", "Jimmy's Toolbox", "Jimmy's Image"]],
];

// 容易混淆的入口：标题必须指向该站点自己的官方地址，而不是同类的其他资料库。
// 离线断言，不访问网络；URL 以官方页面自述为准。
const LIFE_TITLE_URL_PAIRS = [
  // 米哈游「旅行者创作平台-观测枢-原神wiki」，不是 Honey Hunter World 的原神资料库。
  ["观测枢", "https://baike.mihoyo.com/ys/obc/"],
  // 古书馆自己的署名条款写作「基沃托斯古书馆（kivo.wiki）」，不是 GameKee 的碧蓝档案分站。
  ["基沃托斯古书馆", "https://kivo.wiki/"],
];

const OLD_CONFIG_NAMES = {
  "default_old.json": "默认配置_old",
  "minimal_old.json": "极简配置_old",
  "full_old.json": "完整配置_old",
};

// 已确认失效、需要迁移到新地址的旧链接：只更新新预设，`_old` 快照保持原值。
// 旧地址 https://translate.google.cn/ 现为 Google 的“请收藏我们的网址”迁移页，
// 页面自身把用户导向其中文的翻译入口（实施时经 HTTP 核实）。
const MIGRATED_LINK_URLS = [
  ["Google翻译(CN)", "https://translate.google.com.hk/?hl=zh-CN"],
];

// 三个旧预设去重后的链接标题总数；旧链接必须全部迁入新预设，不得遗漏。
const OLD_UNIQUE_LINK_TITLE_COUNT = 60;

const COMMON_TOP_LEVEL_FIELDS = [
  "name",
  "searchEngines",
  "modules",
  "bgColor",
  "bgImageUrl",
  "bgImageData",
  "bgOpacity",
];

const NEW_CONFIG_FILES = ["default.json", "life.json"];
const OLD_CONFIG_FILES = Object.keys(OLD_CONFIG_NAMES);
const ALL_CONFIG_FILES = [...NEW_CONFIG_FILES, ...OLD_CONFIG_FILES];

test("共有顶层字段、数组结构与数值 ID", () => {
  for (const file of ALL_CONFIG_FILES) {
    const config = readConfig(file);

    for (const field of COMMON_TOP_LEVEL_FIELDS) {
      assert.ok(Object.hasOwn(config, field), `${file} 缺少顶层字段 ${field}`);
    }
    assert.equal(typeof config.name, "string", `${file} 的 name 应为字符串`);
    assert.ok(config.name.length > 0, `${file} 的 name 不应为空`);
    assert.ok(Array.isArray(config.searchEngines), `${file} 的 searchEngines 应为数组`);
    assert.ok(config.searchEngines.length > 0, `${file} 的 searchEngines 不应为空`);
    assert.ok(Array.isArray(config.modules), `${file} 的 modules 应为数组`);
    assert.ok(config.modules.length > 0, `${file} 的 modules 不应为空`);

    config.searchEngines.forEach((engine, index) => {
      const where = `${file} searchEngines[${index}]`;
      for (const field of ["name", "searchUrl", "homeUrl", "queryParam", "icon"]) {
        assert.equal(typeof engine[field], "string", `${where}.${field} 应为字符串`);
      }
      assert.ok(Number.isInteger(engine.id), `${where}.id 应为整数`);
      // searchUrl 与 homeUrl 必须各自是可解析的绝对 URL；仅检查为字符串会放行空串等无效值。
      for (const field of ["searchUrl", "homeUrl"]) {
        assert.ok(engine[field].length > 0, `${where}.${field} 不应为空`);
        assert.doesNotThrow(() => new URL(engine[field]), `${where}.${field} 无法解析: ${engine[field]}`);
        assert.ok(
          /^https?:$/.test(new URL(engine[field]).protocol),
          `${where}.${field} 应为 http(s) 绝对 URL: ${engine[field]}`,
        );
      }
    });

    config.modules.forEach((mod, index) => {
      const where = `${file} modules[${index}]`;
      assert.ok(Number.isInteger(mod.id), `${where}.id 应为整数`);
      assert.equal(typeof mod.title, "string", `${where}.title 应为字符串`);
      assert.ok(mod.title.length > 0, `${where}.title 不应为空`);
      assert.ok(Array.isArray(mod.links), `${where}.links 应为数组`);
      assert.ok(mod.links.length > 0, `${where}.links 不应为空`);

      mod.links.forEach((link, linkIndex) => {
        const linkWhere = `${where}.links[${linkIndex}]`;
        assert.ok(Number.isInteger(link.id), `${linkWhere}.id 应为整数`);
        assert.equal(typeof link.title, "string", `${linkWhere}.title 应为字符串`);
        assert.ok(link.title.length > 0, `${linkWhere}.title 不应为空`);
        assert.equal(typeof link.url, "string", `${linkWhere}.url 应为字符串`);
        assert.ok(link.iconType === "fa" || link.iconType === "image", `${linkWhere}.iconType 应为 fa 或 image`);
        assert.equal(typeof link.icon, "string", `${linkWhere}.icon 应为字符串`);
        assert.doesNotThrow(() => new URL(link.url), `${linkWhere}.url 无法解析: ${link.url}`);
      });
    });
  }
});

test("模块 ID 与模块内链接 ID 连续递增，URL 不重复", () => {
  for (const file of ALL_CONFIG_FILES) {
    const config = readConfig(file);

    config.modules.forEach((mod, index) => {
      assert.equal(mod.id, index + 1, `${file} 模块 ${mod.title} 的 id 应为 ${index + 1}`);
      mod.links.forEach((link, linkIndex) => {
        assert.equal(link.id, linkIndex + 1, `${file} 模块 ${mod.title} 的链接 ${link.title} 的 id 应为 ${linkIndex + 1}`);
      });
    });

    const seen = new Map();
    for (const mod of config.modules) {
      for (const link of mod.links) {
        const key = new URL(link.url).href;
        assert.ok(!seen.has(key), `${file} 中 URL 重复: ${link.url} (${seen.get(key)} / ${link.title})`);
        seen.set(key, link.title);
      }
    }
  }
});

test("新预设的 selectedSearchEngineId 指向首个 Google", () => {
  for (const file of NEW_CONFIG_FILES) {
    const config = readConfig(file);
    assert.ok(Object.hasOwn(config, "selectedSearchEngineId"), `${file} 缺少 selectedSearchEngineId`);
    const first = config.searchEngines[0];
    assert.equal(first.name, "Google", `${file} 的首个搜索引擎应为 Google`);
    assert.equal(config.selectedSearchEngineId, first.id, `${file} 的 selectedSearchEngineId 应指向 Google`);
    assert.match(config.bgColor, /^#[0-9A-Fa-f]{6}$/, `${file} 的 bgColor 应为六位十六进制颜色`);
    assert.equal(config.bgImageUrl, "", `${file} 应使用纯色背景，不依赖远程图片`);
    assert.equal(config.bgImageData, "", `${file} 的 bgImageData 应为空`);
    assert.equal(typeof config.bgOpacity, "number", `${file} 的 bgOpacity 应为数值`);
    assert.ok(config.bgOpacity >= 0 && config.bgOpacity <= 1, `${file} 的 bgOpacity 应在 0 到 1 之间`);
  }
});

test("新预设包含设计文档中的全部模块且名称正确", () => {
  const work = readConfig("default.json");
  assert.equal(work.name, "开发");
  assert.deepEqual(
    work.modules.map((mod) => mod.title),
    WORK_MODULE_TITLES,
  );
  assert.equal(work.modules.length, 37);

  const life = readConfig("life.json");
  assert.equal(life.name, "二次元与游戏");
  assert.deepEqual(
    life.modules.map((mod) => mod.title),
    LIFE_MODULE_TITLES,
  );
  assert.equal(life.modules.length, 14);
});

test("生活预设逐模块收录设计文档列出的全部站名", () => {
  const life = readConfig("life.json");
  assert.equal(LIFE_MODULE_SITES.length, 14, "设计文档的 Life 模块数应为 14");

  const actual = life.modules.map((mod) => [mod.title, mod.links.map((link) => link.title)]);
  // deepEqual 同时核对模块标题、站名集合与站名顺序；缺失或多出的站名都会使对应模块不相等。
  assert.deepEqual(actual, LIFE_MODULE_SITES);
});

test("易混淆的观测枢与基沃托斯古书馆指向各自的官方地址", () => {
  const life = readConfig("life.json");
  const urls = new Map();
  for (const mod of life.modules) {
    for (const link of mod.links) {
      assert.ok(!urls.has(link.title), `life.json 中链接标题重复: ${link.title}`);
      urls.set(link.title, link.url);
    }
  }

  for (const [title, expectedUrl] of LIFE_TITLE_URL_PAIRS) {
    assert.ok(urls.has(title), `life.json 缺少链接 ${title}`);
    assert.equal(urls.get(title), expectedUrl, `${title} 的 URL 应为 ${expectedUrl}，实际 ${urls.get(title)}`);
  }
});

test("新预设的图标全部为 Font Awesome 4.7.0 可用类名", () => {
  // 仅针对新预设（default.json / life.json）；旧配置按原结构（iconType 为 fa 或 image）校验，不在此约束范围内。
  assert.ok(FA_4_7_0_ICONS.size > 0, "Font Awesome 4.7.0 白名单不应为空");

  const assertFaIcon = (icon, where) => {
    assert.equal(typeof icon, "string", `${where}.icon 应为字符串`);
    assert.ok(icon.length > 0, `${where}.icon 不应为空`);
    assert.match(icon, /^fa-[a-z0-9-]+$/, `${where}.icon 应为 Font Awesome 类名: ${icon}`);
    assert.ok(FA_4_7_0_ICONS.has(icon), `${where}.icon 不是 Font Awesome 4.7.0 可用类名: ${icon}`);
  };

  for (const file of NEW_CONFIG_FILES) {
    const config = readConfig(file);

    config.searchEngines.forEach((engine, index) => {
      assertFaIcon(engine.icon, `${file} searchEngines[${index}](${engine.name})`);
    });

    for (const mod of config.modules) {
      mod.links.forEach((link, linkIndex) => {
        const where = `${file} modules[${mod.id}](${mod.title}).links[${linkIndex}](${link.title})`;
        assert.equal(link.iconType, "fa", `${where}.iconType 应为 fa`);
        assertFaIcon(link.icon, where);
      });
    }
  }
});

test("FA 图标白名单解析兼容 LF 与 CRLF 行尾", () => {
  // 不依赖网络：用合成的行尾样本验证解析器，再确认仓库内 fixture 的解析结果与之一致。
  const sample = ["fa-500px", "fa-address-book", "fa-address-book-o"];
  const lf = parseFaIconList(sample.join("\n") + "\n");
  const crlf = parseFaIconList(sample.join("\r\n") + "\r\n");
  assert.deepEqual([...lf], sample, "LF 行尾应解析出相同的类名");
  assert.deepEqual([...crlf], sample, "CRLF 行尾不得把 \\r 带入类名");
  assert.deepEqual([...crlf], [...lf], "LF 与 CRLF 解析结果应一致");

  // 行尾、首尾空白与空行均不应产生伪类名。
  const messy = parseFaIconList("\r\n  fa-500px  \r\n\r\nfa-github\r\n\n");
  assert.deepEqual([...messy], ["fa-500px", "fa-github"]);

  // 仓库中的真实 fixture 必须能完整解析为已知规模的白名单。
  const raw = readFileSync(FA_FIXTURE_URL, "utf8");
  const parsed = parseFaIconList(raw);
  assert.equal(parsed.size, 786, "FA 4.7.0 白名单应解析出 786 个类名");
  assert.equal(FA_4_7_0_ICONS.size, 786);
  assert.ok(parsed.has("fa-youtube-square"), "末尾类名不应因行尾丢失");
  assert.ok([...parsed].every((icon) => /^fa-[a-z0-9-]+$/.test(icon)), "解析结果不应残留控制字符");
  // 确认当前检出的 fixture 不含 CR：若未来被转换为 CRLF，上面的解析器仍能正确处理。
  assert.equal(raw.includes("\r"), false, "仓库中的 fixture 应保持 LF 行尾");
});

test("新预设的链接 URL 全部为 http(s) 绝对地址", () => {
  // 共有结构检查只要求 URL 可解析；新预设额外要求协议为 http(s)，避免空串或相对路径进入静态配置。
  for (const file of NEW_CONFIG_FILES) {
    const config = readConfig(file);
    for (const mod of config.modules) {
      mod.links.forEach((link, linkIndex) => {
        const where = `${file} modules[${mod.id}](${mod.title}).links[${linkIndex}](${link.title})`;
        const parsed = new URL(link.url);
        assert.ok(
          /^https?:$/.test(parsed.protocol),
          `${where}.url 应为 http(s) 绝对 URL: ${link.url}`,
        );
      });
    }
  }
});

test("旧预设的 60 个唯一链接标题全部迁入新预设，个人网站允许重复", () => {
  const oldTitles = new Map();
  for (const file of OLD_CONFIG_FILES) {
    const config = readConfig(file);
    for (const mod of config.modules) {
      for (const link of mod.links) {
        if (!oldTitles.has(link.title)) {
          oldTitles.set(link.title, { url: link.url, file, module: mod.title });
        }
      }
    }
  }
  assert.equal(oldTitles.size, OLD_UNIQUE_LINK_TITLE_COUNT, "旧预设唯一链接标题数应保持为 60");

  // 收集每个标题在新预设中出现的模块，便于核对迁移位置。
  const newLocations = new Map();
  for (const file of NEW_CONFIG_FILES) {
    const config = readConfig(file);
    for (const mod of config.modules) {
      for (const link of mod.links) {
        const locations = newLocations.get(link.title) ?? [];
        locations.push(`${file} / ${mod.title}`);
        newLocations.set(link.title, locations);
      }
    }
  }

  const missing = [];
  for (const [title, origin] of oldTitles) {
    if (!newLocations.has(title)) {
      missing.push(`${title} (${origin.file} / ${origin.module} / ${origin.url})`);
    }
  }
  assert.deepEqual(missing, [], `以下旧链接标题未迁入 default.json 或 life.json:\n${missing.join("\n")}`);

  // 旧链接只迁移一次；例外是设计明确允许在 Work 与 Life 中重复的跨场景入口（GitHub）和个人网站。
  const crossPresetTitles = new Set(["GitHub", ...["Jimmy's Blog", "Jimmy's Wiki", "Jimmy's Forum", "Jimmy's Toolbox", "Jimmy's Image"]]);
  for (const [title, locations] of newLocations) {
    if (!oldTitles.has(title)) continue;
    const expected = crossPresetTitles.has(title) ? 2 : 1;
    assert.equal(
      locations.length,
      expected,
      `旧链接 ${title} 应出现 ${expected} 次，实际 ${locations.length} 次: ${locations.join("; ")}`,
    );
  }
});

test("旧配置按原始结构保留且名称带 _old 后缀", () => {
  for (const [file, expectedName] of Object.entries(OLD_CONFIG_NAMES)) {
    const config = readConfig(file);
    assert.equal(config.name, expectedName, `${file} 的 name 应为 ${expectedName}`);
    // 旧配置不补加字段。
    assert.equal(Object.hasOwn(config, "selectedSearchEngineId"), false, `${file} 不应补加 selectedSearchEngineId`);
    assert.equal(config.bgImageData, "", `${file} 的 bgImageData 应保持为空`);
  }
});

test("失效的旧地址只在新预设中迁移，_old 快照保持原值", () => {
  const dev = readConfig("default.json");
  const devUrls = new Map();
  for (const mod of dev.modules) {
    for (const link of mod.links) {
      devUrls.set(link.title, link.url);
    }
  }

  for (const [title, expectedUrl] of MIGRATED_LINK_URLS) {
    assert.ok(devUrls.has(title), `default.json 缺少链接 ${title}`);
    assert.equal(devUrls.get(title), expectedUrl, `${title} 在 default.json 中应迁移到 ${expectedUrl}，实际 ${devUrls.get(title)}`);
    assert.doesNotMatch(devUrls.get(title), /translate\.google\.cn/, `${title} 不应仍指向迁移公告页`);
    assert.doesNotThrow(() => new URL(expectedUrl), `迁移后的地址应可解析: ${expectedUrl}`);
  }

  // 旧快照是历史记录，不应被这次迁移修改。
  // 原始快照中含该地址的文件必须保持原值（minimal_old 本来就没有这条链接）。
  let snapshotsWithLegacyUrl = 0;
  for (const file of OLD_CONFIG_FILES) {
    const config = readConfig(file);
    const urls = new Set();
    for (const mod of config.modules) {
      for (const link of mod.links) urls.add(link.url);
    }
    if (file !== "minimal_old.json") {
      assert.ok(urls.has("https://translate.google.cn/"), `${file} 的历史快照不应被修改`);
      snapshotsWithLegacyUrl += 1;
    } else {
      assert.equal(urls.has("https://translate.google.cn/"), false, `${file} 不应被补加该链接`);
    }
  }
  assert.equal(snapshotsWithLegacyUrl, 2, "default_old 与 full_old 都应保留原始地址");
});
