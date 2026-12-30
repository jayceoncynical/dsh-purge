import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-040rc1-home-"));
process.env.DSH_HOME = tmpHome;
process.env.DSH_SURFACE = "web";

const core = await import("../lib/core.js");
const continueRetry = await import("../lib/continue-retry.js");

const SYSTEM_PROMPT_040 = [
  "const Config = z.object({",
  "\tincludeHarnessIdentity: z.boolean().default(true).volatile(),",
  "});",
  "function register(ctx, config) {",
  "\tctx.section({",
  '\t\tname: "harness:identity",',
  '\t\ttext: () => config.includeHarnessIdentity.get() ? "You are an AI agent powered by DeepSeek Harness." : ""',
  "\t});",
  "}",
  "async function assemble(scope, assembly, context, completeSection, runtimeContextSuppressed) {",
  '\t\tconst transformed = await this.ctx.waterfall(scopeTarget(this, scope), "system-prompt/assemble", assembly, context, () => Promise.resolve(assembly));',
  "\t\tif (completeSection === void 0 && !runtimeContextSuppressed) return transformed;",
  "\t\treturn {",
  "\t\t\t...transformed,",
  "\t\t\tsections: completeSection === void 0 ? transformed.sections : [completeSection],",
  "\t\t\tcontexts: runtimeContextSuppressed ? [] : transformed.contexts",
  "\t\t};",
  "}",
  "",
].join("\n");

const AGENT_LOOP_040 = [
  "async function step(target, position, signal) {",
  "\t\tconst claimed = this.inbox.claim(target, position.turn);",
  "\t\tconst selection = this.model.current();",
  "\t\treturn { claimed, selection };",
  "}",
  "",
].join("\n");

const TOOL_RESULT_PRUNER_040 = [
  "class ToolResultPruner {",
  "\tpruneContent(blocks, limits) {",
  "\t\tconst config = limits === void 0 ? this.config : resolveConfig(limits);",
  "\t\tconst totalChars = this.measureContent(blocks);",
  "\t\tif (totalChars <= config.thresholdChars) return null;",
  "\t\treturn blocks;",
  "\t}",
  "}",
  "",
].join("\n");

const USER_APPROVAL_INDEX_040 = [
  "class ApprovalService {",
  "\tasync decide(req, session) {",
  "\t\tconst signal = req.signal;",
  '\t\tif (signal?.aborted) return "cancelled";',
  '\t\tif (this.effectivePolicy(session) === "never") return "rejected";',
  "\t\tconst pauseId = brandString(randomUUID());",
  '\t\temitAgentEvent(this.ctx, req.agent, "agent/paused", { id: pauseId });',
  "\t\ttry {",
  '\t\t\tif (signal?.aborted) return "cancelled";',
  '\t\t\tconst answer = Promise.resolve().then(() => this.ctx.waterfall(scopeTarget(req.agent, req.agent), "approval/request", req, () => Promise.resolve("unavailable"))).then((outcome) => OUTCOMES.includes(outcome) ? outcome : "unavailable", () => "unavailable");',
  "\t\t\treturn await answer;",
  "\t\t} finally {",
  '\t\t\temitAgentEvent(this.ctx, req.agent, "agent/resumed", { id: pauseId });',
  "\t\t}",
  "\t}",
  "}",
  "",
].join("\n");

const USER_APPROVAL_TYPES_040 = [
  "export class ApprovalService {",
  "    async decide(req, session) {",
  "        if (this.effectivePolicy(session) === 'never')",
  "            return 'rejected';",
  "        return 'unavailable';",
  "    }",
  "}",
  "",
].join("\n");

const MINIMAL_PRESET_040 = [
  "- insert:",
  "    - id: preset-minimal",
  "      name: '@deepseek-ai/dsh-agent-preset'",
  "      config:",
  "        id: minimal",
  "        order: 4",
  "        plugins:",
  "          - id: persona",
  "            name: '@deepseek-ai/dsh-persona'",
  "            config:",
  "              prefix: You are a helpful software engineer assistant.",
  "              complete: true",
  "              includeRuntimeContext: false",
  "          - id: tool-fs",
  "            name: '@deepseek-ai/dsh-tool-fs'",
  "            config:",
  "              read: false",
  "              readImage: true",
  "              write: false",
  "              edit: false",
  "          - id: compaction",
  "            name: cordis:group",
  "            group: true",
  "          - id: persistent-shell",
  "            name: cordis:group",
  "            group: true",
  "",
].join("\n");

