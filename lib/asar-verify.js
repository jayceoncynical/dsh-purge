import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { asarArchiveIsFile, diskFs, invalidateAsarProbes } from "./extract-asar.js";
import * as core from "./core.js";
import * as desktop from "./desktop.js";
import { adapterFor, detectSurface } from "./surface.js";

const VERIFY_FILE = "asar-verify.json";
const RESTART_STALE_MS = 45_000;

export function newBootId(pid = process.pid) {
  return `${pid}-${randomBytes(4).toString("hex")}`;
}

export function verifyFilePath(dshHome) {
  const home = dshHome || core.findDshHome();
  return path.join(home, "dsh-purge", VERIFY_FILE);
}

export function readVerifyRecord(dshHome, fsImpl = diskFs()) {
  try {
    const fp = verifyFilePath(dshHome);
    if (!fsImpl.existsSync(fp)) return null;
    const raw = JSON.parse(fsImpl.readFileSync(fp, "utf8"));
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    return null;
  }
}

function writeVerifyRecord(record, dshHome) {
  const fp = verifyFilePath(dshHome);
  core.atomicWriteSync(fp, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  return record;
}

function isRealDir(dir, fsImpl = diskFs()) {
  try {
    return Boolean(dir) && fsImpl.existsSync(dir) && fsImpl.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function aiBaseUnderAppDir(appDir, fsImpl = diskFs()) {
  if (!appDir) return "";
  const cands = [
    path.join(appDir, "dsh", "node_modules", "@deepseek-ai"),
    path.join(appDir, "node_modules", "@deepseek-ai"),
  ];
  for (const cand of cands) {
    if (isRealDir(path.join(cand, "dsh-agent-instructions", "lib"), fsImpl)) return cand;
  }
  return "";
}

function detectRuntimeSealedPath(runtimePaths) {
  const list = Array.isArray(runtimePaths)
    ? runtimePaths
    : [process.argv?.[1], process.mainModule?.filename];
  for (const item of list) {
    if (item && desktop.isAsarSealedPath(item)) return String(item);
  }
  return "";
}

function readHelperFailureHint(helperLogPath, fsImpl = diskFs()) {
  const fp = helperLogPath || path.join(os.tmpdir(), "dsh-purge-restart-desktop.log");
  try {
    if (!fsImpl.existsSync(fp)) return "";
    const text = fsImpl.readFileSync(fp, "utf8");
    const lines = String(text || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 30); i -= 1) {
      const line = lines[i];
      if (/asar move failed|asar still sealed|fatal|failed|error/i.test(line)) {
        return line.length > 240 ? `${line.slice(0, 237)}...` : line;
      }
    }
  } catch {
    // 非致命
  }
  return "";
}

function resolveTargetPaths(options = {}) {
  const surface = options.surface || detectSurface();
  const isDesktop = adapterFor(surface) === "desktop";
  const armed = options.armed || null;
  let exe = options.exe || "";
  if (!exe && isDesktop && typeof desktop.findDesktopAppExecutable === "function") {
    try {
      exe = desktop.findDesktopAppExecutable() || "";
    } catch {
      exe = "";
    }
  }
  let asarPath = options.asarPath || (exe ? desktop.appAsarPath(exe) : "") || (armed && armed.asarPath) || "";
  let appDir = options.appDir || (exe ? desktop.appDirForExecutable(exe) : "") || (armed && armed.appDir) || "";
  if (!asarPath && isDesktop && process.resourcesPath) {
    const res = path.normalize(process.resourcesPath);
    const candAsar = path.join(res, "app.asar");
    const candBak = `${candAsar}.bak`;
    const candApp = path.join(res, "app");
    const fsImpl = options.fsImpl || diskFs();
    const isAsarFile = options.isAsarFile || asarArchiveIsFile;
    if (isAsarFile(candAsar) || isAsarFile(candBak) || isRealDir(candApp, fsImpl)) {
      asarPath = candAsar;
      if (!appDir) appDir = candApp;
    }
  }
  if (!appDir && asarPath) appDir = path.join(path.dirname(asarPath), "app");
  const bakPath = options.bakPath || (asarPath ? `${asarPath}.bak` : "") || (armed && armed.bakPath) || "";
  return { surface, isDesktop, exe, asarPath, bakPath, appDir };
}

export function hasPendingRestartFromPriorBoot(options = {}) {
  const record = readVerifyRecord(options.dshHome, options.fsImpl);
  if (!record || record.state !== "pending_restart") return false;
  const bootId = options.bootId || "";
  const pid = options.pid ?? process.pid;
  if (bootId && record.armedBootId) return record.armedBootId !== bootId;
  return Number(record.armedPid) !== Number(pid);
}

export function armPostRestartVerify(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const isAsarFile = options.isAsarFile || asarArchiveIsFile;
  const now = options.now ?? Date.now();
  const pid = options.pid ?? process.pid;
  const bootId = options.bootId || newBootId(pid);
  const target = resolveTargetPaths(options);
  const wasSealed = typeof options.wasSealed === "boolean"
    ? options.wasSealed
    : Boolean(target.asarPath && isAsarFile(target.asarPath));
  const record = {
    state: "pending_restart",
    trigger: options.trigger || "apply_restart",
    armedAt: new Date(now).toISOString(),
    armedPid: pid,
    armedBootId: bootId,
    wasSealed,
    surface: target.surface,
    asarPath: target.asarPath,
    bakPath: target.bakPath,
    appDir: target.appDir,
    dismissed: false,
  };
  return writeVerifyRecord(record, dshHome);
}

export function clearPendingArm(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const fsImpl = options.fsImpl || diskFs();
  const record = readVerifyRecord(dshHome, fsImpl);
  if (!record || record.state !== "pending_restart") return false;
  if (options.bootId && record.armedBootId && record.armedBootId !== options.bootId) return false;
  try {
    fsImpl.rmSync(verifyFilePath(dshHome), { force: true });
    return true;
  } catch {
    return false;
  }
}

export function clearVerifyReport(dshHome, fsImpl = diskFs()) {
  try {
    const fp = verifyFilePath(dshHome);
    if (!fsImpl.existsSync(fp)) return false;
    fsImpl.rmSync(fp, { force: true });
    return true;
  } catch {
    return false;
  }
}

export async function verifyAsarPatched(options = {}) {
  if (options.skipCacheReset !== true) {
    try { invalidateAsarProbes(); } catch { /* ignore */ }
    try { core.clearDesktopLocateCache(); } catch { /* ignore */ }
    try { core.applyRuntimeEnv(); } catch { /* ignore */ }
  }
  const dshHome = options.dshHome || core.findDshHome();
  const fsImpl = options.fsImpl || diskFs();
  const isAsarFile = options.isAsarFile || asarArchiveIsFile;
  const now = options.now ?? Date.now();
  const pid = options.pid ?? process.pid;
  const bootId = options.bootId || "";
  const armed = options.armed || null;
  const target = resolveTargetPaths({ ...options, armed, fsImpl, isAsarFile });

  const asarStillSealed = Boolean(target.asarPath && isAsarFile(target.asarPath));
  const asarUnsealed = !asarStillSealed;
  const backupPresent = Boolean(target.bakPath && isAsarFile(target.bakPath));

  const findAiBaseFn = options.findAiBase || core.findAiBase;
  const patchStatusFn = options.patchStatus || core.patchStatus;
  const markersFn = options.hostCleanMarkersPresent || core.hostCleanMarkersPresent;

  const aiBase = options.aiBase !== undefined
    ? options.aiBase
    : (target.appDir ? aiBaseUnderAppDir(target.appDir, fsImpl) : (findAiBaseFn() || ""));
  const appDirExists = !target.appDir || isRealDir(target.appDir, fsImpl);
  const appDirReady = Boolean(aiBase && appDirExists);

  const sealedRuntimePath = detectRuntimeSealedPath(options.runtimePaths);
  const runningUnpacked = !sealedRuntimePath;

  const statusMap = aiBase ? (await patchStatusFn(aiBase)) || {} : {};
  const markersPresent = aiBase ? Boolean(markersFn(aiBase)) : false;
  const displayPatches = aiBase
    ? core.groupPatchesForDisplay(core.ALL_PATCHES, statusMap, options.surface)
    : [];
  const tally = core.tallyDisplayPatches(displayPatches);

  const pendingIds = displayPatches
    .filter((row) => row.status === "pending")
    .map((row) => row.id);
  const unmatchedIds = displayPatches
    .filter((row) => row.status === "unmatched")
    .map((row) => row.id);
  const rawPendingIds = Object.entries(statusMap)
    .filter(([, st]) => st === "pending")
    .map(([id]) => Number(id))
    .filter((id) => Number.isFinite(id))
    .sort((a, b) => a - b);
  const effectivePendingIds = pendingIds.length > 0 ? pendingIds : rawPendingIds;

  const patchesIntact = Boolean(
    aiBase
    && markersPresent
    && tally.applied > 0
    && tally.pending === 0
    && tally.unmatched === 0
    && rawPendingIds.length === 0,
  );

  const reasons = [];
  if (options.restartNotCompleted) reasons.push("restart_not_completed");
  if (!asarUnsealed) reasons.push("asar_still_sealed");
  if (!runningUnpacked) reasons.push("running_from_asar");
  if (!appDirReady) reasons.push("no_ai_base");
  if (aiBase && !markersPresent) reasons.push("markers_missing");
  if (tally.pending > 0 || rawPendingIds.length > 0) reasons.push("patches_pending");
  if (tally.unmatched > 0) reasons.push("patches_unmatched");
  if (aiBase && markersPresent && tally.applied === 0) reasons.push("no_patches_applied");

  const ok = reasons.length === 0;
  const helperHint = !asarUnsealed
    ? readHelperFailureHint(options.helperLogPath, fsImpl)
    : "";

  const report = {
    state: ok ? "passed" : "failed",
    ok,
    trigger: options.trigger || (armed && armed.trigger) || "manual",
    armedAt: (armed && armed.armedAt) || "",
    armedPid: (armed && armed.armedPid) || 0,
    armedBootId: (armed && armed.armedBootId) || "",
    wasSealed: Boolean(armed ? armed.wasSealed : asarStillSealed),
    verifiedAt: new Date(now).toISOString(),
    verifiedPid: pid,
    verifiedBootId: bootId,
    dismissed: false,
    surface: target.surface,
    asarPath: target.asarPath,
    bakPath: target.bakPath,
    appDir: target.appDir,
    aiBase: aiBase || "",
    sealedRuntimePath,
    checks: {
      asarUnsealed,
      backupPresent,
      appDirReady,
      runningUnpacked,
      markersPresent,
      patchesIntact,
    },
    summary: {
      applied: tally.applied,
      total: tally.total,
      pending: tally.pending,
      unmatched: tally.unmatched,
      skipped: tally.skipped,
      pendingIds: effectivePendingIds,
      unmatchedIds,
    },
    reasons,
    helperHint,
  };

  if (options.persist !== false) {
    writeVerifyRecord(report, dshHome);
  }
  return report;
}

const inflightByHome = new Map();

export async function resolvePostRestartVerify(options = {}) {
  const dshHome = options.dshHome || core.findDshHome();
  const fsImpl = options.fsImpl || diskFs();
  const record = readVerifyRecord(dshHome, fsImpl);
  if (!record) return null;
  if (record.state !== "pending_restart") return record;

  const bootId = options.bootId || "";
  const pid = options.pid ?? process.pid;
  const now = options.now ?? Date.now();
  const sameBoot = bootId && record.armedBootId
    ? record.armedBootId === bootId
    : Number(record.armedPid) === Number(pid);

  if (sameBoot) {
    const armedMs = Date.parse(String(record.armedAt || "")) || 0;
    const staleMs = options.staleMs ?? RESTART_STALE_MS;
    if (!armedMs || now - armedMs < staleMs) return record;
    return verifyAsarPatched({
      ...options,
      dshHome,
      trigger: record.trigger || "apply_restart",
      armed: record,
      restartNotCompleted: true,
      persist: true,
    });
  }

  const key = path.normalize(dshHome).toLowerCase();
  if (inflightByHome.has(key)) return inflightByHome.get(key);
  const promise = verifyAsarPatched({
    ...options,
    dshHome,
    trigger: record.trigger || "apply_restart",
    armed: record,
    persist: true,
  }).finally(() => {
    inflightByHome.delete(key);
  });
  inflightByHome.set(key, promise);
  return promise;
}

export function dismissVerifyReport(dshHome, fsImpl = diskFs()) {
  const home = dshHome || core.findDshHome();
  const record = readVerifyRecord(home, fsImpl);
  if (!record) return null;
  const next = { ...record, dismissed: true };
  return writeVerifyRecord(next, home);
}

export function formatVerifyText(report) {
  if (!report) return "尚未执行 app.asar 补丁验证";
  if (report.state === "pending_restart") {
    return "已发起应用并重启，等待新进程启动后自动验证 app.asar 补丁状态";
  }
  const sum = report.summary || {};
  const count = `${sum.applied ?? 0}/${sum.total ?? 0}`;
  const checks = report.checks || {};
  const parts = [];
  if (report.asarPath) {
    parts.push(checks.asarUnsealed
      ? `app.asar 已解封${checks.backupPresent ? "（已备份 .bak）" : ""}`
      : "app.asar 仍处于密封状态");
  }
  parts.push(checks.runningUnpacked ? "已从解包目录运行" : "当前仍从 .asar 归档运行");
  parts.push(checks.patchesIntact ? `补丁完整 (${count})` : `补丁未齐 (${count}，待应用 ${sum.pending ?? 0})`);
  const head = report.state === "passed" ? "app.asar 补丁验证通过" : "app.asar 补丁验证未通过";
  const tail = report.helperHint ? `；换包日志：${report.helperHint}` : "";
  return `${head}：${parts.join(" · ")}${tail}`;
}
