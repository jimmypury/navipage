// 书签合并计划：只构造候选模块副本与冲突清单，不修改当前配置。
import { idAllocator } from "./fields.mjs";
import {
  BOOKMARK_REASON_TEXT,
  hostnameOf,
  normalizeLabel,
  urlKey,
} from "./bookmark-parser.mjs";

export const DEFAULT_ROOT_MODULE_TITLE = "导入的书签";

const EMPTY_GROUP_COUNTS = () => ({ add: 0, existing: 0, duplicate: 0, invalid: 0, excluded: 0 });

function clonePlain(value) {
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) out[i] = clonePlain(value[i]);
    return out;
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) {
      if (key === "__proto__") continue;
      out[key] = clonePlain(value[key]);
    }
    return out;
  }
  return value;
}

function cloneModules(source) {
  const out = [];
  for (const item of source) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const clone = clonePlain(item);
    if (!Array.isArray(clone.links)) clone.links = [];
    out.push(clone);
  }
  return out;
}

function toIndexSet(value) {
  const set = new Set();
  if (!value) return set;
  if (value instanceof Set) {
    for (const item of value) if (Number.isInteger(item) && item >= 0) set.add(item);
  } else if (Array.isArray(value)) {
    for (const item of value) if (Number.isInteger(item) && item >= 0) set.add(item);
  } else if (typeof value === "object") {
    for (const key of Object.keys(value)) {
      if (!value[key]) continue;
      const number = Number(key);
      if (Number.isInteger(number) && number >= 0) set.add(number);
    }
  }
  return set;
}

function uniqueModuleTitle(baseTitle, usedTitles) {
  const base = baseTitle || DEFAULT_ROOT_MODULE_TITLE;
  if (!usedTitles.has(base)) return base;
  let suffix = 2;
  while (usedTitles.has(`${base} (${suffix})`)) suffix += 1;
  return `${base} (${suffix})`;
}

/**
 * 生成合并不改动当前配置的计划。返回：
 * - modules：完整的合并后模块深拷贝（纯对象，不引用 Vue 代理）
 * - entries：逐条状态 add/existing/duplicate/invalid/excluded 及目标模块
 * - groups：按文件夹路径/目录节点身份分组的目标模块与数量
 * - summary / canConfirm
 *
 * options: { mode: "folders"|"single", targetModuleId, groupTargets,
 *   excluded, keepDuplicates, newModuleTitle }
 */
