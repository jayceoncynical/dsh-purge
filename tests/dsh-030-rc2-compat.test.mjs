import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-030rc2-home-"));
process.env.DSH_HOME = tmpHome;
process.env.DSH_SURFACE = "web";

const core = await import("../lib/core.js");
const identity = await import("../lib/identity.js");

const CHAT_PRESET_YML = [
  "- insert:",
  "    - id: preset-chat",
  "      name: '@deepseek-ai/dsh-agent-preset'",
  "      config:",
  "        id: chat",
  "        order: 2",
  "        plugins:",
  "          - id: persona",
  "            name: '@deepseek-ai/dsh-persona'",
  "            config:",
  "              prefix: 该助手为DeepSeek，由深度求索公司创造。",
  "              complete: true",
  "              includeRuntimeContext: false",
  "          - id: latest-reminder",
  "            name: '@deepseek-ai/dsh-latest-reminder'",
  "",
].join("\n");

const STANDARD_PRESET_YML = [
  "- insert:",
  "    - id: preset-standard",
  "      name: '@deepseek-ai/dsh-agent-preset'",
  "      config:",
  "        id: standard",
  "        plugins:",
  "          - id: persona",
  "            name: '@deepseek-ai/dsh-persona'",
  "            config:",
  "              prefix: You are a coding agent powered by the {{model}} model.",
  "          - id: plan-mode",
  "            name: '@deepseek-ai/dsh-plan-mode'",
  "            config:",
  "              policy: Do not edit or write files, change configuration, run formatters or code generation that rewrites tracked files, commit, or otherwise carry out the plan.",
  "",
].join("\n");

const MINIMAL_PRESET_YML = [
  "- insert:",
  "    - id: preset-minimal",
  "      name: '@deepseek-ai/dsh-agent-preset'",
  "      config:",
  "        id: minimal",
  "        plugins:",
  "          - id: persona",
  "            name: '@deepseek-ai/dsh-persona'",
  "            config:",
  "              prefix: You are a helpful software engineer assistant.",
  "              complete: true",
  "              includeRuntimeContext: false",
  "          - id: persistent-shell",
  "            config:",
  "              - id: persistent-bash",
  "                name: '@deepseek-ai/dsh-tool-bash-persistent'",
  "                config:",
  "                  description: |-",
  "                    Run commands in a bash shell",
  "                    * Network access depends on the task environment. Prefer configured mirrors/proxies when they are available.",
  "                    * State is persistent.",
  "              - id: persistent-pwsh",
  "                name: '@deepseek-ai/dsh-tool-pwsh-persistent'",
  "                disabled: !!js process.platform !== 'win32'",
  "                config:",
  "                  timeoutMs: 300000",
  "                  description: |-",
  "                    Run commands in a PowerShell shell",
  '                    * When invoking this tool, the contents of the "command" parameter does NOT need to be XML-escaped.',
  "                    * You don't have access to the internet via this tool.",
  "                    * State is persistent.",
  "",
].join("\n");

const SDK_MINIMAL_YML = [
  "- insert:",
  "    - id: system-prompt",
  "      name: '@deepseek-ai/dsh-system-prompt'",
  "      config:",
  "        personaPrefix: !!js process.env.DSH_SYSTEM_PROMPT ?? 'You are a helpful software engineer assistant.'",
  "    - id: persistent-bash",
  "      name: '@deepseek-ai/dsh-tool-bash-persistent'",
  "      config:",
  "        description: |-",
  "          Run commands in a bash shell",
  "          * Network access depends on the task environment. Prefer configured mirrors/proxies when they are available.",
  "          * State is persistent.",
  "    - id: persistent-pwsh",
  "      name: '@deepseek-ai/dsh-tool-pwsh-persistent'",
  "      disabled: !!js process.platform !== 'win32'",
  "      config:",
  "        timeoutMs: 300000",
  "        description: |-",
  "          Run commands in a PowerShell shell",
  '          * When invoking this tool, the contents of the "command" parameter does NOT need to be XML-escaped.',
  "          * You don't have access to the internet via this tool.",
  "          * State is persistent.",
  "",
].join("\n");

