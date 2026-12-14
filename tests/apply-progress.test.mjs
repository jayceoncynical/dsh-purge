import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as progress from "../lib/apply-progress.js";
import * as extractAsarMod from "../lib/extract-asar.js";
import * as core from "../lib/core.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function makeAsarWithFiles(count) {
  const files = {};
  const chunks = [];
  let offset = 0;
  for (let i = 0; i < count; i += 1) {
    const content = Buffer.from(`file-${i}`);
    files[`f${i}.txt`] = { size: content.length, offset: String(offset) };
    chunks.push(content);
    offset += content.length;
  }
  const json = Buffer.from(JSON.stringify({ files }));
  const aligned = (json.length + 3) & ~3;
  const padded = Buffer.alloc(aligned);
  json.copy(padded);
  const hdr = Buffer.alloc(16 + aligned);
  hdr.writeUInt32LE(4, 0);
  hdr.writeUInt32LE(8 + aligned, 4);
  hdr.writeUInt32LE(4 + aligned, 8);
  hdr.writeUInt32LE(json.length, 12);
  padded.copy(hdr, 16);
  return Buffer.concat([hdr, ...chunks]);
}

test("apply-progress computes deterministic percent across stages and sub-counts", () => {
  assert.equal(typeof progress.computeProgressPercent, "function");

  progress.resetApplyProgress();
  const idle = progress.getApplyProgress();
  assert.equal(idle.stage, "idle");
  assert.equal(idle.percent, 0);

  const started = progress.beginApply("home");
  assert.equal(started.active, true);
  assert.equal(started.stage, "home");
  assert.ok(started.percent >= 0 && started.percent < 10);

  // locate 阶段按解包文件计数单调推进
  const locMid = progress.setApplyProgress({ stage: "locate", done: 50, total: 100 });
  const locEnd = progress.setApplyProgress({ stage: "locate", done: 100, total: 100 });
  assert.ok(locEnd.percent > locMid.percent, "同阶段子进度增加时 percent 必须单调递增");

  // 切到 patch 阶段时，未显式传 done/total 时必须清零上一阶段计数，不能串台
  const patchStart = progress.setApplyProgress({ stage: "patch" });
  assert.equal(patchStart.done, 0);
  assert.equal(patchStart.total, 0);
  assert.ok(patchStart.percent >= locEnd.percent);

  const patchHalf = progress.setApplyProgress({ stage: "patch", done: 30, total: 60 });
  const patchDone = progress.setApplyProgress({ stage: "patch", done: 60, total: 60 });
  assert.ok(patchHalf.percent > patchStart.percent);
  assert.ok(patchDone.percent > patchHalf.percent);
  assert.ok(patchDone.percent < 100);

  // 完成时达到 100%
  const finished = progress.endApply({ stage: "done", error: "" });
  assert.equal(finished.active, false);
  assert.equal(finished.percent, 100);

  // 失败时不得虚报 100%
  progress.beginApply("locate");
  const failed = progress.endApply({ stage: "locate", error: "boom" });
  assert.equal(failed.active, false);
  assert.ok(failed.percent < 100, "失败时 percent 不应虚报 100");
  progress.resetApplyProgress();
});

test("extractAsarToSideAsync yields and reports monotonic file progress", async () => {
  assert.equal(typeof extractAsarMod.extractAsarToSideAsync, "function");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-asar-prog-"));
  const asar = path.join(dir, "app.asar");
  const dest = path.join(dir, "app");
  fs.writeFileSync(asar, makeAsarWithFiles(450));

  const ticks = [];
  const res = await extractAsarMod.extractAsarToSideAsync(asar, dest, {
    yieldEvery: 100,
    onProgress: (info) => ticks.push({ ...info }),
  });

  assert.equal(res.count, 450);
  assert.ok(ticks.length >= 4, `至少应上报多次真实解包进度，实际 ${ticks.length}`);
  assert.equal(ticks[ticks.length - 1].done, 450);
  assert.equal(ticks[ticks.length - 1].total, 450);
  for (let i = 1; i < ticks.length; i += 1) {
    assert.ok(ticks[i].done >= ticks[i - 1].done, "解包进度必须单调不减");
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("applyPatches reports per-patch progress via onPatch callback", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-patch-prog-"));
  const sub = core.ALL_PATCHES.slice(0, 6);
  const events = [];
  await core.applyPatches(dir, sub, {
    onPatch: (info) => events.push({ ...info }),
  });
  assert.ok(events.length > 0, "applyPatches 必须回调 onPatch 上报单条进度");
  const last = events[events.length - 1];
  assert.equal(last.done, last.total);
  for (let i = 1; i < events.length; i += 1) {
    assert.ok(events[i].done >= events[i - 1].done);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("client progress bar uses native <progress>, lightweight /dsh-purge/progress polling, and non-pulsing done wires", () => {
  const client = fs.readFileSync(path.join(root, "client.js"), "utf8");
  assert.match(client, /\/dsh-purge\/progress/, "前端轮询应走轻量 /dsh-purge/progress 接口而非重型 /status");
  assert.match(client, /h\("progress",\s*\{[\s\S]{0,200}className:\s*"dshp-bar/, "进度条应使用原生语义化 <progress> 元素");
  assert.match(client, /\.dshp-flow-wire\.is-done/, "已完成连线应有独立静态样式，不能复用脉冲动画类");
  assert.doesNotMatch(client, /className:\s*"dshp-flow-wire"\s*\+\s*\(\(done \|\| cur\)\s*\?\s*" is-on"\s*:\s*""\)/, "done 状态连线不得继续挂脉冲动画类");
});
