import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { iconNames } from "../js/icon-names.mjs";
import { filterIcons, IconPicker, loadIconCatalog } from "../js/icons.mjs";

const catalog = JSON.parse(await readFile(new URL("../assets/fa-4.7.json", import.meta.url), "utf8"));

test("the bundled classes and optional catalog match the independent FA 4.7.0 list including aliases", async () => {
  const fixture = await readFile(new URL("fixtures/font-awesome-4.7.0-icons.txt", import.meta.url), "utf8");
  const expected = fixture.trim().split(/\s+/);
  assert.equal(expected.length, 786);
  assert.deepEqual(iconNames, expected);
  assert.deepEqual(Object.keys(catalog), expected);
  const common = filterIcons("", catalog, true);
  assert.equal(new Set(common).size, common.length);
  assert.ok(common.every(name => expected.includes(name)));
  assert.ok(common.includes("fa-github"));
});

test("search accepts names, mixed case, Chinese keywords and mixed terms, preferring exact names", () => {
  const github = ["fa-github", "fa-github-alt", "fa-github-square"];
  assert.deepEqual(filterIcons(" GitHub ", catalog), github);
  assert.deepEqual(filterIcons("fa-github"), github);
  assert.deepEqual(filterIcons("章鱼猫", catalog), github);
  assert.deepEqual(filterIcons("代码 ＧｉｔＨｕｂ", catalog), github);
  assert.equal(filterIcons("book")[0], "fa-book");
  assert.ok(filterIcons("搜索", catalog).includes("fa-search"));
  assert.ok(filterIcons("链接", catalog).includes("fa-link"));
  assert.deepEqual(filterIcons("fa-not-a-real-icon", catalog), []);
  assert.deepEqual(filterIcons("未收录", catalog), []);
});

test("metadata loads lazily, rejects missing or incomplete data and caches only successful requests", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async url => {
    assert.equal(url.href, new URL("../assets/fa-4.7.json", import.meta.url).href);
    return Response.json(catalog);
  });
  const picker = makePicker();
  assert.equal(fetch.mock.callCount(), 0);
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 404 }));
  await picker.load();
  assert.equal(picker.status, "error");
  assert.equal(picker.current, "fa-star");
  fetch.mock.mockImplementationOnce(async () => Response.json({ "fa-injected": "假图标" }));
  await assert.rejects(loadIconCatalog(), /Incomplete/);
  const first = loadIconCatalog();
  assert.equal(loadIconCatalog(), first);
  await picker.load();
  assert.equal(picker.status, "ready");
  assert.deepEqual(picker.catalog, catalog);
  assert.equal(fetch.mock.callCount(), 3);
});

function makePicker(defaultIcon = "fa-link") {
  const picker = {
    ...IconPicker.data(),
    defaultIcon,
    modelValue: "fa-star",
    updates: [],
    $emit(event, name) { this.updates.push([event, name]); },
    $nextTick(callback) { callback(); },
    $refs: { trigger: { focus() { picker.focused = "trigger"; } } },
  };
  for (const [name, method] of Object.entries(IconPicker.methods)) picker[name] = method.bind(picker);
  for (const [name, get] of Object.entries(IconPicker.computed)) Object.defineProperty(picker, name, { get });
  return picker;
}

test("all icons render in batches of 60 and a changed search resets the active button and scroll", () => {
  const picker = makePicker();
  picker.$refs.grid = { scrollTop: 300, children: [] };
  picker.reset(false);
  assert.equal(picker.visible.length, 60);
  while (picker.visible.length < 786) {
    const size = picker.visible.length;
    picker.focusIcon(size);
    assert.equal(picker.active, size);
    assert.equal(picker.visible.length, Math.min(size + 60, 786));
  }
  picker.query = "github";
  picker.reset(false);
  assert.equal(picker.active, 0);
  assert.equal(picker.$refs.grid.scrollTop, 0);
  assert.equal(picker.limit, 60);
  assert.equal(picker.visible.length, 3);
});

test("manual entry and default selection only emit known names even without metadata", () => {
  for (const fallback of ["fa-link", "fa-search"]) {
    const picker = makePicker(fallback);
    picker.status = "error";
    picker.expanded = true;
    picker.reset(false);
    const enter = { key: "Enter", preventDefault() {}, stopPropagation() {} };
    picker.query = "fa-not-a-real-icon";
    picker.searchKey(enter);
    picker.choose("fa-star fa-spin");
    picker.query = " FA-GITHUB ";
    picker.searchKey({ ...enter, isComposing: true });
    assert.deepEqual(picker.updates, []);
    picker.searchKey(enter);
    assert.equal(picker.focused, "trigger");
    assert.equal(picker.expanded, false);
    picker.choose(picker.defaultIcon);
    assert.deepEqual(picker.updates, [["update:modelValue", "fa-github"], ["update:modelValue", fallback]]);
    assert.equal(picker.modelValue, "fa-star");
  }
});

test("Escape restores focus without a change and only consumes the event when expanded", () => {
  const picker = makePicker();
  let stopped = 0;
  const event = { key: "Escape", preventDefault() {}, stopPropagation() { stopped++; } };
  picker.expanded = true;
  picker.escape({ ...event, key: "Tab" });
  assert.equal(picker.expanded, true);
  picker.escape(event);
  assert.equal(picker.expanded, false);
  assert.equal(picker.focused, "trigger");
  assert.deepEqual(picker.updates, []);
  picker.escape(event);
  assert.equal(stopped, 1);
});