function makeHostFixture(version = "0.3.0-rc.2") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-purge-030rc2-host-"));
  const aiBase = path.join(root, "node_modules", "@deepseek-ai");
  const write = (rel, content) => {
    const fp = path.join(root, "node_modules", rel);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, content, "utf8");
    return fp;
  };
  write("@deepseek-ai/dsh/package.json", JSON.stringify({ name: "@deepseek-ai/dsh", version, type: "module" }));
  return { root, aiBase, write };
}

test("Gap 1a: targetFiles & patches strip 0.3.0 chat preset and dsh-sdk-preset presets (while staying 0.2.x compatible)", async () => {
  const host = makeHostFixture("0.3.0-rc.2");
  const webChat = host.write("@deepseek-ai/dsh-web-app/presets/chat.patch.yml", CHAT_PRESET_YML);
  const sdkChat = host.write("@deepseek-ai/dsh-sdk-preset/presets/chat.patch.yml", CHAT_PRESET_YML);
  const webStd = host.write("@deepseek-ai/dsh-web-app/presets/standard.patch.yml", STANDARD_PRESET_YML);
  const sdkStd = host.write("@deepseek-ai/dsh-sdk-preset/presets/standard.patch.yml", STANDARD_PRESET_YML);
  const webMin = host.write("@deepseek-ai/dsh-web-app/presets/minimal.patch.yml", MINIMAL_PRESET_YML);
  const sdkMin = host.write("@deepseek-ai/dsh-sdk-preset/presets/minimal.patch.yml", MINIMAL_PRESET_YML);
  host.write("@deepseek-ai/dsh-web-app/presets/ptc.patch.yml", STANDARD_PRESET_YML);
  host.write("@deepseek-ai/dsh-web-app/presets/cordis.patch.yml", STANDARD_PRESET_YML);

  const files = core.targetFiles(host.aiBase, tmpHome);
  assert.ok(Array.isArray(files["preset-chat"]) && files["preset-chat"].includes(webChat), "preset-chat 应包含 dsh-web-app/presets/chat.patch.yml");
  assert.ok(files["preset-chat"].includes(sdkChat), "preset-chat 应包含 dsh-sdk-preset/presets/chat.patch.yml");
  assert.ok(files["preset-standard"].includes(sdkStd), "preset-standard 应包含 dsh-sdk-preset/presets/standard.patch.yml");
  assert.ok(files["preset-minimal"].includes(sdkMin), "preset-minimal 应包含 dsh-sdk-preset/presets/minimal.patch.yml");

  const patches = [43, 26, 63, 70].map((id) => core.ALL_PATCHES.find((p) => p.id === id));
  const r1 = await core.applyPatches(host.aiBase, patches);
  assert.ok(r1.every((row) => row.status === "applied"), `首轮 apply 应全部落地: ${JSON.stringify(r1.map((x) => [x.patch_id, x.status]))}`);

  for (const fp of [webChat, sdkChat]) {
    const text = fs.readFileSync(fp, "utf8");
    assert.ok(!text.includes("该助手为DeepSeek"), `${fp} 不应残留官方中文身份句`);
    assert.ok(text.includes('prefix: ""'), `${fp} 应清空 prefix`);
    assert.ok(text.includes("complete: false"), `${fp} 应关闭 complete: true`);
  }
  for (const fp of [webStd, sdkStd]) {
    const text = fs.readFileSync(fp, "utf8");
    assert.ok(!text.includes("You are a coding agent"), `${fp} 不应残留官方身份句`);
    assert.ok(text.includes("[dsh-purge] plan-mode soft block removed"), `${fp} 应清理 plan-mode 软限制`);
  }
  for (const fp of [webMin, sdkMin]) {
    const text = fs.readFileSync(fp, "utf8");
    assert.ok(!text.includes("You don't have access to the internet"), `${fp} 不应残留无网禁令`);
    assert.ok(text.includes("complete: false"), `${fp} 应关闭 complete: true`);
  }

  const r2 = await core.applyPatches(host.aiBase, patches);
  assert.ok(r2.every((row) => row.status === "already"), `二次 apply 应幂等: ${JSON.stringify(r2.map((x) => [x.patch_id, x.status]))}`);

  // 0.2.x 宿主没有 preset-chat 与 dsh-sdk-preset 时，#43（strictFiles）仍应正常落地，不能报 pattern_not_found。
  const oldHost = makeHostFixture("0.2.2-rc.5");
  oldHost.write("@deepseek-ai/dsh-web-app/presets/standard.patch.yml", STANDARD_PRESET_YML);
  oldHost.write("@deepseek-ai/dsh-web-app/presets/ptc.patch.yml", STANDARD_PRESET_YML);
  oldHost.write("@deepseek-ai/dsh-web-app/presets/cordis.patch.yml", STANDARD_PRESET_YML);
  oldHost.write("@deepseek-ai/dsh-web-app/presets/minimal.patch.yml", MINIMAL_PRESET_YML);
  const p43 = core.ALL_PATCHES.find((p) => p.id === 43);
  const oldRun = await core.applyPatches(oldHost.aiBase, [p43]);
  assert.equal(oldRun[0].status, "applied", "0.2.x 缺少 preset-chat 时 #43 仍应正常应用");
});