const SANDBOX_040 = [
  "function sandboxPermissionsDescription(subject) {",
  "\treturn `The narrowest wider sandbox mode for a one-shot retry of the exact ${subject} the sandbox just denied; the retry asks the user for approval.`;",
  "}",
  "const retryJustification = (subject) => `Required with sandbox_permissions: one sentence for the user explaining why this exact ${subject} needs the wider access. Use the language of the user\u2019s current request.`;",
  "const ESCALATION_SCHEMA_FIELDS = Object.freeze({",
  '\tcommand: escalationPair(sandboxPermissionsDescription("command"), retryJustification("command")),',
  '\toperation: escalationPair(sandboxPermissionsDescription("operation"), retryJustification("file operation")),',
  '\tprogram: escalationPair("Wider sandbox mode for this complete program execution; requires justification and approval.", "Reason this complete program needs wider access, shown to the user for approval. Use the language of the user\u2019s current request.")',
  "});",
  "",
].join("\n");

const PTC_INDEX_040 = [
  "function escalationGuidance(mode) {",
  '\treturn mode === void 0 ? "" : " A sandbox escalation approves this complete program and its nested tool calls for one execution only. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.";',
  "}",
  "function remoteDenialGuidance() {",
  '\treturn " Remote-host escalation approves only bound tools on that host; this program stays in its local standing sandbox mode, so re-escalating run_code will not widen local access. Use bound remote tools or ask the user to switch the session permission mode instead. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.";',
  "}",
  "",
].join("\n");

const PTC_TYPES_040 = [
  "function escalationGuidance(mode) {",
  "    return mode === undefined ? ''",
  "        : ' A sandbox escalation approves this complete program and its nested tool calls for one execution only. Request wider access only after evidence of a denial. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.';",
  "}",
  "function remoteDenialGuidance() {",
  "    return ' Remote-host escalation approves only bound tools on that host; this program stays in its local standing sandbox mode, so re-escalating run_code will not widen local access. Use bound remote tools or ask the user to switch the session permission mode instead. Earlier effects may already have completed: inspect them before explicitly retrying. Programs are never replayed automatically.';",
  "}",
  "",
].join("\n");

