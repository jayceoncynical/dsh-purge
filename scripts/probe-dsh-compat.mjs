#!/usr/bin/env node
/**
 * 宿主兼容探测：把 dsh-purge 的全部补丁对着某个 dsh 安装树跑一遍，
 * 直接告诉你在这次上游改版里哪些补丁失效、哪些会让「应用 + 重启」被拦下。
 *
 * 用法：
 *   node scripts/probe-dsh-compat.mjs --base <aiBase> [--baseline <aiBase>]
 *                                     [--home <dshHome>] [--surface web|desktop]
 *                                     [--apply] [--json]
 *
 * aiBase 是包含 dsh-agent-instructions、dsh-system-prompt 的 @deepseek-ai 目录，
 * 例如 <npm prefix>/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai
 * 或 <profile>/node_modules/@deepseek-ai。
 *
 * --baseline 传旧版本的同名目录：输出「旧版命中、新版归零」的真回归，
 * 这是升级后真正要改的 pattern 清单。
 *
 * 不带 --apply 时只读：统计 pattern 命中，不改任何文件。
 * 带 --apply 时会在该树上真打补丁（先在副本上跑，别对生产宿主直接用）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const out = { surface: "web", apply: false, json: false, suggest: false, strict: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") out.apply = true;
    else if (arg === "--json") out.json = true;
    // 锚点失效时去整棵树里找它现在落在哪个文件：上游改名 / 重新打包时这条最有价值。
    else if (arg === "--suggest") out.suggest = true;
    // 连「单条 pattern 失效」也算失败：CI 里想盯住每一条锚点时用。
    else if (arg === "--strict") out.strict = true;
    else if (arg === "--base") out.base = argv[++i];
    else if (arg === "--baseline") out.baseline = argv[++i];
    else if (arg === "--home") out.home = argv[++i];
    else if (arg === "--surface") out.surface = argv[++i];
    else if (arg === "--help" || arg === "-h") out.help = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.base) {
  console.log(
    [
      "用法: node scripts/probe-dsh-compat.mjs --base <aiBase> [选项]",
      "",
      "  --base     新版本 @deepseek-ai 目录（必填）",
      "  --baseline 旧版本 @deepseek-ai 目录，用于筛出真回归",
      "  --home     DSH_HOME；缺省用临时目录，避免读到真实 profile",
      "  --surface   web | desktop（默认 web）",
      "  --apply     在给定树上真打补丁（先在副本上跑）",
      "  --suggest   死锚点全树搜索，报出它现在落在哪个文件（升级时最省事）",
      "  --strict    单条 pattern 失效也算失败（默认只认「整条补丁全落空」）",
      "  --json      输出 JSON",
    ].join("\n"),
  );
  process.exit(args.help ? 0 : 2);
}

const base = path.resolve(args.base);
const baseline = args.baseline ? path.resolve(args.baseline) : "";
const home = args.home ? path.resolve(args.home) : fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-probe-"));
process.env.DSH_SURFACE = args.surface;
process.env.DSH_HOME = home;

const core = await import(pathToFileURL(path.join(root, "lib", "core.js")).href);
const hostClean = await import(pathToFileURL(path.join(root, "lib", "host-clean.js")).href);

// 空目录 / 非 @deepseek-ai 根没有可评估目标。以前这种输入会以 0 退出，
// 并把“没有目标文件”误读成“所有补丁都失效”。
const initialFiles = core.targetFiles(base, home);
const targetKeyCount = Object.values(initialFiles).flat().filter(Boolean).length;
if (targetKeyCount === 0) {
  console.error(`未找到可评估的 @deepseek-ai 目标文件：${base}`);
  console.error("请传包含 dsh-system-prompt / dsh-agent-instructions 的安装树。");
  process.exit(2);
}

/** 只读统计一棵树上每条 replacement 的命中次数。 */
function collectRows(aiBase, files = core.targetFiles(aiBase, home)) {
  const rows = [];
  for (const patch of core.ALL_PATCHES) {
    const keys = Array.isArray(patch.file) ? patch.file : [patch.file];
    const paths = [];
    for (const key of keys) {
      const value = files[key];
      if (Array.isArray(value)) paths.push(...value);
      else if (value) paths.push(value);
    }
    const texts = paths.map((fp) => {
      try {
        return fs.readFileSync(fp, "utf8");
      } catch {
        return "";
      }
    });
    const hits = (patch.replacements || []).map((rep) => {
      let total = 0;
      for (const text of texts) {
        const n =
          typeof rep.pattern === "string"
            ? text.split(rep.pattern).length - 1
            : (text.match(rep.pattern) || []).length;
        total += n;
      }
      return total;
    });
    rows.push({
      id: patch.id,
      name: patch.name,
      optional: patch.optional === true,
      softSettle: patch.softSettle === true,
      absentSince: patch.absentSince || "",
      applicable: core.patchAppliesHere(patch, args.surface),
      absent: Boolean(patch.absentSince) && core.hostAtLeast(patch.absentSince, aiBase),
      fileCount: paths.length,
      patternCount: hits.length,
      hits,
      totalHits: hits.reduce((a, b) => a + b, 0),
      deadPatterns: hits.filter((n) => n === 0).length,
    });
  }
  return { rows };
}