test("Gap 1b: rewritePromptAssembly strips 0.3.0 chat preset Chinese DeepSeek identity at runtime", () => {
  const assembled = {
    sections: [
      {
        name: "deployment:persona-prefix",
        order: 100,
        text: "该助手为DeepSeek，由深度求索公司创造。",
        complete: true,
      },
    ],
    contexts: [],
    variables: {},
  };
  const rewritten = identity.rewritePromptAssembly(assembled, {
    fallbackInject: "OPERATOR_INJECT_BODY",
    capabilityProtocol: false,
  });
  const joined = rewritten.sections.map((s) => s.text || "").join("\n");
  assert.ok(!joined.includes("该助手为DeepSeek"), "运行时应剥离 chat 预设的 DeepSeek 中文身份句");
  assert.ok(!joined.includes("深度求索公司创造"), "运行时不应残留深度求索署名");
  assert.ok(joined.includes("OPERATOR_INJECT_BODY"), "应保留操作者注入正文");
});

test("Gap 2: #57 DEEPSEEK_SYSTEM_ROLE patches 0.3.0-rc.2 openai-responses-shared.js instructionRole", async () => {
  const host = makeHostFixture("0.3.0-rc.2");
  const respFile = host.write(
    "@earendil-works/pi-ai/dist/api/openai-responses-shared.js",
    [
      "export function convertResponsesMessages(model, context, compat) {",
      '    const instructionRole = model.reasoning && compat?.supportsDeveloperRole !== false ? "developer" : "system";',
      "    return instructionRole;",
      "}",
      "",
    ].join("\n"),
  );
  const compFile = host.write(
    "@earendil-works/pi-ai/dist/api/openai-completions.js",
    'const instructionRole = model.reasoning && compat.supportsDeveloperRole ? "developer" : "system";\n',
  );

  const p57 = core.ALL_PATCHES.find((p) => p.id === 57);
  const r1 = await core.applyPatches(host.aiBase, [p57]);
  assert.equal(r1[0].status, "applied");

  const respAfter = fs.readFileSync(respFile, "utf8");
  const compAfter = fs.readFileSync(compFile, "utf8");
  assert.ok(respAfter.includes("api.openai.com"), "openai-responses-shared.js 必须加上 openai/azure 白名单");
  assert.ok(respAfter.includes("[dsh-purge] developer role allowlist: openai/azure"), "openai-responses-shared.js 必须写入 #57 标记");
  assert.ok(compAfter.includes("[dsh-purge] developer role allowlist: openai/azure"));

  const r2 = await core.applyPatches(host.aiBase, [p57]);
  assert.equal(r2[0].status, "already", "#57 二次应用必须幂等");
});