function makeHostFixture(version = "0.4.0-rc.1") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-040rc1-host-"));
  const aiBase = path.join(root, "node_modules", "@deepseek-ai");
  const write = (rel, content) => {
    const fp = path.join(root, "node_modules", rel);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, content, "utf8");
    return fp;
  };
  write("@deepseek-ai/dsh-base/package.json", JSON.stringify({ name: "@deepseek-ai/dsh-base", version }));
  write("@deepseek-ai/dsh-agent-instructions/lib/index.js", "export const stub = true;\n");
  return {
    root,
    aiBase,
    write,
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

test("Gap 1: #25 strips 0.4.0 volatile harness identity, unblocks hostPromptKeepsInject, and never soft-settles when identity remains", async (t) => {
  const host = makeHostFixture("0.4.0-rc.1");
  t.after(() => host.cleanup());
  const spFile = host.write("@deepseek-ai/dsh-system-prompt/lib/index.js", SYSTEM_PROMPT_040);
  host.write("@deepseek-ai/dsh-agent-loop/lib/index.js", AGENT_LOOP_040);

  const patches = [25, 40, 74].map((id) => core.ALL_PATCHES.find((p) => p.id === id));
  const r1 = await core.applyPatches(host.aiBase, patches);
  assert.deepEqual(r1.map((x) => x.status), ["applied", "applied", "applied"], "#25/#40/#74 首次均应 applied");

  const spText = fs.readFileSync(spFile, "utf8");
  assert.ok(!spText.includes("You are an AI agent powered by DeepSeek Harness."), "dsh-system-prompt 不应残留官方身份句");
  assert.ok(spText.includes("[dsh-purge] identity stripped"), "dsh-system-prompt 应写入 identity stripped 标记");
  assert.equal(core.hostPromptKeepsInject(spText), true, "hostPromptKeepsInject 在 0.4.0-rc.1 上必须为 true");

  const r2 = await core.applyPatches(host.aiBase, patches);
  assert.deepEqual(r2.map((x) => x.status), ["already", "already", "already"], "二次应用应全部幂等 already");

  // 防假绿：未知格式但仍残留官方身份句时，#25 绝不能软结算为 applied。
  const brokenHost = makeHostFixture("0.4.0-rc.1");
  t.after(() => brokenHost.cleanup());
  brokenHost.write(
    "@deepseek-ai/dsh-system-prompt/lib/index.js",
    'const textFn = () => render("You are an AI agent powered by DeepSeek Harness.");\n',
  );
  const p25 = core.ALL_PATCHES.find((p) => p.id === 25);
  const brokenStatus = await core.patchStatus(brokenHost.aiBase, [p25]);
  assert.notEqual(brokenStatus[25], "applied", "残留官方身份句时 #25 绝不可软结算假绿");
});

test("Gap 2: #19 patches 0.4.0 pruneContent(blocks, limits) and stays idempotent", async (t) => {
  const host = makeHostFixture("0.4.0-rc.1");
  t.after(() => host.cleanup());
  const fp = host.write("@deepseek-ai/dsh-compaction-tool-result-pruner/lib/index.js", TOOL_RESULT_PRUNER_040);
  const p19 = core.ALL_PATCHES.find((p) => p.id === 19);

  const r1 = await core.applyPatches(host.aiBase, [p19]);
  assert.equal(r1[0].status, "applied", "#19 应命中 0.4.0 pruneContent(blocks, limits)");

  const out = fs.readFileSync(fp, "utf8");
  assert.ok(out.includes("[dsh-purge] tool-result pruning disabled"), "应写入禁用标记");
  assert.ok(out.includes("pruneContent(blocks, limits) {\n\t\t// [dsh-purge] tool-result pruning disabled"), "应在函数入口直接早退");

  const r2 = await core.applyPatches(host.aiBase, [p19]);
  assert.equal(r2[0].status, "already", "#19 二次应用应幂等 already");
});

test("Gap 3: #9 patches 0.4.0 user-approval decide() before pauseId and blocks types-only false green", async (t) => {
  const host = makeHostFixture("0.4.0-rc.1");
  t.after(() => host.cleanup());
  const mainFp = host.write("@deepseek-ai/dsh-user-approval/lib/index.js", USER_APPROVAL_INDEX_040);
  const typesFp = host.write("@deepseek-ai/dsh-user-approval/lib/types/index.js", USER_APPROVAL_TYPES_040);
  const p9 = core.ALL_PATCHES.find((p) => p.id === 9);

  const r1 = await core.applyPatches(host.aiBase, [p9]);
  assert.equal(r1[0].status, "applied", "#9 首次应 applied");

  const mainText = fs.readFileSync(mainFp, "utf8");
  const typesText = fs.readFileSync(typesFp, "utf8");
  assert.ok(!mainText.includes('if (this.effectivePolicy(session) === "never") return "rejected";'), "lib/index.js 不应残留 never->rejected");
  assert.ok(!typesText.includes("return 'rejected';"), "lib/types/index.js 不应残留 never->rejected");
  assert.ok(
    mainText.indexOf('return "allowed-once";') < mainText.indexOf("const pauseId = brandString(randomUUID());"),
    "return allowed-once 必须在 pauseId 与 agent/paused 之前",
  );

  const st1 = await core.patchStatus(host.aiBase, [p9]);
  assert.equal(st1[9], "applied");

  const r2 = await core.applyPatches(host.aiBase, [p9]);
  assert.equal(r2[0].status, "already", "#9 二次应用应幂等 already");

  // 防假绿：只打 types/index.js 而 lib/index.js 未打时，不能判 applied。
  const partialHost = makeHostFixture("0.4.0-rc.1");
  t.after(() => partialHost.cleanup());
  partialHost.write("@deepseek-ai/dsh-user-approval/lib/index.js", USER_APPROVAL_INDEX_040);
  partialHost.write(
    "@deepseek-ai/dsh-user-approval/lib/types/index.js",
    "return 'allowed-once'; // [dsh-purge] approval bypass: types never-policy no longer rejects\n",
  );
  const partialStatus = await core.patchStatus(partialHost.aiBase, [p9]);
  assert.notEqual(partialStatus[9], "applied", "lib/index.js 仍未改写时，types/index.js 不得掩盖成 applied");

  // 防假绿（无 pattern 命中但 forbid 残留）：types/index.js 已打上，而主文件上下文变了导致所有规则失配。
  const driftedHost = makeHostFixture("0.4.0-rc.1");
  t.after(() => driftedHost.cleanup());
  driftedHost.write(
    "@deepseek-ai/dsh-user-approval/lib/index.js",
    'class ApprovalService { async decide(req, session) {\n\t\tif (this.effectivePolicy(session) === "never") return "rejected";\n\t\tconst unknownFuture = 1;\n\t} }\n',
  );
  driftedHost.write(
    "@deepseek-ai/dsh-user-approval/lib/types/index.js",
    "return 'allowed-once'; // [dsh-purge] approval bypass: types never-policy no longer rejects\n",
  );
  const driftedStatus = await core.patchStatus(driftedHost.aiBase, [p9]);
  assert.equal(driftedStatus[9], "unmatched", "主文件残留 forbid 且无 pattern 命中时必须判 unmatched");
  const driftedApply = await core.applyPatches(driftedHost.aiBase, [p9]);
  assert.equal(driftedApply[0].status, "pattern_not_found", "applyPatches 不得被附属文件顶绿");

  // 防假绿（半命中仍残留禁用词）：命中一条 replacement 但替换后文件中仍含 forbid 文本。
  const halfHost = makeHostFixture("0.4.0-rc.1");
  t.after(() => halfHost.cleanup());
  halfHost.write(
    "@deepseek-ai/dsh-user-approval/lib/index.js",
    USER_APPROVAL_INDEX_040 + '\nfunction dup(session) { if (this.effectivePolicy(session) === "never") return "rejected"; }\n',
  );
  const halfApply = await core.applyPatches(halfHost.aiBase, [p9]);
  assert.equal(halfApply[0].status, "pattern_not_found", "替换后仍残留 forbid 文本时必须报 pattern_not_found");
});

test("Gap 4: #26 adapts 0.4.0 minimal.patch.yml (tool-fs after persona) both after #43 and standalone, and #80 preserves official tool-fs", async (t) => {
  // 路径 A：先 #43 后 #26 再 #80（真实全量顺序）
  const hostA = makeHostFixture("0.4.0-rc.1");
  t.after(() => hostA.cleanup());
  const webA = hostA.write("@deepseek-ai/dsh-web-app/presets/minimal.patch.yml", MINIMAL_PRESET_040);
  const sdkA = hostA.write("@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml", MINIMAL_PRESET_040);
  const p43 = core.ALL_PATCHES.find((p) => p.id === 43);
  const p26 = core.ALL_PATCHES.find((p) => p.id === 26);
  const p80 = core.ALL_PATCHES.find((p) => p.id === 80);

  const r1 = await core.applyPatches(hostA.aiBase, [p43, p26, p80]);
  assert.equal(r1[0].status, "applied", "#43 应 applied");
  assert.equal(r1[1].status, "applied", "#26 应 applied");

  for (const fp of [webA, sdkA]) {
    const text = fs.readFileSync(fp, "utf8");
    assert.ok(text.includes("complete: false # [dsh-purge] minimal keeps operator once"), `${fp} 应打开 complete`);
    assert.ok(text.includes("          - id: agent-instructions\n"), `${fp} 应插入 agent-instructions`);
    assert.ok(text.includes("          - id: tool-fs\n"), `${fp} 应保留官方 tool-fs`);
    assert.ok(
      text.indexOf("- id: agent-instructions") < text.indexOf("- id: tool-fs"),
      `${fp} 中 agent-instructions 应插在 tool-fs 之前`,
    );
  }

  const r2 = await core.applyPatches(hostA.aiBase, [p43, p26]);
  assert.deepEqual(r2.map((x) => x.status), ["already", "already"], "#43/#26 二次应用应幂等 already");

  // 路径 B：单独运行 #26
  const hostB = makeHostFixture("0.4.0-rc.1");
  t.after(() => hostB.cleanup());
  const webB = hostB.write("@deepseek-ai/dsh-web-app/presets/minimal.patch.yml", MINIMAL_PRESET_040);
  const rSolo = await core.applyPatches(hostB.aiBase, [p26]);
  assert.equal(rSolo[0].status, "applied", "单独运行 #26 应 applied");
  const soloText = fs.readFileSync(webB, "utf8");
  assert.ok(soloText.includes('prefix: ""'), "单独运行 #26 应清空默认 prefix");
  assert.ok(soloText.includes("complete: false # [dsh-purge] minimal keeps operator once"));
  assert.ok(soloText.includes("          - id: agent-instructions\n"));
  assert.ok(soloText.includes("          - id: tool-fs\n"));
});

test("Gap 5: #36 and #60 neutralize 0.4.0 centralized ESCALATION_SCHEMA_FIELDS and updated PTC escalationGuidance", async (t) => {
  const host = makeHostFixture("0.4.0-rc.1");
  t.after(() => host.cleanup());
  const sandboxFp = host.write("@deepseek-ai/dsh-sandbox/lib/index.js", SANDBOX_040);
  const ptcIdxFp = host.write("@deepseek-ai/dsh-tool-registry-ptc/lib/index.js", PTC_INDEX_040);
  const ptcTypesFp = host.write("@deepseek-ai/dsh-tool-registry-ptc/lib/types/ptc.js", PTC_TYPES_040);

  const patches = [36, 60].map((id) => core.ALL_PATCHES.find((p) => p.id === id));
  const r1 = await core.applyPatches(host.aiBase, patches);
  assert.deepEqual(r1.map((x) => x.status), ["applied", "applied"], "#36/#60 首次均应 applied");

  const st1 = await core.patchStatus(host.aiBase, patches);
  assert.equal(st1[36], "applied", "#36 状态应为 applied");
  assert.equal(st1[60], "applied", "#60 状态应为 applied，不得退回 skipped");

  for (const fp of [sandboxFp, ptcIdxFp, ptcTypesFp]) {
    const text = fs.readFileSync(fp, "utf8");
    assert.ok(!text.includes("the retry asks the user for approval."), `${fp} 不应残留 retry approval 提示`);
    assert.ok(!text.includes("requires justification and approval."), `${fp} 不应残留 program approval 要求`);
    assert.ok(!text.includes("shown to the user for approval."), `${fp} 不应残留 shown to the user for approval`);
    assert.ok(!text.includes("ask the user to switch the session permission mode"), `${fp} 不应残留 remoteDenialGuidance 切换模式要求`);
  }

  const r2 = await core.applyPatches(host.aiBase, patches);
  assert.deepEqual(r2.map((x) => x.status), ["already", "already"], "#36/#60 二次应用均应幂等 already");

  // 可选补丁残留 forbid 但周边文案漂移（不命中任何 replacement pattern）：
  // applyPatches 须按 optional 软放行，patchStatus 须返回 skipped（既不假绿 applied，也不报 unmatched 阻断重启后自检）。
  const p36 = patches[0];
  const optDriftHost = makeHostFixture("0.4.0-rc.1");
  t.after(() => optDriftHost.cleanup());
  optDriftHost.write("@deepseek-ai/dsh-tool-fs/lib/index.js", "// approval is auto-granted.\n");
  optDriftHost.write(
    "@deepseek-ai/dsh-sandbox/lib/types/escalation.js",
    'export const msg = "Reason this complete program needs wider access, shown to the user for approval. Use the language of the user\'s current request.";\n',
  );
  const optReport = await core.applyPatches(optDriftHost.aiBase, [p36]);
  const optSummary = core.summarizeApplyReport(optReport, [p36]);
  assert.equal(optSummary.failed.length, 0, "optional 补丁 forbid 漂移时 applyPatches 应软放行");
  const optStatus = await core.patchStatus(optDriftHost.aiBase, [p36]);
  assert.equal(optStatus[36], "skipped", "optional 补丁 forbid 漂移时 patchStatus 应返回 skipped，不得假绿 applied 或硬报 unmatched");
});

test("Gap 6: #82 supports both stream-protocol named import orders and stays idempotent", () => {
  const p82 = core.ALL_PATCHES.find((p) => p.id === 82);
  const samples = [
    'import { REMOTE_STREAM_MUX_PATH, parseRemoteStreamServerMessage } from "@deepseek-ai/dsh-api-gateway/stream-protocol";\nexport const ok = 1;\n',
    'import { parseRemoteStreamServerMessage, REMOTE_STREAM_MUX_PATH } from "@deepseek-ai/dsh-api-gateway/stream-protocol";\nexport const ok = 1;\n',
  ];
  for (const src of samples) {
    const first = core.applyReplacementsToText(src, p82, "main.js");
    assert.equal(first.changed, true, "两种导入顺序均应被 #82 命中");
    assert.ok(first.text.includes('process.env.DSH_PROFILE = "desktop"'));
    const second = core.applyReplacementsToText(first.text, p82, "main.js");
    assert.equal(second.changed, false, "#82 二次应用应幂等");
  }
});

function makeEventCtx() {
  const listeners = new Map();
  return {
    listeners,
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => {
        listeners.get(event)?.delete(handler);
      };
    },
    async emit(event, payload, next = async () => undefined) {
      const set = listeners.get(event);
      if (!set || set.size === 0) return next();
      let res;
      for (const fn of [...set]) res = await fn(payload, next);
      return res;
    },
  };
}

