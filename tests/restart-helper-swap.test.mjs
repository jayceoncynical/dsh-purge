import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-swap-home-"));

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const helper = path.join(root, "lib", "restart-desktop.js");
const desktop = await import("../lib/desktop.js");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-swap-"));
  const res = path.join(dir, "resources");
  fs.mkdirSync(path.join(res, "app"), { recursive: true });
  fs.writeFileSync(path.join(res, "app", "package.json"), JSON.stringify({ name: "shell", type: "module" }));
  fs.writeFileSync(path.join(res, "app.asar"), "sealed-asar-bytes");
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
function runHelper(payload) {
  return execFileSync(process.execPath, [helper], {
    encoding: "utf8",
    timeout: 60000,
    env: { ...process.env, DSH_PURGE_RESTART: JSON.stringify(payload) },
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