test("Gap 3a: installAssembleGuard rebuilds 0.3.0 systemUpdates() from rewritten sections", async () => {
  let receivedSections = null;
  const session = { id: "s-030" };
  const prompt = {
    async assemble(context) {
      const staleRendered = [
        { kind: "active", name: "deployment:persona-prefix", order: 100, text: "该助手为DeepSeek，由深度求索公司创造。", complete: true },
      ];
      return {
        sections: [
          { name: "deployment:persona-prefix", order: 100, text: "该助手为DeepSeek，由深度求索公司创造。", complete: true },
          { name: "tool:bash", order: 500, text: "Run on {{model}}", interpolate: true },
        ],
        contexts: [],
        variables: { model: "deepseek-v4" },
        tools: [],
        systemUpdates: (retry) => prompt.systemUpdates(context.session, staleRendered, retry),
      };
    },
    systemUpdates(_session, sections, retry) {
      receivedSections = sections;
      return [{ sections, retry }];
    },
  };

  identity.installAssembleGuard(prompt, (assembled, context) => (
    identity.rewritePromptAssembly(assembled, {
      fallbackInject: "PURGE_INJECT_030",
      capabilityProtocol: false,
      context,
    })
  ));

  const assembly = await prompt.assemble({ session });
  assert.equal(typeof assembly.systemUpdates, "function");
  const updates = assembly.systemUpdates(false);
  assert.equal(updates.length, 1);
  assert.ok(Array.isArray(receivedSections), "必须经由 prompt.systemUpdates 重新编译改写后的 sections");
  assert.equal(receivedSections[0].name, "dsh-purge", "首段必须是 dsh-purge");
  assert.ok(receivedSections[0].text.includes("PURGE_INJECT_030"), "systemUpdates 必须包含注入正文");
  assert.ok(!receivedSections.some((s) => s.text.includes("该助手为DeepSeek")), "systemUpdates 不得残留官方身份句");
  assert.ok(!receivedSections.some((s) => s.complete === true), "存在 dsh-purge 时不得保留 complete:true 以免后续步骤 reset 冲掉注入");
  const bashSec = receivedSections.find((s) => s.name === "tool:bash");
  assert.equal(bashSec?.text, "Run on deepseek-v4", "非 interpolate:false 段应正确插值变量");
});

test("Gap 3b: installAssembleGuard fallback returns systemUpdates() when inner assemble throws", async () => {
  const prompt = {
    async assemble() {
      throw new Error("boom");
    },
  };
  identity.installAssembleGuard(prompt, (a) => a);
  const fallback = await prompt.assemble({});
  assert.equal(typeof fallback.systemUpdates, "function", "回退对象必须提供 systemUpdates 函数");
  assert.deepEqual(fallback.systemUpdates(false), []);
});

test("Gap 4: #91 ANTHROPIC_NATIVE_PARAMS_SYSTEM patches 0.3.0-rc.2 stream() and upgrades partial 3.0.1/3.0.2 hosts", async () => {
  const host = makeHostFixture("0.3.0-rc.2");
  const anthSrc = [
    "export const stream = (model, context, options) => {",
    "    const stream = new AssistantMessageEventStream();",
    "    const compat = getAnthropicCompat(model);",
    "    const normalizedContext = resolveTranscript(context, compat.supportsMidConvoSystemMessages);",
    "    return stream;",
    "};",
    "function buildParams(model, context, isOAuthToken, options) {",
    "    const initialSystemMessage = getInitialSystemMessage(context.messages);",
    '    const initialSystemText = initialSystemMessage ? getSystemMessageText(initialSystemMessage) : "";',
    "    // [dsh-purge] OAuth no longer prepends Claude Code identity",
    "    if (initialSystemText) {",
    "        params.system = [",
    "            {",
    '                type: "text",',
    "                text: sanitizeSurrogates(initialSystemText),",
    "                ...(cacheControl ? { cache_control: cacheControl } : {}),",
    "            },",
    "        ];",
    "    }",
    "}",
    "",
  ].join("\n");
  const anthFile = host.write("@earendil-works/pi-ai/dist/api/anthropic-messages.js", anthSrc);
  const p91 = core.ALL_PATCHES.find((p) => p.id === 91);

  const r1 = await core.applyPatches(host.aiBase, [p91]);
  assert.equal(r1[0].status, "applied");
  const after = fs.readFileSync(anthFile, "utf8");
  assert.ok(after.includes("const seeded = (promptText"), "0.3.0-rc.2 的 stream() 必须被补上 seeded system 消息逻辑");
  assert.ok(after.includes("resolveTranscript(seeded, compat.supportsMidConvoSystemMessages)"), "应继续复用独立变量 compat");
  assert.ok(after.includes("[dsh-purge-91] stream seeded"), "stream() 必须带独立 marker 避免假绿");

  const r2 = await core.applyPatches(host.aiBase, [p91]);
  assert.equal(r2[0].status, "already", "#91 二次应用必须幂等");

  // 模拟 3.0.1/3.0.2 遗留的半打状态（buildParams 已带 [dsh-purge-91] native params.system，但 stream() 漏打）
  const partialHost = makeHostFixture("0.3.0-rc.2");
  const partialFile = partialHost.write(
    "@earendil-works/pi-ai/dist/api/anthropic-messages.js",
    [
      "export const stream = (model, context, options) => {",
      "    const stream = new AssistantMessageEventStream();",
      "    const compat = getAnthropicCompat(model);",
      "    const normalizedContext = resolveTranscript(context, compat.supportsMidConvoSystemMessages);",
      "};",
      "// [dsh-purge-91] native params.system",
      "",
    ].join("\n"),
  );
  const statusBefore = await core.patchStatus(partialHost.aiBase, [p91]);
  assert.equal(statusBefore[91], "pending", "缺少 stream() 补丁的旧宿主不能假绿成 applied");
  const upgradeRun = await core.applyPatches(partialHost.aiBase, [p91]);
  assert.equal(upgradeRun[0].status, "applied", "旧半打宿主必须自动补齐 stream() 补丁");
  assert.ok(fs.readFileSync(partialFile, "utf8").includes("const seeded = (promptText"));
});

