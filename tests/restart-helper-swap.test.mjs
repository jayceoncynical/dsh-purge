import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-swap-home-"));

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const helper = path.join(root, "lib", "restart-desktop.js");
const desktop = await import("../lib/desktop.js");

function validAsarBytes() {
  const json = Buffer.from('{"files":{"package.json":{"size":2,"offset":"0"}}}');
  const aligned = (json.length + 3) & ~3;
  const padded = Buffer.alloc(aligned);
  json.copy(padded);
  const body = Buffer.from("{}");
  const hdr = Buffer.alloc(16 + aligned + body.length);
  hdr.writeUInt32LE(4, 0);
  hdr.writeUInt32LE(8 + aligned, 4);
  hdr.writeUInt32LE(4 + aligned, 8);
  hdr.writeUInt32LE(json.length, 12);
  padded.copy(hdr, 16);
  body.copy(hdr, 16 + aligned);
  return hdr;
}

function fixture({ validAsar = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-swap-"));
  const res = path.join(dir, "resources");
  fs.mkdirSync(path.join(res, "app"), { recursive: true });
  fs.writeFileSync(path.join(res, "app", "package.json"), JSON.stringify({ name: "shell", type: "module" }));
  fs.writeFileSync(path.join(res, "app.asar"), validAsar ? validAsarBytes() : "sealed-asar-bytes");
  const unpackedFile = path.join(
    res, "app.asar.unpacked", "dsh", "node_modules",
    "node-addon-require-builtin-win32-x64-msvc", "prebuilt", "win32-x64-msvc-napi-v9.node",
  );
  fs.mkdirSync(path.dirname(unpackedFile), { recursive: true });
  fs.writeFileSync(unpackedFile, "native-bytes");
  return { dir, res, unpackedFile };
}

/**
 * 只以 killApp:false 直接跑 helper —— 它内部 Windows 的进程列表是写死的
 * （DeepSeek Harness.exe / DSH Desktop.exe），任何会走 kill 的调用都会把
 * 本机正在跑的客户端杀掉，测试里绝不能碰。
 */
function runHelper(payload, opts = {}) {
  const execPath = opts.execPath || process.execPath;
  const extraArgs = Array.isArray(opts.nodeArgs) ? opts.nodeArgs : [];
  return execFileSync(execPath, [...extraArgs, helper], {
    encoding: "utf8",
    timeout: 60000,
    env: { ...process.env, ...(opts.env || {}), DSH_PURGE_RESTART: JSON.stringify(payload) },
  });
}

test("windows sealed swap uses the node helper", () => {
  assert.equal(desktop.sealedSwapKind("win32"), "helper");
  assert.equal(desktop.sealedSwapKind("linux"), "helper");
});

test("helper moves app.asar aside and overlays the unpacked native file", () => {
  const { res } = fixture();
  const asar = path.join(res, "app.asar");
  const logPath = path.join(process.env.TEMP || os.tmpdir(), "dsh-purge-restart-desktop.log");

  runHelper({ asar, execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 });

  assert.equal(fs.existsSync(asar), false, "app.asar 必须被挪走");
  assert.equal(fs.readFileSync(`${asar}.bak`, "utf8"), "sealed-asar-bytes");
  const appMarker = path.join(
    res, "app", "dsh", "node_modules",
    "node-addon-require-builtin-win32-x64-msvc", "prebuilt", "win32-x64-msvc-napi-v9.node",
  );
  assert.equal(fs.existsSync(appMarker), true, "unpacked 原生文件必须补进 resources/app");
  assert.equal(fs.readFileSync(appMarker, "utf8"), "native-bytes");

  const log = fs.readFileSync(logPath, "utf8");
  assert.match(log, /overlaid app\.asar\.unpacked/);
  assert.match(log, /asar moved to /);
});

test("helper is a no-op when the asar is already gone", () => {
  const { res } = fixture();
  runHelper({ asar: path.join(res, "app.asar"), execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 });
  assert.equal(fs.existsSync(path.join(res, "app.asar")), false);
  runHelper({ asar: path.join(res, "app.asar"), execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 });
});

test("helper bypasses Electron ASAR virtualization on node:fs and moves app.asar", () => {
  const { dir, res } = fixture({ validAsar: true });
  const asar = path.join(res, "app.asar");
  const preload = path.join(dir, "fake-electron-asar.mjs");
  // 模拟 Electron (ELECTRON_RUN_AS_NODE=1) 下的 node:fs 补丁：
  // process.noAsar !== true 时，合法 .asar 文件的 statSync().isFile() 返回 false（伪装成目录）。
  fs.writeFileSync(preload, [
    'import fs from "node:fs";',
    "const realStat = fs.statSync.bind(fs);",
    "fs.statSync = function patchedStatSync(p, opts) {",
    '  const st = realStat(p, opts);',
    '  if (process.noAsar !== true && String(p).toLowerCase().endsWith(".asar")) {',
    "    return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { isFile: () => false, isDirectory: () => true });",
    "  }",
    "  return st;",
    "};",
  ].join("\n"), "utf8");

  runHelper(
    { asar, execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 },
    { nodeArgs: ["--import", pathToFileURL(preload).href] },
  );

  assert.equal(fs.existsSync(asar), false, "Electron 虚拟化拦截下也必须把 app.asar 挪走");
  assert.equal(fs.existsSync(`${asar}.bak`), true, "app.asar.bak 必须生成");
});

test("helper removes stale rename-pending and swapLock files after moving app.asar", () => {
  const { res } = fixture({ validAsar: true });
  const asar = path.join(res, "app.asar");
  const renamePending = `${asar}.rename-pending`;
  const swapLock = `${asar}.helper-swap.lock`;
  fs.writeFileSync(renamePending, `${Date.now()}\n`, "utf8");
  fs.writeFileSync(swapLock, JSON.stringify({ pid: 999999, at: Date.now() }), "utf8");

  runHelper({ asar, swapLock, execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 });

  assert.equal(fs.existsSync(asar), false);
  assert.equal(fs.existsSync(renamePending), false, "换包成功后必须清理残留 app.asar.rename-pending");
  assert.equal(fs.existsSync(swapLock), false, "换包完成后必须清理 swapLock");
});

test("claimHelperSwapLock prevents concurrent helper spawns while live, reclaims stale locks", () => {
  const { res } = fixture({ validAsar: true });
  const asar = path.join(res, "app.asar");
  const now = 1_700_000_000_000;

  const first = desktop.claimHelperSwapLock(asar, { nowMs: now, isPidAlive: () => true });
  assert.equal(first.acquired, true);
  desktop.recordHelperSwapPid(first.lockPath, 12345, { nowMs: now });

  // 活跃 helper 在有效期内：拒绝第二次并发 spawn，防止两个 DeepSeek Harness.exe helper 互杀
  const dup = desktop.claimHelperSwapLock(asar, { nowMs: now + 2_000, isPidAlive: (pid) => pid === 12345 });
  assert.equal(dup.acquired, false);
  assert.equal(dup.already, true);
  assert.equal(dup.pid, 12345);

  // helper 进程已退出：立刻回收旧锁，允许重新排期
  const dead = desktop.claimHelperSwapLock(asar, { nowMs: now + 3_000, isPidAlive: () => false });
  assert.equal(dead.acquired, true);
  desktop.recordHelperSwapPid(dead.lockPath, 23456, { nowMs: now + 3_000 });

  // 超过窗口期：即便 pid 被系统复用也按过期锁回收
  const expired = desktop.claimHelperSwapLock(asar, { nowMs: now + 120_000, isPidAlive: () => true });
  assert.equal(expired.acquired, true);
});

test("duplicate helper yields immediately when another live helper holds swapLock", () => {
  const { res } = fixture({ validAsar: true });
  const asar = path.join(res, "app.asar");
  const swapLock = `${asar}.helper-swap.lock`;
  // 模拟另一个存活的 helper（用当前测试进程 PID 代表存活进程）正持有锁
  fs.writeFileSync(swapLock, JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");

  runHelper({ asar, swapLock, execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 });

  assert.equal(fs.existsSync(asar), true, "已有活跃 helper 时，重复启动的 helper 必须主动让出且不动文件");
  assert.equal(fs.existsSync(swapLock), true, "不得误删活跃 helper 的锁文件");
});

test("real Electron binary (ELECTRON_RUN_AS_NODE=1) moves a valid app.asar archive aside", {
  skip: process.platform !== "win32" || !desktop.findDesktopAppExecutable({ discover: true }),
}, () => {
  const exe = desktop.findDesktopAppExecutable({ discover: true });
  const { res } = fixture({ validAsar: true });
  const asar = path.join(res, "app.asar");

  runHelper(
    { asar, execPath: path.join(res, "no-such-exe.exe"), killApp: false, respawn: false, pid: 999999 },
    { execPath: exe, env: { ELECTRON_RUN_AS_NODE: "1" } },
  );

  assert.equal(fs.existsSync(asar), false, "真实 Electron ELECTRON_RUN_AS_NODE=1 下 app.asar 必须被挪走");
  assert.equal(fs.existsSync(`${asar}.bak`), true, "app.asar.bak 必须生成");
  const appMarker = path.join(
    res, "app", "dsh", "node_modules",
    "node-addon-require-builtin-win32-x64-msvc", "prebuilt", "win32-x64-msvc-napi-v9.node",
  );
  assert.equal(fs.existsSync(appMarker), true, "unpacked 原生文件必须补进 resources/app");
});
