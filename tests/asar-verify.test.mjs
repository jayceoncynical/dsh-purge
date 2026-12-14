import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  armPostRestartVerify,
  clearPendingArm,
  clearVerifyReport,
  dismissVerifyReport,
  formatVerifyText,
  hasPendingRestartFromPriorBoot,
  newBootId,
  readVerifyRecord,
  resolvePostRestartVerify,
  verifyAsarPatched,
} from "../lib/asar-verify.js";

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-asar-verify-"));
  const dshHome = path.join(root, "dsh-home");
  const resources = path.join(root, "Harness", "resources");
  const appDir = path.join(resources, "app");
  const aiBase = path.join(appDir, "dsh", "node_modules", "@deepseek-ai");
  const asarPath = path.join(resources, "app.asar");
  const bakPath = `${asarPath}.bak`;
  fs.mkdirSync(dshHome, { recursive: true });
  fs.mkdirSync(path.join(aiBase, "dsh-agent-instructions", "lib"), { recursive: true });
  return { root, dshHome, resources, appDir, aiBase, asarPath, bakPath };
}

test("armPostRestartVerify 落盘待检意图，同进程重启前保持 pending_restart 不误报", async () => {
  const env = makeTempEnv();
  try {
    fs.writeFileSync(env.asarPath, "sealed-asar-placeholder", "utf8");
    const boot1 = newBootId(1001);
    const t0 = 1_700_000_000_000;
    const armed = armPostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      bootId: boot1,
      pid: 1001,
      now: t0,
    });
    assert.equal(armed.state, "pending_restart");
    assert.equal(armed.wasSealed, true);
    assert.equal(hasPendingRestartFromPriorBoot({ dshHome: env.dshHome, bootId: boot1, pid: 1001 }), false);
    assert.equal(hasPendingRestartFromPriorBoot({ dshHome: env.dshHome, bootId: newBootId(2002), pid: 2002 }), true);

    const sameProcess = await resolvePostRestartVerify({
      dshHome: env.dshHome,
      bootId: boot1,
      pid: 1001,
      now: t0 + 5_000,
      skipCacheReset: true,
    });
    assert.equal(sameProcess.state, "pending_restart");
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test("重启后新进程自动验证：app.asar 已换走备份、解包目录运行且补丁完整 → passed", async () => {
  const env = makeTempEnv();
  try {
    fs.writeFileSync(env.asarPath, "sealed-asar-placeholder", "utf8");
    const boot1 = newBootId(1001);
    const boot2 = newBootId(2002);
    armPostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      bootId: boot1,
      pid: 1001,
    });

    // 模拟重启换包成功：app.asar → app.asar.bak
    fs.renameSync(env.asarPath, env.bakPath);

    const report = await resolvePostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      bootId: boot2,
      pid: 2002,
      skipCacheReset: true,
      aiBase: env.aiBase,
      runtimePaths: [path.join(env.appDir, "dsh", "node_modules", "@deepseek-ai", "dsh-desktop-host", "lib", "cli.js")],
      hostCleanMarkersPresent: () => true,
      patchStatus: async () => ({ 1: "applied", 6: "applied", 89: "applied", 88: "skipped" }),
    });

    assert.equal(report.state, "passed");
    assert.equal(report.ok, true);
    assert.equal(report.trigger, "apply_restart");
    assert.equal(report.checks.asarUnsealed, true);
    assert.equal(report.checks.backupPresent, true);
    assert.equal(report.checks.appDirReady, true);
    assert.equal(report.checks.runningUnpacked, true);
    assert.equal(report.checks.patchesIntact, true);
    assert.equal(report.summary.applied, 3);
    assert.equal(report.summary.skipped, 1);
    assert.equal(report.summary.total, 4);
    assert.equal(report.summary.pending, 0);
    assert.deepEqual(report.reasons, []);
    assert.match(formatVerifyText(report), /验证通过/);

    // 持久化结果可直接复读，不再回到 pending_restart
    const saved = readVerifyRecord(env.dshHome);
    assert.equal(saved.state, "passed");
    assert.equal(saved.verifiedBootId, boot2);
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test("重启后 app.asar 仍密封时判 failed，并摘取换包助手失败日志", async () => {
  const env = makeTempEnv();
  try {
    fs.writeFileSync(env.asarPath, "still-sealed", "utf8");
    const helperLog = path.join(env.root, "helper.log");
    fs.writeFileSync(
      helperLog,
      "2026-12-14T10:00:00Z started\n2026-12-14T10:00:10Z asar move failed after retries (EBUSY: resource busy)\n",
      "utf8",
    );
    const boot1 = newBootId(1001);
    const boot2 = newBootId(2002);
    armPostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      bootId: boot1,
      pid: 1001,
    });

    const report = await resolvePostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      bootId: boot2,
      pid: 2002,
      skipCacheReset: true,
      aiBase: env.aiBase,
      runtimePaths: [path.join(env.appDir, "main.js")],
      helperLogPath: helperLog,
      hostCleanMarkersPresent: () => true,
      patchStatus: async () => ({ 1: "applied", 6: "applied" }),
    });

    assert.equal(report.state, "failed");
    assert.equal(report.ok, false);
    assert.equal(report.checks.asarUnsealed, false);
    assert.ok(report.reasons.includes("asar_still_sealed"));
    assert.match(report.helperHint, /EBUSY: resource busy/);
    assert.match(formatVerifyText(report), /仍处于密封状态/);
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test("重启后仍从 .asar 归档运行或存在未应用补丁时准确报 failed", async () => {
  const env = makeTempEnv();
  try {
    fs.writeFileSync(env.bakPath, "bak-ok", "utf8");

    const fromAsar = await verifyAsarPatched({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      skipCacheReset: true,
      aiBase: env.aiBase,
      runtimePaths: [path.join(env.resources, "app.asar", "dsh", "cli.js")],
      hostCleanMarkersPresent: () => true,
      patchStatus: async () => ({ 1: "applied", 6: "applied" }),
    });
    assert.equal(fromAsar.state, "failed");
    assert.equal(fromAsar.checks.runningUnpacked, false);
    assert.ok(fromAsar.reasons.includes("running_from_asar"));

    const pendingReport = await verifyAsarPatched({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      skipCacheReset: true,
      aiBase: env.aiBase,
      runtimePaths: [path.join(env.appDir, "dsh", "cli.js")],
      hostCleanMarkersPresent: () => false,
      patchStatus: async () => ({ 1: "applied", 6: "pending", 89: "pending" }),
    });
    assert.equal(pendingReport.state, "failed");
    assert.equal(pendingReport.checks.patchesIntact, false);
    assert.ok(pendingReport.reasons.includes("markers_missing"));
    assert.ok(pendingReport.reasons.includes("patches_pending"));
    assert.deepEqual(pendingReport.summary.pendingIds, [6, 89]);
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});

test("同进程超时未重启触发 restart_not_completed；clearPendingArm 与 dismiss 正确落盘", async () => {
  const env = makeTempEnv();
  try {
    fs.writeFileSync(env.asarPath, "sealed", "utf8");
    const boot1 = newBootId(1001);
    const t0 = 1_700_000_000_000;
    armPostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      bootId: boot1,
      pid: 1001,
      now: t0,
    });

    // 不同 bootId 不能误清别人的待检埋点
    assert.equal(clearPendingArm({ dshHome: env.dshHome, bootId: "other-boot" }), false);
    assert.equal(clearPendingArm({ dshHome: env.dshHome, bootId: boot1 }), true);
    assert.equal(readVerifyRecord(env.dshHome), null);

    // 重新埋点并模拟超过 staleMs 仍在同一进程
    armPostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      bootId: boot1,
      pid: 1001,
      now: t0,
    });
    const stale = await resolvePostRestartVerify({
      dshHome: env.dshHome,
      surface: "desktop",
      bootId: boot1,
      pid: 1001,
      now: t0 + 60_000,
      staleMs: 45_000,
      skipCacheReset: true,
      aiBase: env.aiBase,
      runtimePaths: [path.join(env.appDir, "main.js")],
      hostCleanMarkersPresent: () => true,
      patchStatus: async () => ({ 1: "applied" }),
    });
    assert.equal(stale.state, "failed");
    assert.ok(stale.reasons.includes("restart_not_completed"));
    assert.ok(stale.reasons.includes("asar_still_sealed"));

    // 关闭提示持久化，随后手动复检重新打开展示
    const dismissed = dismissVerifyReport(env.dshHome);
    assert.equal(dismissed.dismissed, true);
    assert.equal(readVerifyRecord(env.dshHome).dismissed, true);

    fs.renameSync(env.asarPath, env.bakPath);
    const manual = await verifyAsarPatched({
      dshHome: env.dshHome,
      surface: "desktop",
      asarPath: env.asarPath,
      appDir: env.appDir,
      trigger: "manual",
      skipCacheReset: true,
      aiBase: env.aiBase,
      runtimePaths: [path.join(env.appDir, "main.js")],
      hostCleanMarkersPresent: () => true,
      patchStatus: async () => ({ 1: "applied", 6: "applied" }),
    });
    assert.equal(manual.state, "passed");
    assert.equal(manual.dismissed, false);

    // 还原/卸载时清掉旧验证记录，避免残留过期绿灯
    assert.equal(clearVerifyReport(env.dshHome), true);
    assert.equal(readVerifyRecord(env.dshHome), null);
    assert.equal(clearVerifyReport(env.dshHome), false);
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true });
  }
});