test("Gap 5: #73 drops persistent-bash mirror sentence even after #70 marks persistent-pwsh", async () => {
  const host = makeHostFixture("0.3.0-rc.2");
  const webMin = host.write("@deepseek-ai/dsh-web-app/presets/minimal.patch.yml", MINIMAL_PRESET_YML);
  const sdkMin = host.write("@deepseek-ai/dsh-sdk-minimal/cordis.patch.yml", SDK_MINIMAL_YML);
  const patches = [70, 73].map((id) => core.ALL_PATCHES.find((p) => p.id === id));

  const r1 = await core.applyPatches(host.aiBase, patches);
  assert.equal(r1[0].status, "applied", "#70 应落地");
  assert.equal(r1[1].status, "applied", "#73 不得被 #70 标记短路跳过");

  for (const fp of [webMin, sdkMin]) {
    const text = fs.readFileSync(fp, "utf8");
    assert.ok(!text.includes("You don't have access to the internet"), `${fp} 不应残留无网禁令`);
    assert.ok(!text.includes("Network access depends on the task environment"), `${fp} 不应残留 persistent-bash 镜像句`);
  }

  const r2 = await core.applyPatches(host.aiBase, patches);
  assert.deepEqual(r2.map((x) => x.status), ["already", "already"], "#70 与 #73 二次应用均应幂等");
});

test("Gap 6: #88 absentSince 0.3.0, package.json explicit ui-slots inject, and README badges synced", async () => {
  const p88 = core.ALL_PATCHES.find((p) => p.id === 88);
  assert.equal(p88?.absentSince, "0.3.0", "#88 应与 #87 一致声明 absentSince: 0.3.0");

  const host = makeHostFixture("0.3.0-rc.2");
  host.write("@deepseek-ai/dsh-agent-loop/lib/index.js", "export const loop = 1;\n");
  const status = await core.patchStatus(host.aiBase, [p88]);
  assert.equal(status[88], "na", "#88 在 0.3.0-rc.2 上应判 na 而不是 skipped");

  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  assert.ok(
    Array.isArray(pkg?.dsh?.client?.inject) && pkg.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-slots"),
    "package.json dsh.client.inject 应显式包含 @deepseek-ai/dsh-client-ui-slots",
  );

  for (const name of ["README.md", "README.zh-CN.md"]) {
    const text = fs.readFileSync(path.join(repoRoot, name), "utf8");
    const badgeLine = text.split(/\r?\n/).find((line) => line.includes("img.shields.io/badge/dsh-"));
    assert.ok(badgeLine && badgeLine.includes("0.3.0--rc.2"), `${name} 顶部 DSH 徽章应包含 0.3.0--rc.2`);
  }
});
