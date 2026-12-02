import test from "node:test";
import assert from "node:assert/strict";

test("data().presets 按固定顺序列出五个预设入口", async () => {
  let captured = null;
  global.Vue = {
    createApp(options) {
      captured = options;
      return { mount() {} };
    },
  };

  await import("../js/app.js");

  assert.ok(captured, "app.js 应调用 Vue.createApp");
  const presets = captured.data().presets;
  assert.deepEqual(
    presets.map((preset) => preset.key),
    ["default", "life", "default_old", "minimal_old", "full_old"],
  );
  assert.deepEqual(
    presets.map((preset) => preset.name),
    ["开发", "二次元与游戏", "默认配置_old", "极简配置_old", "完整配置_old"],
  );
});