/** 旧版命中 >0、新版归零的 pattern：升级后必须补的适配点。 */
function diffRows(oldRows, newRows) {
  const byId = new Map(newRows.map((row) => [row.id, row]));
  const out = [];
  for (const row of oldRows) {
    const other = byId.get(row.id);
    if (!other || !row.applicable) continue;
    // 新版当前端不适用 / 已被宿主删除的包，不算 pattern 回归。
    if (!other.applicable || other.absent) continue;
    row.hits.forEach((before, index) => {
      const after = other.hits[index] ?? 0;
      if (before > 0 && after === 0) {
        out.push({
          id: row.id,
          name: row.name,
          optional: row.optional,
          patternIndex: index,
          before,
          after,
          // 同一条补丁还有别的 pattern 命中 → 这条只是被上游改写了，不阻断。
          covered: other.totalHits > 0,
          absentSince: other.absentSince,
          targetFiles: other.fileCount,
        });
      }
    });
  }
  return out;
}

/**
 * 死锚点全树搜索。
 *
 * 上游改版最常见的两种漂移是「包改名」和「代码被重新打包成 lib/shared-<hash>.js」。
 * 这两种情况下 pattern 本身没变、只是落点变了，逐字搜索整棵树就能直接告诉你
 * 该把哪条 target key 补进 targetFiles()。只搜文本类文件，且跳过超大产物。
 */
const SUGGEST_EXTS = /\.(js|mjs|cjs|yml|yaml|json|md)$/;
const SUGGEST_MAX_BYTES = 1_500_000;

function buildTreeTexts(aiBase) {
  const out = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fp = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        walk(fp);
        continue;
      }
      if (!entry.isFile() || !SUGGEST_EXTS.test(entry.name)) continue;
      let stat;
      try {
        stat = fs.statSync(fp);
      } catch {
        continue;
      }
      if (stat.size === 0 || stat.size > SUGGEST_MAX_BYTES) continue;
      try {
        out.push([path.relative(aiBase, fp), fs.readFileSync(fp, "utf8")]);
      } catch {
        // 读不到就当没有
      }
    }
  };
  walk(aiBase);
  return out;
}

function suggestRelocations(aiBase, patches) {
  const needles = [];
  for (const row of patches) {
    const patch = core.ALL_PATCHES.find((item) => item.id === row.id);
    for (const [index, rep] of (patch?.replacements || []).entries()) {
      if (typeof rep.pattern !== "string" || rep.pattern.length < 12) continue;
      needles.push({ id: row.id, name: row.name, patternIndex: index, needle: rep.pattern });
    }
  }
  if (needles.length === 0) return [];
  const tree = buildTreeTexts(aiBase);
  const hits = needles.map((entry) => ({ ...entry, found: [] }));
  for (const [rel, text] of tree) {
    for (const entry of hits) {
      if (entry.found.length >= 3) continue;
      if (text.includes(entry.needle)) entry.found.push(rel);
    }
  }
  return hits.filter((entry) => entry.found.length > 0);
}

const statusBefore = await core.patchStatus(base, core.ALL_PATCHES);
const current = collectRows(base, initialFiles);
const version = core.hostDshVersion(base);
const baseVersion = baseline ? core.hostDshVersion(baseline) : "";

