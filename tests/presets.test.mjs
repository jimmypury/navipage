import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readConfig = (file) =>
  JSON.parse(readFileSync(new URL(`../configs/${file}`, import.meta.url), "utf8"));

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

const OLD_CONFIG_NAMES = {
  "default_old.json": "默认配置_old",
  "minimal_old.json": "极简配置_old",
  "full_old.json": "完整配置_old",
};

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

// 本任务产出四份 JSON；life.json 由后续任务生成，尚不存在时跳过而不是失败。
const optionalNewConfigFiles = NEW_CONFIG_FILES.filter((file) => {
  try {
    readConfig(file);
    return false;
  } catch (error) {
    if (error.code === "ENOENT") return true;
    throw error;
  }
});
const existingNewConfigFiles = NEW_CONFIG_FILES.filter(
  (file) => !optionalNewConfigFiles.includes(file),
);
const ALL_CONFIG_FILES = [...existingNewConfigFiles, ...OLD_CONFIG_FILES];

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
  for (const file of existingNewConfigFiles) {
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

test("开发配置包含设计文档 Work 表中的全部 37 个模块", () => {
  if (!existingNewConfigFiles.includes("default.json")) {
    assert.fail("configs/default.json 尚不存在");
  }
  const config = readConfig("default.json");
  assert.equal(config.name, "开发");
  assert.deepEqual(
    config.modules.map((mod) => mod.title),
    WORK_MODULE_TITLES,
  );
  assert.equal(config.modules.length, 37);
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
