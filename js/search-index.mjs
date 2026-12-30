import { isWebUrl, readWebUrl } from "./fields.mjs";

// 索引条目的归一化字段只供 matchLinks 使用。使用模块私有 Symbol 且不可枚举，
// 既不影响条目/结果对象的结构与导出，也避免外部代码依赖内部实现。
const SEARCH_FIELDS = Symbol("searchFields");

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

function tokenize(query) {
  if (typeof query !== "string") return [];
  const normalized = normalizeText(query);
  if (!normalized) return [];
  return normalized.split(" ").filter(Boolean);
}

function stripWww(host) {
  return host.startsWith("www.") ? host.slice(4) : host;
}

// 单个字段内按顺序出现即可，字符之间可以跳过（如 gthb 命中 GitHub）。
function isOrderedSubsequence(field, token) {
  if (!field || !token) return false;
  const needle = Array.from(token);
  let cursor = 0;
  for (const char of field) {
    if (char === needle[cursor]) {
      cursor += 1;
      if (cursor === needle.length) return true;
    }
  }
  return false;
}

// 每个词只取最高一档分值：
// 别名完全一致 100 / 标题完全一致 90 / 域名完全一致 80 /
// 前缀 70 / 连续子串 60 / 模块名包含 40 / 单字段有序非连续 20。
function scoreToken(fields, token) {
  if (fields.aliases.some((alias) => alias === token)) return 100;
  if (fields.title && fields.title === token) return 90;
  if (fields.hosts.includes(token)) return 80;

  let best = 0;
  if (fields.title && fields.title.startsWith(token)) best = 70;
  if (best < 70 && fields.aliases.some((alias) => alias.startsWith(token))) best = 70;
  if (best < 70 && fields.hosts.some((host) => host.startsWith(token))) best = 70;

  if (best < 60 && (
    (fields.title && fields.title.includes(token)) ||
    fields.aliases.some((alias) => alias.includes(token)) ||
    fields.hosts.some((host) => host.includes(token))
  )) {
    best = 60;
  }

  if (best < 40 && fields.moduleTitle.includes(token)) best = 40;

  if (best < 20 && Array.from(token).length >= 2) {
    const candidates = [fields.title, fields.moduleTitle, ...fields.aliases, ...fields.hosts];
    if (candidates.some((field) => isOrderedSubsequence(field, token))) best = 20;
  }
  return best;
}

/**
 * 为配置中的全部链接建立搜索索引。
 * 折叠模块同样进入索引；地址无效（非绝对 HTTP(S)）的链接无法安全打开，跳过。
 * 返回按模块顺序、模块内链接顺序排列的记录数组，每条记录带 order（全局顺序）。
 */
export function buildIndex(modules) {
  const index = [];
  if (!Array.isArray(modules)) return index;

  let order = 0;
  for (const module of modules) {
    if (!module || typeof module !== "object") continue;
    const links = Array.isArray(module.links) ? module.links : [];
    const moduleTitle = typeof module.title === "string" ? module.title : "";

    for (const link of links) {
      if (!link || typeof link !== "object") continue;
      const parsed = readWebUrl(typeof link.url === "string" ? link.url.trim() : "");
      if (!parsed) continue;

      const title = typeof link.title === "string" ? link.title : "";
      const aliases = Array.isArray(link.aliases)
        ? link.aliases
          .filter((alias) => typeof alias === "string")
          .map((alias) => alias.trim())
          .filter(Boolean)
        : [];
      const host = parsed.hostname.toLowerCase();
      const hostWithoutWww = stripWww(host);
      const hosts = hostWithoutWww === host ? [host] : [host, hostWithoutWww];

      const entry = {
        moduleId: module.id,
        linkId: link.id,
        title,
        url: link.url.trim(),
        host,
        moduleTitle,
        aliases,
        order,
      };
      order += 1;

      Object.defineProperty(entry, SEARCH_FIELDS, {
        value: {
          title: normalizeText(title),
          moduleTitle: normalizeText(moduleTitle),
          aliases: aliases.map(normalizeText).filter(Boolean),
          hosts,
        },
        enumerable: false,
        writable: false,
        configurable: false,
      });
      index.push(entry);
    }
  }
  return index;
}

/**
 * 返回全部有序匹配结果（带 score，分值降序、同分按模块与链接顺序）。
 * 每个查询词都必须命中（可命中不同字段）；空查询或无命中返回 []。
 * 同一条链接只返回一次；不同模块中的同址收藏各作为独立记录返回。
 */
export function matchLinks(index, query) {
  const tokens = tokenize(query);
  if (!tokens.length || !Array.isArray(index)) return [];

  const results = [];
  for (const entry of index) {
    const fields = entry && entry[SEARCH_FIELDS];
    if (!fields) continue;

    let total = 0;
    let matched = true;
    for (const token of tokens) {
      const score = scoreToken(fields, token);
      if (score === 0) {
        matched = false;
        break;
      }
      total += score;
    }
    if (matched) results.push({ ...entry, score: total });
  }

  results.sort((a, b) => b.score - a.score || a.order - b.order);
  return results;
}

/**
 * 构造网络搜索地址。查询非空时用 URL/URLSearchParams 写入参数，
 * 保留原有参数与片段且只编码一次；查询为空时返回首页（若有）。
 * 未配置引擎、缺少参数或地址不是 HTTP(S) 时返回 ""。
 */
export function searchUrl(engine, query) {
  if (!engine || typeof engine !== "object") return "";

  const text = typeof query === "string" ? query.trim() : "";
  if (!text) {
    const home = typeof engine.homeUrl === "string" ? engine.homeUrl.trim() : "";
    return isWebUrl(home) ? home : "";
  }

  const base = readWebUrl(engine.searchUrl);
  const param = typeof engine.queryParam === "string" ? engine.queryParam.trim() : "";
  if (!base || !param) return "";

  base.searchParams.set(param, text);
  return base.href;
}