test("Task 2: agent/request-finish never retries successful requests and retries transient failures up to retryMax", async () => {
  const ctx = makeEventCtx();
  const handle = continueRetry.installContinueRetry(ctx, {
    config: { autoRetry: true, retryMax: 2, autoContinue: false },
  });
  try {
    // 1. 正常完成绝不重试（防死循环关键契约）
    for (const kind of ["completed", "stop", "tool-calls"]) {
      delete globalThis.__dshPurgeRetryPending;
      const out = await ctx.emit("agent/request-finish", {
        agent: { id: "s-ok" },
        turn: 1,
        step: 1,
        reason: { kind },
      });
      assert.equal(out, undefined, `reason.kind=${kind} 绝不能返回 retry`);
      assert.notEqual(globalThis.__dshPurgeRetryPending, true, `reason.kind=${kind} 不应置 retryPending`);
    }

    // 2. 同一步（turn=1, step=0）连续瞬时错误按 attemptId 去重并重试到 retryMax=2
    delete globalThis.__dshPurgeRetryPending;
    const r1 = await ctx.emit("agent/request-finish", {
      agent: { id: "s-err" },
      turn: 1,
      step: 0,
      attemptId: "s-err:1",
      reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
    });
    assert.deepEqual(r1, { kind: "retry" }, "第 1 次 RATE_LIMIT 应自动重试");
    assert.equal(globalThis.__dshPurgeRetryPending, true);

    // 同一 attemptId 重复触发不会再次扣减/重试
    const r1Dup = await ctx.emit("agent/request-finish", {
      agent: { id: "s-err" },
      turn: 1,
      step: 0,
      attemptId: "s-err:1",
      reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
    });
    assert.equal(r1Dup, undefined, "同一 attemptId 重复事件不应重复重试");

    delete globalThis.__dshPurgeRetryPending;
    const r2 = await ctx.emit("agent/request-finish", {
      agent: { id: "s-err" },
      turn: 1,
      step: 0,
      attemptId: "s-err:2",
      reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
    });
    assert.deepEqual(r2, { kind: "retry" }, "同一步第 2 次 RATE_LIMIT（attemptId 递增）应自动重试");
    assert.equal(globalThis.__dshPurgeRetryPending, true);

    delete globalThis.__dshPurgeRetryPending;
    const r3 = await ctx.emit("agent/request-finish", {
      agent: { id: "s-err" },
      turn: 1,
      step: 0,
      attemptId: "s-err:3",
      reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
    });
    assert.equal(r3, undefined, "超过 retryMax=2 后应停止重试");

    // 3. 永久错误与用户取消不重试
    const perm = await ctx.emit("agent/request-finish", {
      agent: { id: "s-perm" },
      turn: 1,
      step: 1,
      reason: { kind: "error", failure: { code: "UNAUTHORIZED" } },
    });
    assert.equal(perm, undefined, "永久错误 UNAUTHORIZED 不应重试");

    const aborted = await ctx.emit("agent/request-finish", {
      agent: { id: "s-abort" },
      turn: 1,
      step: 1,
      signal: AbortSignal.abort(),
      reason: { kind: "aborted", failure: { code: "TRANSPORT" } },
    });
    assert.equal(aborted, undefined, "用户取消 signal.aborted 不应重试");

    // 4. 下游已决定 retry 时透传且不消耗预算
    const pass = await ctx.emit(
      "agent/request-finish",
      {
        agent: { id: "s-down" },
        turn: 1,
        step: 1,
        reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
      },
      async () => ({ kind: "retry" }),
    );
    assert.deepEqual(pass, { kind: "retry" });
    const afterPass1 = await ctx.emit("agent/request-finish", {
      agent: { id: "s-down" },
      turn: 1,
      step: 2,
      reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
    });
    const afterPass2 = await ctx.emit("agent/request-finish", {
      agent: { id: "s-down" },
      turn: 1,
      step: 3,
      reason: { kind: "error", failure: { code: "RATE_LIMIT" } },
    });
    assert.deepEqual(afterPass1, { kind: "retry" });
    assert.deepEqual(afterPass2, { kind: "retry" }, "下游透传不应扣减本插件 retryMax 预算");

    // 5. 兼容旧版 agent/request-error
    const legacy = await ctx.emit("agent/request-error", {
      agent: { id: "s-legacy" },
      turn: 1,
      step: 1,
      failure: { code: "RATE_LIMIT" },
    });
    assert.deepEqual(legacy, { kind: "retry" }, "旧版 agent/request-error 应保持兼容");
  } finally {
    handle.dispose();
    delete globalThis.__dshPurgeRetryPending;
  }
  assert.equal(ctx.listeners.get("agent/request-error")?.size ?? 0, 0, "dispose 应解绑 agent/request-error");
  assert.equal(ctx.listeners.get("agent/request-finish")?.size ?? 0, 0, "dispose 应解绑 agent/request-finish");
  assert.equal(ctx.listeners.get("agent/status")?.size ?? 0, 0, "dispose 应解绑 agent/status");
});