/**
 * 必需补丁「一个锚点都没落地」= 上游把这一行重写了。
 * 以前这种行会落进 skipped，探针不吭声、面板也灰着，等于假绿。
 * patchStatus 现在会报 unmatched；这里同时兼容旧返回（用 hit 计数兜底）。
 */
const SETTLED_STATUS = new Set(["applied", "already", "na"]);
const deadRequired = current.rows.filter((row) => {
  if (!row.applicable || row.absent) return false;
  if (row.optional || row.softSettle) return false;
  if (SETTLED_STATUS.has(statusBefore[row.id])) return false;
  if (row.fileCount === 0 || row.patternCount === 0) return false;
  return row.totalHits === 0;
});
const suggestions = args.suggest ? suggestRelocations(base, deadRequired) : null;

let regressions = null;
if (baseline) regressions = diffRows(collectRows(baseline).rows, current.rows);

let applyReport = null;
let keepsInject = null;
let statusForReport = statusBefore;
if (args.apply) {
  const applied = await core.applyPatches(base, core.ALL_PATCHES, {});
  const live = await core.patchStatus(base, core.ALL_PATCHES);
  statusForReport = live;
  applyReport = applied.map((row) => ({ ...row, status_now: live[row.patch_id] || "" }));
  try {
    keepsInject = hostClean.hostPromptKeepsInject(
      fs.readFileSync(path.join(base, "dsh-system-prompt", "lib", "index.js"), "utf8"),
    );
  } catch {
    keepsInject = null;
  }
}

const isHard = (row) => !row.optional && !row.absent;
const settled = (id) => ["applied", "already", "na", "skipped"].includes(statusForReport[id]);

// 已打补丁的树上 pattern 必然零命中，那种"全死"不是回归，是量错了对象。
const PATCH_MARKERS = ["dsh-purge", "physical CLI support runtime", "[dsh-purge]"];
function looksAlreadyPatched(aiBase) {
  for (const fp of Object.values(core.targetFiles(aiBase, home)).flat()) {
    if (typeof fp !== "string") continue;
    try {
      const text = fs.readFileSync(fp, "utf8");
      if (PATCH_MARKERS.some((marker) => text.includes(marker))) return true;
    } catch {
      // 读不到就当没有标记
    }
  }
  return false;
}

const alreadyPatched = typeof core.hostCleanMarkersPresent === "function"
  ? core.hostCleanMarkersPresent(base)
  : looksAlreadyPatched(base);
const unresolvedTargets = current.rows.filter((row) => (
  row.applicable && !row.absent && (row.fileCount === 0 || statusForReport[row.id] === "missing_file")
));

const result = {
  base,
  home,
  surface: args.surface,
  hostVersion: version || "(unknown)",
  baseline: baseline || null,
  baselineVersion: baseline ? baseVersion || "(unknown)" : null,
  alreadyPatched,
  targetKeyCount,
  statusById: statusForReport,
  // 与插件面板同口径：必需补丁全锚点落空就是失败，不再被 skipped 吞掉。
  deadHardPatches: deadRequired,
  suggestions,
  deadOptionalPatches: current.rows.filter((row) => (
    row.applicable
    && !row.absent
    && row.fileCount > 0
    && row.patternCount > 0
    && row.totalHits === 0
    && !isHard(row)
    && !settled(row.id)
  )),
  unresolvedTargets,
  regressions,
  applyReport,
  restartGate: applyReport
    ? {
        hostPromptKeepsInject: keepsInject,
        // 真正的重启门禁是 hostPromptKeepsInject（core.allPatchHostsWritten）；
        // 其余未落地的条目只作为待办列出，不阻止重启。
        blockers: keepsInject === true
          ? []
          : applyReport
              .filter((row) => {
                const patch = core.ALL_PATCHES.find((p) => p.id === row.patch_id);
                if (!patch || patch.optional) return false;
                return !["applied", "already", "na", "skipped"].includes(row.status_now || row.status);
              })
              .map((row) => ({ id: row.patch_id, name: row.name, status: row.status_now || row.status })),
        unsettled: applyReport
          .filter((row) => {
            const patch = core.ALL_PATCHES.find((p) => p.id === row.patch_id);
            if (!patch || patch.optional) return false;
            return !["applied", "already", "na", "skipped"].includes(row.status_now || row.status);
          })
          .map((row) => ({ id: row.patch_id, name: row.name, status: row.status_now || row.status })),
      }
    : null,
};

