import test from "node:test";
import assert from "node:assert/strict";
import { dragMethods } from "../js/drag.mjs";

function makeModules() {
  return [
    {
      id: 1,
      title: "工作",
      links: [
        { id: 1, title: "A1", url: "https://a1.example/" },
        { id: 2, title: "A2", url: "https://a2.example/" },
        { id: 3, title: "A3", url: "https://a3.example/" },
      ],
    },
    {
      id: 2,
      title: "生活",
      links: [
        { id: 1, title: "B1", url: "https://b1.example/" },
        { id: 2, title: "B2", url: "https://b2.example/" },
      ],
    },
    { id: 3, title: "空模块", links: [] },
  ];
}

function makeEngines() {
  return [
    { id: 1, name: "Google" },
    { id: 2, name: "Bing" },
    { id: 3, name: "Baidu" },
  ];
}

function createHost(overrides = {}) {
  const host = {
    editMode: true,
    modules: [],
    searchEngines: [],
    sortables: [],
    linkRowRefs: {},
    $refs: {},
    $nextTick: (fn) => fn(),
    dragging: false,
    dropTarget: null,
    modalOpen: false,
    saves: 0,
    accepted: [],
    notices: [],
    saveConfig() {
      this.saves += 1;
    },
    acceptDrop(payload) {
      this.accepted.push(payload);
    },
    notify(message) {
      this.notices.push(message);
    },
    ...overrides,
  };
  for (const [name, fn] of Object.entries(dragMethods)) {
    host[name] = fn.bind(host);
  }
  return host;
}

function stubSortable(t) {
  const handlers = new Map();
  const created = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Sortable");
  globalThis.Sortable = {
    create(element, options) {
      const instance = {
        element,
        options,
        destroyed: 0,
        destroy() {
          this.destroyed += 1;
        },
      };
      handlers.set(element, options);
      created.push(instance);
      return instance;
    },
  };
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "Sortable", previous);
    else delete globalThis.Sortable;
  });
  return { handlers, created };
}

function stubMatchMedia(t, matches) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    enumerable: true,
    writable: true,
    value: {
      matchMedia(query) {
        return {
          matches: query.includes("prefers-reduced-motion") ? matches : false,
        };
      },
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete globalThis.window;
  });
}

function matchesCompound(el, compound) {
  let rest = compound;
  const tag = rest.match(/^[a-zA-Z][\w-]*/);
  if (tag) {
    if (el.tagName.toLowerCase() !== tag[0].toLowerCase()) return false;
    rest = rest.slice(tag[0].length);
  }
  for (const cls of rest.match(/\.[\w-]+/g) || []) {
    if (!el.classes.has(cls.slice(1))) return false;
  }
  for (const attr of rest.match(/\[[^\]]+\]/g) || []) {
    const name = attr.slice(1, -1).split("=")[0].trim();
    if (el.getAttribute(name) == null) return false;
  }
  return true;
}

function matchesSelector(el, selector) {
  return selector.split(",").some((part) => {
    const chain = part.trim().split(/\s+/);
    if (!matchesCompound(el, chain[chain.length - 1])) return false;
    let node = el;
    for (let i = chain.length - 2; i >= 0; i -= 1) {
      node = node.parentElement;
      while (node && !matchesCompound(node, chain[i])) node = node.parentElement;
      if (!node) return false;
    }
    return true;
  });
}

function makeElement({
  tag = "div",
  classes = [],
  attrs = {},
  parent = null,
  contentEditable = false,
} = {}) {
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    classes: new Set(classes),
    attrs: { ...attrs },
    children: [],
    parentElement: parent,
    isContentEditable: contentEditable,
    ownerDocument: null,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name)
        ? this.attrs[name]
        : null;
    },
    matches(selector) {
      return matchesSelector(this, selector);
    },
    closest(selector) {
      for (let node = this; node; node = node.parentElement) {
        if (matchesSelector(node, selector)) return node;
      }
      return null;
    },
    append(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentElement) {
        const old = child.parentElement.children.indexOf(child);
        if (old !== -1) child.parentElement.children.splice(old, 1);
      }
      const index = ref ? this.children.indexOf(ref) : -1;
      this.children.splice(
        index === -1 ? this.children.length : index,
        0,
        child
      );
      child.parentElement = this;
      return child;
    },
    remove() {
      const parent = this.parentElement;
      if (!parent) return;
      const index = parent.children.indexOf(this);
      if (index !== -1) parent.children.splice(index, 1);
      this.parentElement = null;
    },
    querySelectorAll(selector) {
      const result = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) result.push(child);
          walk(child);
        }
      };
      walk(this);
      return result;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
  };
  return el;
}