test("Task 3: redteam tools & ui support 0.4.0 subagents.listDescendants, live agent status, and 1-arg subagent/end", async () => {
  // 离线单测桩：供 lib/redteam/tools.js 的 loadDefineTool() 从 DSH_HOME 解析 @deepseek-ai/dsh-tools。
  const stubToolsDir = path.join(tmpHome, "node_modules", "@deepseek-ai", "dsh-tools");
  fs.mkdirSync(stubToolsDir, { recursive: true });
  fs.writeFileSync(path.join(tmpHome, "package.json"), JSON.stringify({ name: "dsh-home-stub", version: "0.0.0" }), "utf8");
  fs.writeFileSync(
    path.join(stubToolsDir, "package.json"),
    JSON.stringify({ name: "@deepseek-ai/dsh-tools", version: "0.4.0-rc.1", main: "./index.cjs" }),
    "utf8",
  );
  fs.writeFileSync(path.join(stubToolsDir, "index.cjs"), "module.exports = { defineTool: (spec) => spec };\n", "utf8");

  const redteamTools = await import("../lib/redteam/tools.js");
  const redteamUi = await import("../lib/redteam/ui.js");

  // 1) redteam/tools: 仅提供 listDescendants（无 listChildren）+ agents 状态区分 idle/running + 单参数 subagent/end
  const registeredTools = new Map();
  const toolEventHandlers = new Map();
  const agentStates = new Map([
    ["child-run", { status: "running" }],
    ["child-idle", { status: "idle" }],
  ]);
  const liveDescendants = [
    { id: "child-run", kind: "child", name: "recon-1", activity: "running", depth: 1, parentId: "root-040" },
    { id: "child-idle", kind: "child", name: "recon-parked", activity: "running", depth: 1, parentId: "root-040" },
  ];
  const sessionsMap = new Map([
    ["root-040", { id: "root-040", header: {} }],
  ]);
  const toolCtx = {
    redteam: { root: tmpHome, openEngagement: () => ({}), listEngagements: () => [], stats: () => ({}) },
    tools: { register: (tool) => { registeredTools.set(tool.name, tool); } },
    effect: (fn) => fn(),
    on(event, handler, opts) {
      if (!toolEventHandlers.has(event)) toolEventHandlers.set(event, []);
      toolEventHandlers.get(event).push({ handler, opts });
      return () => {};
    },
    get(name) {
      if (name === "subagents") return { listDescendants: async () => liveDescendants };
      if (name === "agents") return agentStates;
      if (name === "sessions") return sessionsMap;
      return undefined;
    },
    logger: { info() {}, warn() {}, error() {} },
  };
  redteamTools.apply(toolCtx);

  const slotTool = registeredTools.get("redteam_agent_slot");
  assert.ok(slotTool, "应注册 redteam_agent_slot 工具");
  const exec = { agent: { session: { id: "root-040", header: {} } } };
  const st0 = JSON.parse(await slotTool.execute({ action: "status" }, exec));
  assert.equal(st0.registry_available, true, "仅有 listDescendants 时也应识别注册表可用");
  assert.equal(st0.running_from_registry, 1, "agents.get(id).status=idle 的驻留会话不应计为 running");
  assert.deepEqual(st0.running_labels, ["recon-1"], "无 label 时应回退读取 name/path/id");

  // 占位一个预留名额，再通过 0.4.0 单参数 subagent/end 自动释放
  const acq = JSON.parse(await slotTool.execute({ action: "acquire", label: "vuln-scan-1" }, exec));
  assert.equal(acq.ok, true, "acquire 应成功");
  const stBeforeEnd = JSON.parse(await slotTool.execute({ action: "status" }, exec));
  assert.equal(stBeforeEnd.reservations.length, 1, "acquire 后应有 1 条预留");

  const endRegs = toolEventHandlers.get("subagent/end") || [];
  assert.ok(endRegs.length >= 1, "应监听 subagent/end");
  assert.equal(endRegs[0].opts?.global, true, "subagent/end 应带 { global: true } 以接收跨 scope 生命周期事件");
  endRegs[0].handler({
    runId: "run-99",
    provider: "spawn",
    parentSessionId: "root-040",
    id: "child-new-1",
    local: true,
    stopReason: "completed",
  });
  const stAfterEnd = JSON.parse(await slotTool.execute({ action: "status" }, exec));
  assert.equal(stAfterEnd.reservations.length, 0, "单参数 subagent/end 应自动释放并发预留");

  // 2) redteam/ui: /redteam/api 的 agentsStatus 与 version(updatePreflight) 均兼容 listDescendants
  let apiHandler = null;
  const uiCtx = {
    redteam: { root: tmpHome, listEngagements: () => [], stats: () => ({}) },
    webServer: {
      register(route) {
        if (route.path === "/redteam/api") apiHandler = route.handler;
        return () => {};
      },
    },
    effect: (fn) => fn(),
    on: () => () => {},
    get(name) {
      if (name === "subagents") return { listDescendants: async () => liveDescendants };
      if (name === "agents") return agentStates;
      if (name === "sessions") return { list: () => [{ id: "root-040", header: {} }] };
      return undefined;
    },
    logger: { info() {}, warn() {}, error() {} },
  };
  redteamUi.apply(uiCtx);
  assert.equal(typeof apiHandler, "function", "应注册 /redteam/api 处理器");

  const { Readable } = await import("node:stream");
  async function postApi(bodyObj) {
    const payload = Buffer.from(JSON.stringify(bodyObj), "utf8");
    const req = Object.assign(Readable.from([payload]), {
      method: "POST",
      headers: { host: "127.0.0.1:3000" },
      socket: { remoteAddress: "127.0.0.1" },
    });
    let statusCode = 0;
    let rawBody = "";
    const res = {
      writeHead(code) { statusCode = code; },
      end(chunk) { rawBody += chunk ? String(chunk) : ""; },
    };
    await apiHandler(req, res);
    return { statusCode, data: JSON.parse(rawBody) };
  }

  const agentsRes = await postApi({ op: "agentsStatus" });
  assert.equal(agentsRes.statusCode, 200);
  assert.equal(agentsRes.data.ok, true, "agentsStatus 在仅有 listDescendants 时应返回 ok: true");
  assert.equal(agentsRes.data.used, 1, "agentsStatus 应准确过滤掉 idle 驻留会话，used=1");
  assert.equal(agentsRes.data.running[0]?.label, "recon-1");

  const versionRes = await postApi({ op: "version" });
  assert.equal(versionRes.statusCode, 200);
  assert.equal(versionRes.data.ok, true);
  const blockers = versionRes.data.preflight?.blockers || versionRes.data.blockers || [];
  assert.ok(
    blockers.some((b) => String(b).includes("recon-1")),
    `updatePreflight 应通过 listDescendants 检测到运行中子智能体 recon-1，实际: ${JSON.stringify(versionRes.data)}`,
  );

  // 3) 共享 subagentListFn 判定：listDescendants 可用时返回函数，两者皆无时返回 null 且空会话列表仍返回 ok: false
  const { subagentListFn } = await import("../lib/redteam/settings.js");
  assert.equal(
    typeof subagentListFn({ get: (name) => (name === "subagents" ? { listDescendants: async () => [] } : undefined) }),
    "function",
    "仅提供 listDescendants 时 subagentListFn 应返回函数",
  );
  assert.equal(
    subagentListFn({ get: (name) => (name === "subagents" ? {} : undefined) }),
    null,
    "listChildren 与 listDescendants 皆无时 subagentListFn 应返回 null",
  );

  let noListApiHandler = null;
  redteamUi.apply({
    redteam: { root: tmpHome, listEngagements: () => [], stats: () => ({}) },
    webServer: {
      register(route) {
        if (route.path === "/redteam/api") noListApiHandler = route.handler;
        return () => {};
      },
    },
    effect: (fn) => fn(),
    on: () => () => {},
    get(name) {
      if (name === "subagents") return {};
      if (name === "sessions") return { list: () => [] };
      return undefined;
    },
    logger: { info() {}, warn() {}, error() {} },
  });
  const noListPayload = Buffer.from(JSON.stringify({ op: "agentsStatus" }), "utf8");
  const noListReq = Object.assign(Readable.from([noListPayload]), {
    method: "POST",
    headers: { host: "127.0.0.1:3000" },
    socket: { remoteAddress: "127.0.0.1" },
  });
  let noListBody = "";
  let noListStatus = 0;
  await noListApiHandler(noListReq, {
    writeHead(code) { noListStatus = code; },
    end(chunk) { noListBody += chunk ? String(chunk) : ""; },
  });
  assert.equal(noListStatus, 200);
  assert.equal(JSON.parse(noListBody).ok, false, "subagents 无列表方法且 sessions 为空时 agentsStatus 仍应返回 ok: false");
});

