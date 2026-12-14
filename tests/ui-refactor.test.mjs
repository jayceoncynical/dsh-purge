import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const clientSrc = fs.readFileSync(new URL("../client.js", import.meta.url), "utf8");
const redteamSrc = fs.readFileSync(new URL("../lib/redteam/client.js", import.meta.url), "utf8");

function stripJsComments(code) {
	return code
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
}

test("client.js 统一设计系统 Token、双主题对比度分离、Z-Index 与容器查询契约", () => {
	const cssStart = clientSrc.indexOf("const PURGE_CSS = `");
	const cssEnd = clientSrc.indexOf("`;", cssStart);
	assert.ok(cssStart >= 0 && cssEnd > cssStart, "应存在 PURGE_CSS 块");
	const css = clientSrc.slice(cssStart, cssEnd);

	for (const token of [
		"--dshp-surf-0",
		"--dshp-surf-1",
		"--dshp-surf-2",
		"--dshp-accent-fill",
		"--dshp-on-accent",
		"--dshp-danger-fill",
		"--dshp-on-danger",
		"--dshp-scrim",
		"--dshp-sp-1",
		"--dshp-sp-4",
	]) {
		assert.ok(css.includes(token), `PURGE_CSS 应定义设计 Token ${token}`);
	}

	assert.doesNotMatch(css, /\.dshp-modal-bg\{[^}]*z-index:\s*80\b/, "卸载等模态弹窗不得保留低于 Dock 的 z-index: 80");
	assert.doesNotMatch(css, /\.dshp-dock-body\s+\.dshp-panel[^}]*backdrop-filter:\s*blur/, "内层面板不得继续套娃 backdrop-filter 磨砂");
	assert.match(css, /container-type:\s*inline-size/, "浮动窗主体应启用 CSS Container Queries");
	assert.match(css, /@container\s+dshp\b/, "清洗布局应按容器宽度响应而非仅靠视口 @media");
	assert.match(css, /repeat\(\s*8\s*,\s*minmax\(\s*0\s*,\s*1fr\s*\)\s*\)/, "8 步流程条在标准宽度下应使用 8 列等分网格防截断");
	assert.match(css, /repeat\(\s*4\s*,\s*minmax\(\s*0\s*,\s*1fr\s*\)\s*\)/, "8 步流程条在极限窄窗下应降级为 4×2 网格");
	assert.doesNotMatch(clientSrc, /var\(--dsw-alias-label-secondary,\s*#999\)/, "不得残留低对比硬编码 #999 兜底色");
});

test("client.js 内联 SVG 图标、统一 ModalFrame 焦点闭环与语义化通知契约", () => {
	assert.match(clientSrc, /function\s+SvgIcon\s*\(/, "应提供零依赖内联 SVG 图标函数 SvgIcon");
	assert.match(clientSrc, /function\s+ModalFrame\s*\(/, "应提供统一弹窗壳组件 ModalFrame");
	assert.match(clientSrc, /aria-labelledby/, "ModalFrame 应绑定 aria-labelledby");
	assert.match(clientSrc, /e\.key\s*===\s*"Escape"/, "ModalFrame 应支持 Escape 关闭");
	assert.match(clientSrc, /e\.key\s*===\s*"Tab"/, "ModalFrame 应实现 Tab/Shift+Tab Focus Trap");
	assert.match(clientSrc, /role:\s*notice\.kind\s*===\s*"error"\s*\?\s*"alert"\s*:\s*"status"/, "noticeNode 应对错误使用 role=alert、状态使用 role=status");

	for (const fnName of ["RestartAsk", "WelcomeNotice", "AuthGate", "EnvAdaptSendGate"]) {
		const idx = clientSrc.indexOf(`function ${fnName}(`);
		assert.ok(idx >= 0, `应存在 ${fnName}`);
		const slice = clientSrc.slice(idx, idx + 8500);
		assert.match(slice, /h\(\s*ModalFrame\b/, `${fnName} 应统一使用 ModalFrame`);
		assert.match(slice, /titleId:/, `${fnName} 应显式传入 titleId 绑定 aria-labelledby`);
	}
	assert.match(clientSrc, /h\(\s*ModalFrame\s*,\s*\{[\s\S]{0,220}dshp-uninstall-title/, "卸载确认弹窗应迁移至 ModalFrame");
});

test("client.js 壳体一键宽度替代、清洗 4 二级页签键盘漫游与保态契约", () => {
	assert.match(clientSrc, /function\s+handleTabListKeyDown\s*\(/, "应提供 Tab 列表键盘漫游辅助函数");
	assert.match(clientSrc, /ArrowRight/, "二级页签应支持 ArrowRight 方向键切换");
	assert.match(clientSrc, /ArrowLeft/, "二级页签应支持 ArrowLeft 方向键切换");
	assert.match(clientSrc, /"aria-pressed":\s*isWide\s*\?\s*"true"\s*:\s*"false"/, "顶栏应提供一键宽度切换按钮（WCAG 2.2 AA 拖拽替代）");

	const settingsIdx = clientSrc.indexOf("function SettingsRoot(");
	assert.ok(settingsIdx >= 0, "应存在 SettingsRoot");
	const settingsSlice = clientSrc.slice(settingsIdx, settingsIdx + 5500);
	assert.match(settingsSlice, /"patch"[\s\S]{0,220}"prompt"[\s\S]{0,220}"rules"[\s\S]{0,220}"skills"/, "SettingsRoot 应定义 4 个清洗二级子页");
	assert.match(settingsSlice, /role:\s*"tablist"/, "清洗二级导航应具备 role=tablist");
	for (const panelId of ["dshp-panel-patch", "dshp-panel-prompt", "dshp-panel-rules", "dshp-panel-skills"]) {
		assert.match(clientSrc, new RegExp(`id:\\s*"${panelId}"[\\s\\S]{0,160}role:\\s*"tabpanel"`), `清洗子页 ${panelId} 应具备 role=tabpanel`);
	}
	assert.match(settingsSlice, /hidden:\s*subTab\s*!==/, "清洗二级面板应通过 hidden 保态防切页丢稿");
});

test("lib/redteam/client.js 实体表面、单行横滑原生 Tab、嵌入刷新按钮与内联 SVG 契约", () => {
	const cssStart = redteamSrc.indexOf("const CSS = `");
	const cssEnd = redteamSrc.indexOf("`", cssStart + 13);
	assert.ok(cssStart >= 0 && cssEnd > cssStart, "应存在演练台 CSS 块");
	const css = redteamSrc.slice(cssStart, cssEnd);

	assert.doesNotMatch(css, /\.rt-card\{[^}]*backdrop-filter:\s*blur/, ".rt-card 不得保留磨砂毛玻璃");
	assert.doesNotMatch(css, /\.rt-input\{[^}]*outline:\s*none/, ".rt-input 不得写裸 outline:none");
	assert.doesNotMatch(css, /\.rt-textarea\{[^}]*outline:\s*none/, ".rt-textarea 不得写裸 outline:none");
	assert.match(css, /\.rt-tabs\{[^}]*flex-wrap:\s*nowrap/, ".rt-tabs 应改为单行不折行");
	assert.match(css, /\.rt-tabs\{[^}]*overflow-x:\s*auto/, ".rt-tabs 应支持横向平滑滚动");
	assert.match(css, /scroll-padding-top:/, "含粘性表头的滚动容器应声明 scroll-padding-top 防遮挡焦点");
	assert.match(css, /container-type:\s*inline-size/, "演练台容器应启用容器查询");

	assert.match(redteamSrc, /function\s+RtIcon\s*\(/, "演练台应内置轻量内联 SVG 图标函数 RtIcon");
	assert.match(redteamSrc, /h\(\s*'button'[\s\S]{0,300}role:\s*'tab'/, "演练台 10 页签应改为原生 <button role=tab>");
	assert.match(redteamSrc, /ArrowRight/, "演练台页签栏应支持左右方向键漫游焦点");
	assert.match(redteamSrc, /scrollIntoView\(\s*\{\s*block:\s*'nearest'\s*,\s*inline:\s*'nearest'\s*\}\s*\)/, "切页时应将选中页签滚入可视区");
	assert.doesNotMatch(redteamSrc, /embedded\s*\?\s*null\s*:\s*h\(\s*'button'[\s\S]{0,120}onClick:\s*refreshAll/, "嵌入态顶栏必须恢复「刷新」按钮");

	const verIdx = redteamSrc.indexOf("function VersionBar(");
	assert.ok(verIdx >= 0);
	const verSlice = redteamSrc.slice(verIdx, verIdx + 6500);
	assert.match(verSlice, /role:\s*'dialog'/, "演练台版本弹窗应具备 role=dialog");
	assert.match(verSlice, /'aria-modal':\s*'true'/, "演练台版本弹窗应具备 aria-modal=true");
	assert.match(verSlice, /'aria-labelledby':/, "演练台版本弹窗应具备 aria-labelledby");

	const codeOnly = stripJsComments(redteamSrc);
	assert.doesNotMatch(codeOnly, /['"`]\s*(?:⚠️|⚠\s|▾|▸|▲|▼|▶)/, "演练台渲染字符串中不应残留结构性 Emoji 或杂散箭头字符");
});

test("client.js 工厂在最小沙箱中可无错加载并注册插件", () => {
	let registered = null;
	const sandbox = {
		window: {
			__ModuleLoader__: {
				load(def) { registered = def; },
			},
			location: { href: "http://127.0.0.1/", hash: "" },
			localStorage: { getItem: () => null, setItem: () => {} },
			addEventListener() {},
			removeEventListener() {},
			matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
		},
		globalThis: {},
		console,
		setTimeout,
		clearTimeout,
		setInterval,
		clearInterval,
		URL,
		fetch: async () => ({ ok: false, json: async () => ({}), text: async () => "" }),
	};
	sandbox.globalThis = sandbox;
	vm.runInNewContext(clientSrc, sandbox, { filename: "client.js" });
	assert.ok(registered && typeof registered.factory === "function", "client.js 应注册 ModuleLoader factory");

	const fakeReact = {
		createElement: (...args) => ({ $$el: args }),
		Fragment: Symbol("Fragment"),
		useState: (v) => [typeof v === "function" ? v() : v, () => {}],
		useEffect: () => {},
		useRef: (v) => ({ current: v }),
		useCallback: (fn) => fn,
		useMemo: (fn) => fn(),
		Component: class Component {},
	};
	const mod = registered.factory((id) => {
		if (id === "react") return fakeReact;
		throw new Error("unexpected require: " + id);
	});
	assert.equal(mod.name, "dsh-purge");
	assert.equal(typeof mod.apply, "function");
});

test("lib/patch-defs.js 全部补丁编号在 client.js 中英文词典均存在说明", () => {
	const patchDefsSrc = fs.readFileSync(new URL("../lib/patch-defs.js", import.meta.url), "utf8");
	const patchIds = [...patchDefsSrc.matchAll(/^\s{2,4}id:\s*(\d+)\s*,/gm)].map((m) => Number(m[1]));
	assert.ok(patchIds.length > 0, "应解析到 patch-defs.js 中的补丁编号");
	const zhStart = clientSrc.indexOf("const zh = {");
	const enStart = clientSrc.indexOf("const en = {");
	const enEnd = clientSrc.indexOf("const PURGE_CSS =", enStart);
	assert.ok(zhStart >= 0 && enStart > zhStart && enEnd > enStart, "应能定位 zh 与 en 词典块");
	const zhBlock = clientSrc.slice(zhStart, enStart);
	const enBlock = clientSrc.slice(enStart, enEnd);
	const zhIds = new Set([...zhBlock.matchAll(/"patch\.(\d+)"\s*:/g)].map((m) => Number(m[1])));
	const enIds = new Set([...enBlock.matchAll(/"patch\.(\d+)"\s*:/g)].map((m) => Number(m[1])));
	const missingZh = patchIds.filter((id) => !zhIds.has(id));
	const missingEn = patchIds.filter((id) => !enIds.has(id));
	assert.deepEqual(missingZh, [], `zh 词典缺少补丁说明: ${missingZh.join(", ")}`);
	assert.deepEqual(missingEn, [], `en 词典缺少补丁说明: ${missingEn.join(", ")}`);
});

test("重启后及手动 app.asar 补丁验证前后端接线契约", () => {
	const indexSrc = fs.readFileSync(new URL("../lib/index.js", import.meta.url), "utf8");
	assert.match(indexSrc, /path:\s*"\/dsh-purge\/verify-asar"/, "lib/index.js 应暴露 /dsh-purge/verify-asar 路由");
	assert.match(indexSrc, /asarVerify\.armPostRestartVerify\(/, "lib/index.js 应在重启前埋入 app.asar 重启后验证意图");
	assert.match(indexSrc, /asarVerify\.resolvePostRestartVerify\(/, "lib/index.js 应在状态与启动期解析重启后验证结果");
	assert.match(indexSrc, /asarVerify\.clearVerifyReport\(/, "lib/index.js 应在还原与卸载时清理旧验证记录");
	assert.match(clientSrc, /function AsarVerifyBanner\(/, "client.js 应提供 AsarVerifyBanner 验证结果横幅");
	assert.match(clientSrc, /\/dsh-purge\/verify-asar/, "client.js 应接入 /dsh-purge/verify-asar 手动复检与关闭接口");
	assert.match(clientSrc, /"btn\.verify"/, "client.js 应提供验证按钮文案");
	assert.match(clientSrc, /dismissibleRef\.current/, "ModalFrame 应通过 ref 读取 dismissible 避免切换时重跑焦点陷阱");
	assert.match(clientSrc, /\[data-autofocus\]:not\(\[disabled\]\)/, "ModalFrame autofocus 应跳过禁用按钮");
});