function setupHost(
  t,
  { editMode = true, modules = makeModules(), searchEngines = makeEngines() } = {}
) {
  const stub = stubSortable(t);
  const host = createHost({ editMode, modules, searchEngines });
  const enginesContainer = makeElement({ classes: ["search-engines-tabs"] });
  for (const engine of searchEngines) {
    const wrap = makeElement({
      classes: ["engine-wrap"],
      attrs: { "data-id": String(engine.id) },
    });
    const button = makeElement({
      tag: "button",
      classes: ["search-engine-tab"],
    });
    button.append(makeElement({ tag: "i", classes: ["drag-handle"] }));
    wrap.append(button);
    wrap.append(makeElement({ tag: "button", classes: ["tool"] }));
    enginesContainer.append(wrap);
  }
  enginesContainer.append(
    makeElement({ tag: "button", classes: ["tool", "add-search-engine-tab"] })
  );
  const modulesContainer = makeElement({ classes: ["modules"] });
  for (const module of modules) {
    const moduleEl = makeElement({
      tag: "article",
      classes: ["link-module"],
      attrs: { "data-id": String(module.id) },
    });
    const row = makeElement({ classes: ["row"] });
    for (const link of module.links) {
      row.append(
        makeElement({
          tag: "div",
          classes: ["link-item"],
          attrs: {
            "data-link-id": String(link.id),
            "data-module-id": String(module.id),
          },
        })
      );
    }
    row.append(makeElement({ tag: "button", classes: ["add-link-tile"] }));
    moduleEl.append(row);
    modulesContainer.append(moduleEl);
    host.linkRowRefs[module.id] = row;
  }
  host.$refs = { searchEnginesContainer: enginesContainer, modulesContainer };
  host.initSortable();
  return {
    host,
    ...stub,
    refs: host.$refs,
    enginesContainer,
    modulesContainer,
  };
}

function dragLink(host, handlers, source, target, oldIndex, newIndex, originalEvent) {
  const from = host.linkRowRefs[source.id];
  const to = host.linkRowRefs[target.id];
  const item = from.querySelectorAll(".link-item")[oldIndex];
  from.children.splice(from.children.indexOf(item), 1);
  const ref =
    to.querySelectorAll(".link-item")[newIndex] ||
    to.querySelector(".add-link-tile");
  to.insertBefore(item, ref || null);
  handlers.get(from).onEnd({ from, to, item, oldIndex, newIndex, originalEvent });
}

function dragInContainer(container, handlers, item, oldIndex, newIndex) {
  container.children.splice(container.children.indexOf(item), 1);
  const ref = container.children[newIndex] || null;
  container.insertBefore(item, ref);
  handlers.get(container).onEnd({ from: container, item, oldIndex, newIndex });
}

