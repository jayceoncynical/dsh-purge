import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hostFs } from "../lib/extract-asar.js";
import { backupAll, shimFileStatus, shimIsPatched } from "../lib/core.js";
import {
  patchOfficialCliCmdText,
  patchOfficialCliRuntimeText,
  patchOfficialCliShimText,
  repairOfficialCliAfterUnpack,
} from "../lib/desktop.js";

const SAMPLE_OFFICIAL_CMD = [
  "@echo off",
  "setlocal DisableDelayedExpansion",
  'set "ELECTRON_RUN_AS_NODE=1"',
  '"%~dp0..\\..\\..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\..\\..\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js" %*',
  "exit /b %errorlevel%",
  "",
].join("\r\n");

const SAMPLE_OFFICIAL_UNIX = [
  "#!/bin/sh",
  'resources="$(dirname "$0")/../../.."',
  'exec "$resources/../DeepSeek Harness" "$resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js" "$@"',
  "",
].join("\n");

test("hostFs 暴露 fd 级同步方法，文本 shim 不再被误判成 binary 且正确识别真二进制", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-shim-status-"));
  try {
    assert.equal(typeof hostFs.readSync, "function");
    assert.equal(typeof hostFs.writeSync, "function");
    assert.equal(typeof hostFs.closeSync, "function");
    assert.equal(typeof hostFs.fstatSync, "function");
    assert.equal(typeof hostFs.fsyncSync, "function");

    const cmdPath = path.join(dir, "dsh.cmd");
    fs.writeFileSync(cmdPath, SAMPLE_OFFICIAL_CMD, "utf8");
    // 直接通过 hostFs 打开、读取、关闭确认不抛异常不泄漏
    const fd = hostFs.openSync(cmdPath, "r");
    try {
      const buf = Buffer.alloc(64);
      const n = hostFs.readSync(fd, buf, 0, 64, 0);
      assert.ok(n > 0);
      assert.match(buf.subarray(0, n).toString("utf8"), /^@echo off/i);
    } finally {
      hostFs.closeSync(fd);
    }

    assert.equal(shimFileStatus(cmdPath), "original");

    const binPath = path.join(dir, "dsh.bin");
    fs.writeFileSync(binPath, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]));
    assert.equal(shimFileStatus(binPath), "binary");
    assert.equal(shimFileStatus(path.join(dir, "nonexistent.cmd")), "missing");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shimFileStatus(fp, { desktop: true }) 准确区分桌面官方 CLI 补丁状态，且不污染 shimIsPatched", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-desktop-shim-"));
  try {
    const cmdPath = path.join(dir, "dsh.cmd");
    fs.writeFileSync(cmdPath, SAMPLE_OFFICIAL_CMD, "utf8");
    assert.equal(shimFileStatus(cmdPath, { desktop: true }), "original");

    const patchedCmd = patchOfficialCliCmdText(SAMPLE_OFFICIAL_CMD);
    assert.equal(patchedCmd.changed, true);
    fs.writeFileSync(cmdPath, patchedCmd.text, "utf8");
    assert.equal(shimFileStatus(cmdPath, { desktop: true }), "patched");
    // shimIsPatched 仅判断 Web 的 dsh-purge shim 注入，避免误触发 stripShimInject
    assert.equal(shimIsPatched(cmdPath), false);

    const unixPath = path.join(dir, "dsh");
    fs.writeFileSync(unixPath, SAMPLE_OFFICIAL_UNIX, "utf8");
    assert.equal(shimFileStatus(unixPath, { desktop: true }), "original");
    const patchedUnix = patchOfficialCliShimText(SAMPLE_OFFICIAL_UNIX);
    assert.equal(patchedUnix.changed, true);
    fs.writeFileSync(unixPath, patchedUnix.text, "utf8");
    assert.equal(shimFileStatus(unixPath, { desktop: true }), "patched");

    const plainCmd = path.join(dir, "other.cmd");
    fs.writeFileSync(plainCmd, "@echo off\r\necho hello\r\n", "utf8");
    assert.equal(shimFileStatus(plainCmd, { desktop: true }), "n/a");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("repairOfficialCliAfterUnpack 同步写 bak 并原子更新 dsh.cmd，无异步文件锁竞态且幂等", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-cli-repair-"));
  try {
    const exe = path.join(root, "DeepSeek Harness.exe");
    const binDir = path.join(root, "resources", "runtime", "cli", "bin");
    const cmdPath = path.join(binDir, "dsh.cmd");
    const bakPath = `${cmdPath}.dsh-purge.bak`;
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(exe, "exe-stub", "utf8");
    fs.writeFileSync(cmdPath, SAMPLE_OFFICIAL_CMD, "utf8");

    const first = repairOfficialCliAfterUnpack(exe);
    assert.equal(first.ok, true);
    const cmdEntry = first.shims.find((s) => s.path.endsWith("dsh.cmd"));
    assert.equal(cmdEntry?.status, "patched");
    assert.equal(fs.existsSync(bakPath), true);
    assert.equal(fs.readFileSync(bakPath, "utf8"), SAMPLE_OFFICIAL_CMD);
    assert.equal(shimFileStatus(cmdPath, { desktop: true }), "patched");

    const second = repairOfficialCliAfterUnpack(exe);
    assert.equal(second.ok, true);
    const cmdEntry2 = second.shims.find((s) => s.path.endsWith("dsh.cmd"));
    assert.equal(cmdEntry2?.status, "already");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("patchOfficialCliRuntimeText 同时兼容 DSH 0.2.x 双参数与 0.3.x 单参数 runDesktopCli 且幂等", () => {
  const v02 = [
    'const runtimeDir = resolve(import.meta.dirname, "../../../..");',
    'await runDesktopCli(runtimeDir, join(dirname(runtimeArchivePath(runtimeDir) ?? runtimeDir), "runtime"));',
  ].join("\n\t");
  const r02 = patchOfficialCliRuntimeText(v02);
  assert.equal(r02.changed, true);
  assert.match(r02.text, /await runDesktopCli\(runtimeDir, cliSupportDir\);/);
  assert.equal(patchOfficialCliRuntimeText(r02.text).already, true);

  const v03 = [
    'const runtimeDir = resolve(import.meta.dirname, "../../../..");',
    'await runDesktopCli(join(dirname(runtimeArchivePath(runtimeDir) ?? runtimeDir), "runtime"));',
  ].join("\n\t");
  const r03 = patchOfficialCliRuntimeText(v03);
  assert.equal(r03.changed, true);
  assert.match(r03.text, /const cliSupportDir = join\(\["app", "app\.asar\.unpacked"\]\.includes\(basename\(cliSupportRoot\)\) \? dirname\(cliSupportRoot\) : cliSupportRoot, "runtime"\);/);
  assert.match(r03.text, /await runDesktopCli\(cliSupportDir\);/);
  assert.equal(patchOfficialCliRuntimeText(r03.text).already, true);
});

test("backupAll 跳过已含 dsh-purge 标记的文件，避免把已打补丁文件写进 .dshpurge.bak", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-backup-guard-"));
  try {
    const aiBase = path.join(root, "@deepseek-ai");
    const instrDir = path.join(aiBase, "dsh-agent-instructions", "lib");
    const agentDir = path.join(aiBase, "dsh-agent-loop", "lib");
    fs.mkdirSync(instrDir, { recursive: true });
    fs.mkdirSync(agentDir, { recursive: true });

    const cleanFile = path.join(instrDir, "index.js");
    const dirtyFile = path.join(agentDir, "index.js");
    fs.writeFileSync(cleanFile, "export const prompt = 'clean stock';\n", "utf8");
    fs.writeFileSync(dirtyFile, "// [dsh-purge] already patched\nexport const loop = 1;\n", "utf8");

    const res = await backupAll(aiBase);
    assert.equal(res.errors.length, 0);
    assert.equal(fs.existsSync(`${cleanFile}.dshpurge.bak`), true);
    assert.equal(fs.readFileSync(`${cleanFile}.dshpurge.bak`, "utf8"), "export const prompt = 'clean stock';\n");
    assert.equal(fs.existsSync(`${dirtyFile}.dshpurge.bak`), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
