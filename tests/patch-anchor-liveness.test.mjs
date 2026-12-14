import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-liveness-home-"));
process.env.DSH_HOME = home;
process.env.DSH_SURFACE = "web";

const core = await import("../lib/core.js");

/**
 * 造一棵最小宿主：版本号 0.3.0-rc.1，只放一条必需补丁（#18）的目标文件，
 * 文件内容里没有任何锚点 —— 模拟「上游把那一行重写了」。
 */
function fixtureBase() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-liveness-base-"));
  const base = path.join(root, "@deepseek-ai");
  fs.mkdirSync(path.join(base, "dsh"), { recursive: true });
  fs.writeFileSync(
    path.join(base, "dsh", "package.json"),
    JSON.stringify({ name: "@deepseek-ai/dsh", version: "0.3.0-rc.1", type: "module" }),
  );
  fs.mkdirSync(path.join(base, "dsh-repeat-tool-reminder", "lib"), { recursive: true });
  fs.writeFileSync(
    path.join(base, "dsh-repeat-tool-reminder", "lib", "index.js"),
    "export const apply = () => {};\n",
  );
  return base;
}

test("dead anchor on a required patch surfaces as unmatched, not skipped", async () => {
  const base = fixtureBase();
  const status = await core.patchStatus(base);
  assert.equal(status[18], "unmatched", "必需补丁一个锚点都没落地时必须显形");
});

test("apply reports pattern_not_found for a required patch whose anchors are gone", async () => {
  const base = fixtureBase();
  const patch = core.ALL_PATCHES.find((item) => item.id === 18);
  const report = await core.applyPatches(base, [patch]);
  assert.equal(report[0].status, "pattern_not_found");
});

test("optional patches keep the soft skipped status", async () => {
  const base = fixtureBase();
  const patch = { ...core.ALL_PATCHES.find((item) => item.id === 18), id: 9001, optional: true };
  const status = await core.patchStatus(base, [patch]);
  assert.equal(status[9001], "skipped");
  const report = await core.applyPatches(base, [patch]);
  assert.equal(report[0].status, "skipped");
});

test("a patch that already carries its marker stays applied", async () => {
  const base = fixtureBase();
  const patch = core.ALL_PATCHES.find((item) => item.id === 18);
  const fp = path.join(base, "dsh-repeat-tool-reminder", "lib", "index.js");
  fs.writeFileSync(fp, "// [dsh-purge] repeat-tool-reminder disabled\nexport const apply = () => {};\n");
  const status = await core.patchStatus(base, [patch]);
  assert.equal(status[18], "applied");
});