export function planMerge(currentModules, entries, options = {}) {
  const sourceModules = Array.isArray(currentModules) ? currentModules : [];
  const entryInput = Array.isArray(entries)
    ? entries
    : entries && Array.isArray(entries.entries)
      ? entries.entries
      : [];
  const opts = options && typeof options === "object" ? options : {};
  const mode = opts.mode === "single" ? "single" : "folders";
  const excluded = toIndexSet(opts.excluded);
  const keepDuplicates = toIndexSet(opts.keepDuplicates);
  const defaultNewTitle =
    normalizeLabel(opts.newModuleTitle) || DEFAULT_ROOT_MODULE_TITLE;

  const modules = cloneModules(sourceModules);
  const moduleById = new Map();
  const existingTitles = new Set();
  const existingByKey = new Map();
  for (const module of modules) {
    if (Number.isSafeInteger(module.id) && module.id > 0) moduleById.set(module.id, module);
    const moduleTitle = typeof module.title === "string" ? module.title : "";
    existingTitles.add(normalizeLabel(moduleTitle));
    for (const link of module.links) {
      if (!link || typeof link !== "object") continue;
      const key = urlKey(link.url);
      if (!key || existingByKey.has(key)) continue;
      existingByKey.set(key, {
        moduleId: module.id,
        moduleTitle,
        linkId: link.id,
        linkTitle: link.title,
      });
    }
  }

  const groups = [];
  const groupByKey = new Map();
  const views = [];
  for (let index = 0; index < entryInput.length; index += 1) {
    const raw = entryInput[index] && typeof entryInput[index] === "object" ? entryInput[index] : {};
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    const key = urlKey(url);
    const valid = key !== "";
    const sourceTitle = normalizeLabel(raw.title);
    const title = sourceTitle || (valid ? hostnameOf(url) : "") || "未命名链接";
    const reason = valid ? "" : url ? "INVALID_URL" : "EMPTY_URL";
    const reasonText = valid
      ? ""
      : typeof raw.reasonText === "string" && raw.reasonText
        ? raw.reasonText
        : BOOKMARK_REASON_TEXT[reason];
    const folderPath = Array.isArray(raw.folderPath)
      ? raw.folderPath
          .filter((part) => part && typeof part === "object")
          .map((part) => ({ nodeId: part.nodeId, name: typeof part.name === "string" ? part.name : "" }))
      : [];
    const folderKey =
      typeof raw.folderKey === "string" ? raw.folderKey : folderPath.map((part) => part.nodeId).join("/");
    let folderLabel = normalizeLabel(raw.folderLabel);
    if (!folderLabel) {
      folderLabel = folderPath
        .map((part) => normalizeLabel(part.name))
        .filter(Boolean)
        .join(" / ");
    }
    const groupKey = mode === "single" ? "" : folderKey;
    const baseTitle = mode === "single" ? defaultNewTitle : folderLabel || DEFAULT_ROOT_MODULE_TITLE;
    let group = groupByKey.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        baseTitle,
        order: groups.length,
        counts: EMPTY_GROUP_COUNTS(),
        target: null,
        newModule: null,
        proposedTitle: "",
      };
      groupByKey.set(groupKey, group);
      groups.push(group);
    }
    views.push({
      index,
      sourceOrder: Number.isFinite(raw.sourceOrder) ? raw.sourceOrder : index,
      title,
      url,
      key,
      valid,
      reason,
      reasonText,
      folderPath,
      folderKey,
      folderLabel,
      groupKey,
      group,
      status: "",
      forced: false,
      conflict: null,
    });
  }

  const summary = { total: views.length, add: 0, existing: 0, duplicate: 0, invalid: 0, excluded: 0, forced: 0 };
  const seenBatch = new Map();
  for (let index = 0; index < views.length; index += 1) {
    const view = views[index];
    let status = "add";
    let forced = false;
    let conflict = null;
    if (!view.valid) {
      status = "invalid";
    } else if (excluded.has(index)) {
      status = "excluded";
    } else {
      const existing = existingByKey.get(view.key);
      const first = seenBatch.get(view.key);
      const keep = keepDuplicates.has(index);
      if (existing) {
        if (keep) {
          forced = true;
        } else {
          status = "existing";
          conflict = {
            kind: "existing",
            moduleId: existing.moduleId,
            moduleTitle: existing.moduleTitle,
            linkId: existing.linkId,
            linkTitle: existing.linkTitle,
          };
        }
      } else if (first) {
        if (keep) {
          forced = true;
        } else {
          status = "duplicate";
          conflict = {
            kind: "batch",
            index: first.index,
            sourceOrder: first.sourceOrder,
            title: first.title,
          };
        }
      }
      if (!seenBatch.has(view.key)) {
        seenBatch.set(view.key, { index, sourceOrder: view.sourceOrder, title: view.title });
      }
    }
    view.status = status;
    view.forced = status === "add" && forced;
    view.conflict = conflict;
    summary[status] += 1;
    if (view.forced) summary.forced += 1;
    view.group.counts[status] += 1;
  }

  const usedTitles = new Set(existingTitles);
  function resolveExistingModule(id) {
    return Number.isSafeInteger(id) && moduleById.has(id) ? moduleById.get(id) : null;
  }
  const allocateModuleId = idAllocator(modules);

  for (const group of groups) {
    let existing = null;
    if (mode === "single") {
      existing = resolveExistingModule(opts.targetModuleId);
    } else {
      const choice =
        opts.groupTargets && typeof opts.groupTargets === "object" ? opts.groupTargets[group.key] : undefined;
      if (choice && typeof choice === "object") {
        if (choice.type === "existing") existing = resolveExistingModule(choice.moduleId);
      } else {
        existing = resolveExistingModule(choice);
      }
    }

    if (existing) {
      group.target = {
        type: "existing",
        moduleId: existing.id,
        moduleTitle: typeof existing.title === "string" ? existing.title : "",
        isNew: false,
        existingSameName: false,
      };
      group.proposedTitle = uniqueModuleTitle(group.baseTitle, usedTitles);
      continue;
    }
    if (group.counts.add > 0) {
      const title = uniqueModuleTitle(group.baseTitle, usedTitles);
      usedTitles.add(title);
      const module = { id: allocateModuleId(), title, collapsed: false, links: [] };
      modules.push(module);
      moduleById.set(module.id, module);
      group.newModule = module;
      group.target = {
        type: "new",
        moduleId: module.id,
        moduleTitle: title,
        isNew: true,
        existingSameName: existingTitles.has(group.baseTitle),
      };
      group.proposedTitle = title;
      continue;
    }
    const title = uniqueModuleTitle(group.baseTitle, usedTitles);
    group.target = {
      type: "new",
      moduleId: null,
      moduleTitle: title,
      isNew: true,
      existingSameName: existingTitles.has(group.baseTitle),
    };
    group.proposedTitle = title;
  }

  // 每个目标只扫描一次已有链接。达到安全整数上限后也能跳过已占用的编号。
  const nextLinkIdByModule = new Map();
  function allocateLinkId(module) {
    if (!nextLinkIdByModule.has(module)) nextLinkIdByModule.set(module, idAllocator(module.links));
    return nextLinkIdByModule.get(module)();
  }

  for (const view of views) {
    if (view.status !== "add") continue;
    const target = view.group.target;
    const module = target.type === "existing" ? moduleById.get(target.moduleId) : view.group.newModule;
    if (!module) continue;
    module.links.push({
      id: allocateLinkId(module),
      title: view.title,
      url: view.url,
      aliases: [],
      iconType: "fa",
      icon: "fa-link",
    });
  }

  const nameCounts = new Map();
  for (const group of groups) nameCounts.set(group.baseTitle, (nameCounts.get(group.baseTitle) || 0) + 1);
  const seenNames = new Map();
  const resultGroups = groups.map((group) => {
    const duplicateIndex = (seenNames.get(group.baseTitle) || 0) + 1;
    seenNames.set(group.baseTitle, duplicateIndex);
    return {
      key: group.key,
      baseTitle: group.baseTitle,
      label: group.baseTitle,
      order: group.order,
      counts: { ...group.counts },
      target: { ...group.target },
      proposedTitle: group.proposedTitle,
      duplicateIndex,
      sameNameCount: nameCounts.get(group.baseTitle) || 1,
      existingSameName: group.target.type === "new" && existingTitles.has(group.baseTitle),
    };
  });

  const resultEntries = views.map((view) => ({
    index: view.index,
    sourceOrder: view.sourceOrder,
    title: view.title,
    url: view.url,
    key: view.key,
    valid: view.valid,
    reason: view.reason,
    reasonText: view.reasonText,
    folderKey: view.folderKey,
    folderLabel: view.folderLabel,
    folderPath: view.folderPath,
    groupKey: view.groupKey,
    status: view.status,
    forced: view.forced,
    conflict: view.conflict,
    target: { ...view.group.target },
    targetModuleId: view.group.target.moduleId,
    targetModuleTitle: view.group.target.moduleTitle,
  }));

  return {
    modules,
    entries: resultEntries,
    groups: resultGroups,
    summary,
    canConfirm: summary.add > 0,
    mode,
  };
}