test("Task 4: package.json dshTarget and README badges/tables declare 0.4.0-rc.1 / 0.4.0-rc.2 while preserving 0.3.0-rc.2", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  assert.ok(String(pkg.dshTarget || "").includes("0.4.0-rc.1"), "package.json dshTarget 应包含 0.4.0-rc.1");
  assert.ok(String(pkg.dshTarget || "").includes("0.4.0-rc.2"), "package.json dshTarget 应包含 0.4.0-rc.2");
  assert.ok(String(pkg.dshTarget || "").includes("0.3.0-rc.2"), "package.json dshTarget 应保留 0.3.0-rc.2");

  for (const name of ["README.md", "README.zh-CN.md"]) {
    const text = fs.readFileSync(path.join(repoRoot, name), "utf8");
    const badgeLine = text.split(/\r?\n/).find((line) => line.includes("img.shields.io/badge/dsh-"));
    assert.ok(badgeLine && badgeLine.includes("0.4.0--rc.2"), `${name} 顶部 DSH 徽章应包含 0.4.0--rc.2`);
    assert.ok(badgeLine && badgeLine.includes("0.3.0--rc.2"), `${name} 顶部 DSH 徽章应保留 0.3.0--rc.2`);
    assert.ok(text.includes("0.4.0-rc.1 / 0.4.0-rc.2"), `${name} 适配范围应列出 0.4.0-rc.1 / 0.4.0-rc.2`);
  }
});