function dragEvent({ target = null, dataTransfer = null, relatedTarget = null } = {}) {
  return {
    target,
    dataTransfer,
    relatedTarget,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

function dataTransfer({ data = {}, types, files = [], items = [] } = {}) {
  const resolvedTypes = types ?? [
    ...Object.keys(data),
    ...(files.length > 0 ? ["Files"] : []),
  ];
  return {
    types: resolvedTypes,
    files,
    items,
    dropEffect: "none",
    getData(type) {
      return Object.prototype.hasOwnProperty.call(data, type) ? data[type] : "";
    },
  };
}

function makeFile(name, type = "text/html") {
  return { name, type };
}

test("initSortable 绑定引擎、模块与链接行，并保留 .tool 点击", (t) => {
  const { host, handlers, refs } = setupHost(t);
  const engineOptions = handlers.get(refs.searchEnginesContainer);
  assert.equal(engineOptions.draggable, ".engine-wrap");
  assert.equal(engineOptions.handle, ".drag-handle");
  assert.equal(engineOptions.filter, ".tool");
  assert.equal(engineOptions.preventOnFilter, false);
  assert.equal(engineOptions.animation, 150);
  assert.equal(engineOptions.ghostClass, "sortable-ghost");
  const moduleOptions = handlers.get(refs.modulesContainer);
  assert.equal(moduleOptions.draggable, ".link-module");
  assert.equal(moduleOptions.handle, ".panel-drag-icon");
  assert.equal(moduleOptions.filter, ".tool");
  assert.equal(moduleOptions.preventOnFilter, false);
  for (const module of host.modules) {
    const options = handlers.get(host.linkRowRefs[module.id]);
    assert.equal(options.group, "links");
    assert.equal(options.draggable, ".link-item");
    assert.equal(options.filter, ".tool, .add-link-tile");
    assert.equal(options.preventOnFilter, false);
    assert.equal(options.animation, 150);
    assert.equal(typeof options.onStart, "function");
    assert.equal(typeof options.onEnd, "function");
  }
  assert.equal(host.sortables.length, 2 + host.modules.length);
});

test("prefers-reduced-motion: reduce 时关闭 Sortable 动画", (t) => {
  stubMatchMedia(t, true);
  const { host, handlers, refs } = setupHost(t);
  assert.equal(handlers.get(refs.searchEnginesContainer).animation, 0);
  assert.equal(handlers.get(refs.modulesContainer).animation, 0);
  assert.equal(handlers.get(host.linkRowRefs[host.modules[0].id]).animation, 0);
});

test("重新初始化先销毁旧实例，退出编辑模式后不保留拖拽", (t) => {
  const { host, created, handlers, refs } = setupHost(t);
  const firstCount = created.length;
  host.initSortable();
  for (const instance of created.slice(0, firstCount)) {
    assert.equal(instance.destroyed, 1);
  }
  assert.equal(created.length, firstCount * 2);
  assert.equal(host.sortables.length, firstCount);
  host.editMode = false;
  host.initSortable();
  assert.equal(host.sortables.length, 0);
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  for (const instance of created) assert.equal(instance.destroyed, 1);
});

test("destroySortables 可重复调用，清理内部来源与放置提示", (t) => {
  const { host, handlers, created, refs } = setupHost(t);
  handlers.get(refs.searchEnginesContainer).onStart({});
  host.dragging = true;
  host.dropTarget = 1;
  host.destroySortables();
  for (const instance of created) assert.equal(instance.destroyed, 1);
  assert.equal(host.sortables.length, 0);
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  const drop = dragEvent({ target: makeElement({ tag: "body" }), dataTransfer: dt });
  host.onPageDrop(drop);
  assert.equal(host.accepted.length, 1);
  host.destroySortables();
  assert.equal(host.sortables.length, 0);
});

test("搜索引擎拖拽还原 DOM 后更新数据并只保存一次", (t) => {
  const { host, handlers, enginesContainer } = setupHost(t);
  host.saves = 0;
  const wraps = enginesContainer.querySelectorAll(".engine-wrap");
  const originalDom = [...enginesContainer.children];
  dragInContainer(enginesContainer, handlers, wraps[0], 0, 2);
  assert.deepEqual(enginesContainer.children, originalDom);
  assert.deepEqual(host.searchEngines.map((e) => e.id), [2, 3, 1]);
  assert.equal(host.saves, 1);
});

test("搜索引擎与模块拖到原位置不保存", (t) => {
  const { host, handlers, enginesContainer, modulesContainer } = setupHost(t);
  host.saves = 0;
  const wraps = enginesContainer.querySelectorAll(".engine-wrap");
  dragInContainer(enginesContainer, handlers, wraps[1], 1, 1);
  const modules = modulesContainer.querySelectorAll(".link-module");
  dragInContainer(modulesContainer, handlers, modules[1], 1, 1);
  assert.equal(host.saves, 0);
  assert.deepEqual(host.searchEngines.map((e) => e.id), [1, 2, 3]);
  assert.deepEqual(host.modules.map((m) => m.id), [1, 2, 3]);
});

test("模块拖拽还原 DOM 后更新数据并只保存一次", (t) => {
  const { host, handlers, modulesContainer } = setupHost(t);
  host.saves = 0;
  const modules = modulesContainer.querySelectorAll(".link-module");
  const originalDom = [...modulesContainer.children];
  dragInContainer(modulesContainer, handlers, modules[0], 0, 2);
  assert.deepEqual(modulesContainer.children, originalDom);
  assert.deepEqual(host.modules.map((m) => m.id), [2, 3, 1]);
  assert.equal(host.saves, 1);
});

test("跨模块拖到首位时移动链接并只保存一次", (t) => {
  const { host, handlers } = setupHost(t);
  const [source, target] = host.modules;
  host.saves = 0;
  const first = source.links[0];
  dragLink(host, handlers, source, target, 0, 0);
  assert.equal(target.links[0], first);
  assert.equal(target.links[0].id, 3);
  assert.equal(source.links.length, 2);
  assert.equal(host.saves, 1);
});

test("拖入空模块时保留原编号", (t) => {
  const { host, handlers } = setupHost(t);
  const [source, , empty] = host.modules;
  host.saves = 0;
  const second = source.links[1];
  dragLink(host, handlers, source, empty, 1, 0);
  assert.equal(empty.links[0], second);
  assert.equal(empty.links[0].id, 2);
  assert.equal(host.saves, 1);
});

test("跨模块遇到相同编号时分配未占用编号，删除移入链接后原有链接保留", (t) => {
  const { host, handlers } = setupHost(t);
  const [source, target] = host.modules;
  const original = structuredClone(target.links);
  const first = source.links[0];
  dragLink(host, handlers, source, target, 0, 1);
  assert.equal(target.links[1].url, first.url);
  assert.equal(target.links[1].id, 3);
  const movedId = target.links[1].id;
  target.links = target.links.filter((link) => link.id !== movedId);
  assert.deepEqual(target.links, original);
});

test("同模块重新排序保留编号，交回 Vue 前恢复节点顺序", (t) => {
  const { host, handlers } = setupHost(t);
  const [source] = host.modules;
  const row = host.linkRowRefs[source.id];
  const nodes = [...row.children];
  host.saves = 0;
  dragLink(host, handlers, source, source, 0, 2);
  assert.deepEqual(source.links.map((link) => link.id), [2, 3, 1]);
  assert.deepEqual(row.children, nodes);
  assert.equal(host.saves, 1);
});

test("链接拖回原位置不保存", (t) => {
  const { host, handlers } = setupHost(t);
  const [source] = host.modules;
  const row = host.linkRowRefs[source.id];
  const nodes = [...row.children];
  host.saves = 0;
  dragLink(host, handlers, source, source, 1, 1);
  assert.deepEqual(source.links.map((link) => link.id), [1, 2, 3]);
  assert.deepEqual(row.children, nodes);
  assert.equal(host.saves, 0);
});

test("快速跨过中间模块时，以实际落下的行为目标", (t) => {
  const { host, handlers } = setupHost(t);
  const [source, middle, empty] = host.modules;
  const [first] = source.links;
  const originalMiddle = structuredClone(middle.links);
  host.saves = 0;
  const emptyRow = host.linkRowRefs[empty.id];
  dragLink(host, handlers, source, middle, 0, 1, {
    type: "drop",
    target: {
      closest: (selector) =>
        selector === ".link-module .row" ? emptyRow : null,
    },
  });
  assert.deepEqual(middle.links, originalMiddle);
  assert.deepEqual(empty.links, [first]);
  assert.equal(host.saves, 1);
});

test("快速连续换位时补上预览尚未跟上的最后一次换位", (t) => {
  const { host, handlers } = setupHost(t);
  const [source] = host.modules;
  const row = host.linkRowRefs[source.id];
  const last = row.querySelectorAll(".link-item")[2];
  host.saves = 0;
  dragLink(host, handlers, source, source, 0, 1, {
    type: "drop",
    target: {
      closest: (selector) => {
        if (selector === ".link-module .row") return row;
        if (selector === ".link-item") return last;
        return null;
      },
    },
  });
  assert.deepEqual(source.links.map((link) => link.id), [2, 3, 1]);
  assert.equal(host.saves, 1);
});

test("快速落点按 .link-item 计数，不把添加按钮算作链接", (t) => {
  const { host } = setupHost(t);
  const [source, target, empty] = host.modules;
  const targetRow = host.linkRowRefs[target.id];
  const result = host.linkDropPosition({
    from: host.linkRowRefs[source.id],
    to: host.linkRowRefs[empty.id],
    oldIndex: 0,
    newIndex: 1,
    originalEvent: {
      type: "drop",
      target: {
        closest: (selector) =>
          selector === ".link-module .row" ? targetRow : null,
      },
    },
  });
  assert.equal(result.row, targetRow);
  assert.equal(result.index, 2);
});

test("nextLinkId 保持旧版编号分配规则", () => {
  const host = createHost();
  assert.equal(host.nextLinkId([]), 1);
  assert.equal(host.nextLinkId([{ id: 1 }, { id: 2 }]), 3);
  assert.equal(host.nextLinkId([{ id: 1 }, { id: 3 }]), 4);
});

test("内部拖拽期间及 onEnd 同轮事件不会把 URI 当作外部新增", async (t) => {
  const { host, handlers, enginesContainer } = setupHost(t);
  const options = handlers.get(enginesContainer);
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://external.example/" } });
  options.onStart({});
  const over = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDragOver(over);
  assert.equal(over.defaultPrevented, false);
  assert.equal(host.dragging, false);
  const drop = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDrop(drop);
  assert.equal(host.accepted.length, 0);
  assert.equal(host.notices.length, 0);
  host.saves = 0;
  const wraps = enginesContainer.querySelectorAll(".engine-wrap");
  dragInContainer(enginesContainer, handlers, wraps[0], 0, 1);
  assert.equal(host.saves, 1);
  const dropAfterEnd = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDrop(dropAfterEnd);
  assert.equal(host.accepted.length, 0);
  await Promise.resolve();
  const externalDrop = dragEvent({
    target: body,
    dataTransfer: dataTransfer({
      data: { "text/uri-list": "https://external.example/" },
    }),
  });
  host.onPageDrop(externalDrop);
  assert.equal(host.accepted.length, 1);
  assert.deepEqual(host.accepted[0].entries, [
    { title: "external.example", url: "https://external.example/" },
  ]);
});

test("页内拖拽来源在 dragstart 记录，新的 dragstart 清除旧来源", (t) => {
  const { host } = setupHost(t);
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  const internalTargets = [
    makeElement({ classes: ["link-item"] }),
    makeElement({ tag: "a", attrs: { "data-link-id": "1" } }),
    makeElement({ tag: "i", classes: ["panel-drag-icon"] }),
    makeElement({ tag: "i", classes: ["drag-handle"] }),
    makeElement({ classes: ["link-module"] }),
    makeElement({ classes: ["engine-wrap"] }),
    makeElement({ tag: "button", classes: ["search-engine-tab"] }),
  ];
  for (const target of internalTargets) {
    host.onPageDragStart({ target });
    const drop = dragEvent({ target: body, dataTransfer: dt });
    host.onPageDrop(drop);
    assert.equal(host.accepted.length, 0, "内部来源不应触发新增");
  }
  assert.equal(host.notices.length, 0);
  host.onPageDragStart({ target: body });
  const externalDrop = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDrop(externalDrop);
  assert.equal(host.accepted.length, 1);
});

test("非编辑模式拖动页内链接仍视为内部来源", (t) => {
  const { host } = setupHost(t, { editMode: false });
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  host.onPageDragStart({
    target: makeElement({ tag: "a", attrs: { "data-link-id": "1" } }),
  });
  const drop = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDrop(drop);
  assert.equal(host.accepted.length, 0);
});

test("dragend 清除外部提示并结束内部来源", (t) => {
  const host = createHost({ modules: makeModules() });
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  host.onPageDragStart({ target: makeElement({ classes: ["link-item"] }) });
  host.dragging = true;
  host.dropTarget = 1;
  host.onPageDragEnd();
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  host.onPageDrop(dragEvent({ target: body, dataTransfer: dt }));
  assert.equal(host.accepted.length, 1);
});

test("外部 dragover 设置模块/页面落点，仅对可接收数据提示", (t) => {
  const host = createHost({ modules: makeModules() });
  const moduleEl = makeElement({
    tag: "article",
    classes: ["link-module"],
    attrs: { "data-id": "2" },
  });
  const linkEl = makeElement({ tag: "div", classes: ["link-item"] });
  moduleEl.append(linkEl);
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  const overModule = dragEvent({ target: linkEl, dataTransfer: dt });
  host.onPageDragOver(overModule);
  assert.equal(overModule.defaultPrevented, true);
  assert.equal(dt.dropEffect, "copy");
  assert.equal(host.dragging, true);
  assert.equal(host.dropTarget, 2);
  const overPage = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDragOver(overPage);
  assert.equal(host.dropTarget, "page");
  const privateDt = dataTransfer({ types: ["application/x-moz-file"] });
  const overPrivate = dragEvent({ target: body, dataTransfer: privateDt });
  host.onPageDragOver(overPrivate);
  assert.equal(overPrivate.defaultPrevented, true);
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  const emptyOver = dragEvent({ target: body, dataTransfer: dataTransfer() });
  host.onPageDragOver(emptyOver);
  // Some browser UI drags hide all formats until drop. Accept dragover to receive it.
  assert.equal(emptyOver.defaultPrevented, true);
  assert.equal(host.dropTarget, null);
});

test("Edge 只允许链接时不强制复制，拖入不请求移动源收藏", () => {
  const host = createHost();
  for (const [allowed, effect] of [["link", "link"], ["linkMove", "link"], ["copyLink", "copy"], ["move", "none"]]) {
    const dt = dataTransfer({ types: ["text/html"] });
    dt.effectAllowed = allowed;
    const event = dragEvent({ dataTransfer: dt });
    host.onPageDragOver(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(dt.dropEffect, effect);
    assert.equal(host.dragging, effect !== "none");
  }
});

test("Edge 拖入 HTML 片段时无需完整书签文件，脚本及非网页地址忽略", () => {
  const host = createHost({ modules: makeModules() });
  const target = makeElement({ classes: ["link-module"], attrs: { "data-id": "2" } });
  const dt = dataTransfer({ data: { "text/html": `<!--StartFragment--><a href="https://example.com/?x=1&amp;y=2"><strong>文档</strong> &amp; 示例</a>
    <a href="javascript:void(0)">跳过</a><a href="/relative">相对路径</a>
    <script><a href="https://ignored.example/">跳过</a></script><!--EndFragment-->` } });
  host.onPageDrop(dragEvent({ target, dataTransfer: dt }));
  assert.deepEqual(host.accepted, [{ file: null, moduleId: 2, entries: [
    { title: "文档 & 示例", url: "https://example.com/?x=1&y=2" },
  ] }]);
});

test("同一收藏的多种表示只添加一次，网址优先，按地址关联标题", () => {
  const host = createHost();
  for (const type of ["text/uri-list", "URL", "text/plain"]) {
    const dt = dataTransfer({ files: [makeFile("收藏.url", "application/octet-stream")], data: {
      [type]: "https://example.org/",
      "text/html": '<a href="https://other.example/">无关链接</a><a href="https://EXAMPLE.org:443">Edge 收藏</a>',
    } });
    host.onPageDrop(dragEvent({ dataTransfer: dt }));
    assert.deepEqual(host.accepted.at(-1).entries, [{ title: "Edge 收藏", url: "https://example.org/" }]);
  }
  assert.equal(host.accepted.length, 3);
});

test("Edge 拖入同一网址时保留中文收藏原名，不让域名覆盖名称", () => {
  const url = "https://www.baidu.com/";
  const host = createHost();
  for (const [extra, expected, files = []] of [
    [{ "text/plain": "我的百度" }, "我的百度"],
    [{ "text/plain": `常用搜索\r\n${url}` }, "常用搜索"],
    [{ "text/x-moz-url": `${url}\n资料检索` }, "资料检索"],
    [{ "text/html": `<a href="${url}" title="百度 &amp; 工具">${url}</a>` }, "百度 & 工具"],
    [{ "text/html": `<a href="${url}" aria-label="查资料"><img alt=""></a>` }, "查资料"],
    [{ "text/html": `<a href="${url}">我的搜索入口</a>` }, "我的搜索入口"],
    [{ "text/plain": url }, "工作搜索", [makeFile("工作搜索.url", "application/octet-stream")]],
    [{ "text/plain": url, "text/html": `<a href="${url}">www.baidu.com</a>` }, "百度"],
    [{}, "百度"],
  ]) {
    const dt = dataTransfer({ files, data: { "text/uri-list": url, ...extra } });
    host.onPageDrop(dragEvent({ dataTransfer: dt }));
    assert.deepEqual(host.accepted.at(-1).entries, [{ title: expected, url }]);
  }
});

test("仅网址时可复用已保存名称，显式标题优先，不跨站点套用标题", () => {
  const url = "https://www.baidu.com/";
  const host = createHost({ modules: [{ id: 1, links: [{ title: "常用检索", url }] }] });
  const drop = data => {
    host.onPageDrop(dragEvent({ dataTransfer: dataTransfer({ data }) }));
    return host.accepted.at(-1).entries;
  };
  assert.equal(drop({ "text/plain": url })[0].title, "常用检索");
  assert.equal(drop({ "text/uri-list": url, "text/plain": "新名字" })[0].title, "新名字");
  const entries = drop({
    "text/uri-list": "https://baidu.com/\nhttps://www.baidu.com.example.org/\nhttps://unknown.example/",
    "text/plain": "单个标题",
    "text/html": '<a href="https://different.example/">无关收藏</a>',
  });
  assert.deepEqual(entries.map(e => e.title), ["百度", "www.baidu.com.example.org", "unknown.example"]);
});

test("Windows .url 和 .website 快捷方式支持 UTF-8 与 UTF-16，忽略图标和无效地址", async () => {
  const host = createHost();
  const text = "\uFEFF[other]\r\nURL=https://ignored.example/\r\n[InternetShortcut]\r\nURL=https://example.org/?q=a=b\r\nIconFile=ignored";
  const files = [new File([text], "书签.url"), new File([Buffer.from(text, "utf16le")], "资料.WEBSITE")];
  await host.onPageDrop(dragEvent({ dataTransfer: dataTransfer({ files }) }));
  assert.deepEqual(host.accepted[0].entries, ["书签", "资料"].map(title => ({title, url: "https://example.org/?q=a=b"})));
  for (const content of ["[InternetShortcut]\nURL=javascript:alert(1)", "URL=https://example.org/", "a".repeat(65537)]) {
    await host.onPageDrop(dragEvent({ dataTransfer: dataTransfer({ files: [new File([content], "忽略.url")] }) }));
  }
  assert.equal(host.accepted.length, 1);
  assert.equal(host.notices.length, 3);
});

test("dragleave 仅在离开页面时清除提示", (t) => {
  const host = createHost({ modules: makeModules() });
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  host.onPageDragOver(dragEvent({ target: body, dataTransfer: dt }));
  assert.equal(host.dragging, true);
  const inside = makeElement({ tag: "div" });
  inside.ownerDocument = {
    documentElement: { contains: (node) => node === inside },
  };
  host.onPageDragLeave({ relatedTarget: inside });
  assert.equal(host.dragging, true);
  assert.equal(host.dropTarget, "page");
  host.onPageDragLeave({ relatedTarget: null });
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
});

test("表单输入区保留原生拖放行为", (t) => {
  const host = createHost({ modules: makeModules() });
  const dt = dataTransfer({ data: { "text/plain": "https://example.com/" } });
  for (const target of [
    makeElement({ tag: "input" }),
    makeElement({ tag: "textarea" }),
    makeElement({ contentEditable: true }),
  ]) {
    host.dragging = true;
    host.dropTarget = 1;
    const over = dragEvent({ target, dataTransfer: dt });
    host.onPageDragOver(over);
    assert.equal(over.defaultPrevented, false);
    assert.equal(host.dragging, false);
    const drop = dragEvent({ target, dataTransfer: dt });
    host.onPageDrop(drop);
    assert.equal(drop.defaultPrevented, false);
    assert.equal(host.accepted.length, 0);
    assert.equal(host.notices.length, 0);
  }
});

test("弹窗打开时不触发页面级新增，弹窗输入框保留原生行为", (t) => {
  const host = createHost({ modules: makeModules(), modalOpen: true });
  const body = makeElement({ tag: "body" });
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  const over = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDragOver(over);
  assert.equal(over.defaultPrevented, true);
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  const drop = dragEvent({ target: body, dataTransfer: dt });
  host.onPageDrop(drop);
  assert.equal(drop.defaultPrevented, true);
  assert.equal(host.accepted.length, 0);
  assert.equal(host.notices.length, 0);
  const input = makeElement({ tag: "input" });
  const inputDrop = dragEvent({ target: input, dataTransfer: dt });
  host.onPageDrop(inputDrop);
  assert.equal(inputDrop.defaultPrevented, false);
  assert.equal(host.accepted.length, 0);
});

test("外部 drop 解析 text/uri-list，忽略注释空行并绑定落点模块", (t) => {
  const host = createHost({ modules: makeModules() });
  const moduleEl = makeElement({
    tag: "article",
    classes: ["link-module"],
    attrs: { "data-id": "2" },
  });
  const linkEl = makeElement({ tag: "div", classes: ["link-item"] });
  moduleEl.append(linkEl);
  const dt = dataTransfer({
    data: {
      "text/uri-list":
        "# comment\r\n\r\nhttps://example.com/a\r\nhttps://other.test:8443/b#frag\r\n",
      "text/x-moz-url": "https://ignored.test/\nIgnored",
      "text/plain": "https://ignored.test/",
    },
  });
  host.dragging = true;
  host.dropTarget = 2;
  const event = dragEvent({ target: linkEl, dataTransfer: dt });
  host.onPageDrop(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  assert.equal(host.notices.length, 0);
  assert.equal(host.accepted.length, 1);
  const payload = host.accepted[0];
  assert.equal(payload.file, null);
  assert.equal(payload.moduleId, 2);
  assert.deepEqual(payload.entries, [
    { title: "example.com", url: "https://example.com/a" },
    { title: "other.test", url: "https://other.test:8443/b#frag" },
  ]);
});

test("外部单个链接落在空白页时 moduleId 为 null，标题回退主机名", (t) => {
  const host = createHost({ modules: makeModules() });
  const event = dragEvent({
    target: makeElement({ tag: "body" }),
    dataTransfer: dataTransfer({
      data: { "text/plain": "https://Example.COM:8443/path" },
    }),
  });
  host.onPageDrop(event);
  assert.deepEqual(host.accepted, [
    {
      file: null,
      moduleId: null,
      entries: [{ title: "example.com", url: "https://Example.COM:8443/path" }],
    },
  ]);
});

test("x-moz-url 采用可信标题并在缺少标题时回退主机名", (t) => {
  const host = createHost({ modules: makeModules() });
  host.onPageDrop(
    dragEvent({
      target: makeElement({ tag: "body" }),
      dataTransfer: dataTransfer({
        data: {
          "text/x-moz-url":
            "https://example.com/\nExample Domain\nhttps://two.test/path\n\n",
        },
      }),
    })
  );
  assert.deepEqual(host.accepted[0].entries, [
    { title: "Example Domain", url: "https://example.com/" },
    { title: "two.test", url: "https://two.test/path" },
  ]);
  host.onPageDrop(
    dragEvent({
      target: makeElement({ tag: "body" }),
      dataTransfer: dataTransfer({
        data: { "text/x-moz-url": "https://one.test/\nhttps://two.test/" },
      }),
    })
  );
  assert.deepEqual(host.accepted[1].entries, [
    { title: "one.test", url: "https://one.test/" },
    { title: "two.test", url: "https://two.test/" },
  ]);
});

test("纯 URL 的 text/plain 忽略注释空行并支持多链接", (t) => {
  const host = createHost({ modules: makeModules() });
  host.onPageDrop(
    dragEvent({
      target: makeElement({ tag: "body" }),
      dataTransfer: dataTransfer({
        data: {
          "text/plain":
            "\uFEFF# 标题\r\n\r\nhttps://a.test/\r\nhttps://b.test/x\r\n",
        },
      }),
    })
  );
  assert.deepEqual(host.accepted[0].entries, [
    { title: "a.test", url: "https://a.test/" },
    { title: "b.test", url: "https://b.test/x" },
  ]);
});

test("text/plain 混入非 URL 文本时不采用，uri-list 无效时回退后续格式", (t) => {
  const host = createHost({ modules: makeModules() });
  host.onPageDrop(
    dragEvent({
      target: makeElement({ tag: "body" }),
      dataTransfer: dataTransfer({
        data: { "text/plain": "https://example.com/\n相关说明" },
      }),
    })
  );
  assert.equal(host.accepted.length, 0);
  assert.equal(host.notices.length, 1);
  assert.match(host.notices[0], /粘贴/);
  host.onPageDrop(
    dragEvent({
      target: makeElement({ tag: "body" }),
      dataTransfer: dataTransfer({
        data: {
          "text/uri-list": "javascript:alert(1)\r\n# note",
          "text/plain": "https://fallback.test/doc",
        },
      }),
    })
  );
  assert.equal(host.accepted.length, 1);
  assert.deepEqual(host.accepted[0].entries, [
    { title: "fallback.test", url: "https://fallback.test/doc" },
  ]);
});

test("只含非 HTTP(S) 或带凭据地址时提示且不新增", (t) => {
  const host = createHost({ modules: makeModules() });
  for (const payload of [
    "javascript:alert(1)",
    "ftp://example.com/file",
    "https://user:pass@example.com/",
    "https://example.com/\n说明",
  ]) {
    host.onPageDrop(
      dragEvent({
        target: makeElement({ tag: "body" }),
        dataTransfer: dataTransfer({ data: { "text/plain": payload } }),
      })
    );
  }
  assert.equal(host.accepted.length, 0);
  assert.equal(host.notices.length, 4);
});

test("无法读取拖入数据时提示替代入口", (t) => {
  const host = createHost({ modules: makeModules() });
  const body = makeElement({ tag: "body" });
  const noData = dragEvent({ target: body });
  host.onPageDrop(noData);
  assert.equal(noData.defaultPrevented, true);
  assert.equal(host.notices.length, 1);
  assert.match(host.notices[0], /粘贴/);
  const throwing = {
    types: ["text/plain"],
    files: [],
    items: [],
    getData() {
      throw new Error("blocked");
    },
  };
  host.onPageDrop(dragEvent({ target: body, dataTransfer: throwing }));
  assert.equal(host.accepted.length, 0);
  assert.equal(host.notices.length, 2);
});

test("单个 HTML 书签文件优先于 URL 数据交给 acceptDrop", (t) => {
  const host = createHost({ modules: makeModules() });
  const moduleEl = makeElement({
    tag: "article",
    classes: ["link-module"],
    attrs: { "data-id": "1" },
  });
  const file = makeFile("Bookmarks.HTML");
  const dt = dataTransfer({
    files: [file],
    data: { "text/uri-list": "https://ignored.example/" },
  });
  const event = dragEvent({ target: moduleEl, dataTransfer: dt });
  host.onPageDrop(event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(host.accepted.length, 1);
  assert.equal(host.accepted[0].file, file);
  assert.deepEqual(host.accepted[0].entries, []);
  assert.equal(host.accepted[0].moduleId, 1);
});

test("书签文件按扩展名或 text/html 识别，多文件、非 HTML 与文件夹给出提示", (t) => {
  const host = createHost({ modules: makeModules() });
  const body = makeElement({ tag: "body" });
  const htm = makeFile("bookmarks.htm", "");
  host.onPageDrop(
    dragEvent({ target: body, dataTransfer: dataTransfer({ files: [htm] }) })
  );
  const typed = makeFile("export", "text/html");
  host.onPageDrop(
    dragEvent({ target: body, dataTransfer: dataTransfer({ files: [typed] }) })
  );
  assert.deepEqual(host.accepted.map((item) => item.file), [htm, typed]);
  host.onPageDrop(
    dragEvent({
      target: body,
      dataTransfer: dataTransfer({ files: [htm, typed] }),
    })
  );
  host.onPageDrop(
    dragEvent({
      target: body,
      dataTransfer: dataTransfer({ files: [makeFile("notes.txt", "text/plain")] }),
    })
  );
  host.onPageDrop(
    dragEvent({
      target: body,
      dataTransfer: dataTransfer({
        types: ["Files"],
        files: [],
        items: [
          { kind: "file", webkitGetAsEntry: () => ({ isDirectory: true }) },
        ],
      }),
    })
  );
  assert.equal(host.accepted.length, 2);
  assert.equal(host.notices.length, 3);
});

test("外部 dragstart 清理已有放置提示，随后仍可接收 drop", (t) => {
  const host = createHost({ modules: makeModules() });
  host.dragging = true;
  host.dropTarget = 2;
  const body = makeElement({ tag: "body" });
  host.onPageDragStart({ target: body });
  assert.equal(host.dragging, false);
  assert.equal(host.dropTarget, null);
  const dt = dataTransfer({ data: { "text/uri-list": "https://example.com/" } });
  host.onPageDrop(dragEvent({ target: body, dataTransfer: dt }));
  assert.equal(host.accepted.length, 1);
});

test("Sortable 未加载时记录错误且不抛出", (t) => {
  const host = createHost({ editMode: true, modules: makeModules() });
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Sortable");
  delete globalThis.Sortable;
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "Sortable", previous);
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    host.initSortable();
  } finally {
    console.error = originalError;
  }
  assert.equal(host.sortables.length, 0);
});