if (args.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`宿主: ${result.base}`);
  console.log(`版本: ${result.hostVersion}   面: ${result.surface}   home: ${result.home}`);
  if (result.baseline) console.log(`基线: ${result.baseline} (${result.baselineVersion})`);
  console.log("");
  if (result.alreadyPatched) {
    console.log("注意: 这棵树已经带着本插件的补丁痕迹，pattern 零命中属于预期，不能当回归读。");
    console.log("      要判断兼容性请对未打补丁的原始包跑本脚本。");
  }
  console.log(`目标入口: ${result.targetKeyCount} 个`);
  if (result.unresolvedTargets.length) {
    console.log(`未解析目标 (${result.unresolvedTargets.length}，不计入失效): ${result.unresolvedTargets.map((r) => `#${r.id}`).join(", ")}`);
  }

  if (regressions) {
    console.log("");
    if (regressions.length === 0) console.log("旧 pattern 失效: 无（旧版命中的 pattern 在新版仍命中）");
    else {
      const uncovered = regressions.filter((row) => !row.covered);
      console.log(
        `旧 pattern 失效 (${regressions.length}) — 旧版命中、新版归零；其中 ${uncovered.length} 条所在补丁已无任何命中:`,
      );
      for (const row of regressions) {
        console.log(
          `  #${String(row.id).padEnd(3)} ${row.name.padEnd(40)} pattern#${row.patternIndex} ${row.before}→0  ${row.covered ? "补丁另有命中" : "整条补丁落空"}  optional=${row.optional}`,
        );
      }
    }
  }

  console.log("");
  if (result.deadHardPatches.length === 0) console.log("必需补丁全部落空: 无");
  else {
    console.log(`必需补丁全部落空 (${result.deadHardPatches.length}) — 上游把锚点改没了，必须补 pattern:`);
    for (const row of result.deadHardPatches) console.log(`  #${String(row.id).padEnd(3)} ${row.name}`);
  }
  if (result.suggestions) {
    console.log("");
    if (result.suggestions.length === 0) console.log("锚点搬迁建议: 无（死锚点在整棵树里也找不到）");
    else {
      console.log(`锚点搬迁建议 (${result.suggestions.length}) — pattern 没变，只是落点换了:`);
      for (const entry of result.suggestions) {
        console.log(`  #${String(entry.id).padEnd(3)} p#${entry.patternIndex} → ${entry.found.join(", ")}`);
      }
    }
  }
  if (result.deadOptionalPatches.length) {
    console.log("");
    console.log(`可选补丁全部落空 (${result.deadOptionalPatches.length}): ${result.deadOptionalPatches.map((r) => `#${r.id}`).join(", ")}`);
  }

  if (applyReport) {
    console.log("");
    const byStatus = {};
    for (const row of applyReport) {
      const key = row.status_now || row.status;
      byStatus[key] = (byStatus[key] || 0) + 1;
    }
    console.log("应用结果:", JSON.stringify(byStatus));
    console.log("重启校验 hostPromptKeepsInject:", keepsInject);
    if (result.restartGate.blockers.length) {
      console.log("会拦下重启的补丁:", result.restartGate.blockers.map((r) => `#${r.id} ${r.name}`).join(", "));
    } else {
      console.log("会拦下重启的补丁: 无");
    }
    if (result.restartGate.unsettled.length) {
      console.log("非可选但未落地（不阻止重启）:", result.restartGate.unsettled.map((r) => `#${r.id} ${r.name}(${r.status})`).join(", "));
    }
  }
}

// 真正的失败只有两种：
//   1) 某条必需补丁整条一个锚点都没落地（上游把这一行重写了）；
//   2) --apply 之后重启门禁仍认为提示词没写进宿主。
// 单条 pattern 失效只是「这条路走不通了」，只要同一条补丁还有别的 pattern 命中就不算回归
// —— 多版本 pattern 表的常态就是旧 pattern 逐版失效。想逐条盯，用 --strict。
const singlePatternDrift = (result.regressions?.length ?? 0) > 0 && result.deadHardPatches.length === 0;
const hardFailures = result.deadHardPatches.length
  + (args.strict ? (result.regressions?.length ?? 0) : 0);
if (hardFailures > 0 || (applyReport !== null && keepsInject !== true)) process.exitCode = 1;
else if (singlePatternDrift) process.exitCode = 0;
