import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const probeScript = path.join(root, "scripts", "probe-dsh-compat.mjs");

/** 造一棵 0.3.0 宿主：锚点被搬到另一个包里，模拟上游改名 / 重新打包。 */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-probe-"));
  const base = path.join(dir, "@deepseek-ai");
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
  // 把 #18 的 0.3.0 锚点放进一个"改过名"的包里
  const anchor = [
    '\tctx.on("tools/post-execute", async (exec, result, next) => {',
    "\t\tconst reminder = observe(exec, result);",
    "\t\tconst downstream = await next();",
    "\t\tif (!reminder) return downstream;",
    "\t\treturn {",
    "\t\t\t...downstream,",
    "\t\t\tadditionalContexts: prependContext(reminder, downstream.additionalContexts)",
    "\t\t};",
    "\t});",
    '\tctx.on("agent/pre-step", ({ agent, messages }, next) => {',
    '\t\tif (messages.some((message) => message.source.kind === "user")) chains.delete(agent);',
    "\t\treturn next();",
    "\t});",
  ].join("\n");
  fs.mkdirSync(path.join(base, "dsh-renamed-guard", "lib"), { recursive: true });
  fs.writeFileSync(path.join(base, "dsh-renamed-guard", "lib", "index.js"), anchor + "\n");
  return base;
}

function runProbe(base, extra = []) {
  let stdout = "";
  let status = 0;
  try {
    stdout = execFileSync(process.execPath, [probeScript, "--base", base, "--surface", "web", "--json", ...extra], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    stdout = String(error.stdout || "");
    status = error.status ?? 1;
  }
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  assert.ok(start >= 0 && end > start, "probe 必须输出 JSON");
  return { report: JSON.parse(stdout.slice(start, end + 1)), status };
}

test("probe reports a required patch whose anchors all vanished", () => {
  const base = fixture();
  const { report, status } = runProbe(base);
  const ids = report.deadHardPatches.map((row) => row.id);
  assert.ok(ids.includes(18), "锚点全落空的必需补丁要进 deadHardPatches");
  assert.equal(status, 1, "有死锚点时探针必须非 0 退出");
});

test("--suggest names the file a dead anchor moved to", () => {
  const base = fixture();
  const { report } = runProbe(base, ["--suggest"]);
  const hit = (report.suggestions || []).find((row) => row.id === 18);
  assert.ok(hit, "死锚点应给出搬迁建议");
  assert.ok(
    hit.found.some((fp) => fp.includes("dsh-renamed-guard")),
    "建议要指向锚点现在所在的包",
  );
});
