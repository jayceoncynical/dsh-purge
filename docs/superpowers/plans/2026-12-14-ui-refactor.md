# dsh-purge 全站 UI 重构实现计划（方案 A · v2）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 [2026-12-14-ui-refactor-design.md](file:///j:/Harness/dsh-purge/docs/superpowers/specs/2026-12-14-ui-refactor-design.md) 完成 `dsh-purge` 全站 UI 重构，覆盖统一设计系统与双主题高对比度、悬浮窗壳体与清洗 4 子页、演练台 10 页签与全屏模式、全部 5 类模态弹窗焦点闭环，并保持零回归。

**Architecture:** 延续零外部依赖手写 React（`window.__ModuleLoader__`）架构。在 [client.js](file:///j:/Harness/dsh-purge/client.js) 内收敛共享设计 Token、轻量内联 SVG 图标集（`SvgIcon`）、统一焦点闭环弹窗壳（`ModalFrame`）、单行合体顶栏与一键宽度切换、4 个原生按钮二级分段子页（保留状态防切页丢稿）以及容器查询响应式布局；在 [lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js) 内同步实体表面 Token、内置 `RtIcon` 替换全部结构性字符图标、原生 `<button role="tab">` 单行横滑页签栏（含方向键漫游焦点）与嵌入态刷新按钮，最后通过 `npm run build:client` 同步嵌入 [client.js](file:///j:/Harness/dsh-purge/client.js)。

**Tech Stack:** Node.js ESM (`>=22.13.0`), 零依赖手写 React (`require("react")`), 原生 CSS（Container Queries、Scroll-Driven Edge Mask、`:focus-visible`、`color-mix`），`node:test`。

**Spec:** [docs/superpowers/specs/2026-12-14-ui-refactor-design.md](file:///j:/Harness/dsh-purge/docs/superpowers/specs/2026-12-14-ui-refactor-design.md)

## Global Constraints

- 零外部前端依赖与离线运行：不引入图标 npm 包、GSAP 或外部字体 CDN；字体本地优先回退，图标使用内联 SVG，动效使用原生 CSS。
- 严格跟随宿主双主题：`white`（浅色）与 `dusk`（深色）各自满足正文/次级文本/主按钮/危险按钮 `>= 4.5:1`，边框/图标/焦点环 `>= 3:1`。
- 保留 100% 后端 API 契约、`scripts/build-client.mjs` 抽取边界（`const api = (req) => fetch(` 至 `\n    let ui = `）、`clearCountdown()`、`onClick: closeModal`、`URL.revokeObjectURL(url)`、`<progress className="dshp-bar">`、`/dsh-purge/progress`、`.dshp-flow-wire.is-done` 与 `applied / total`（如 `65 / 68`）统计。
- 不主动执行 `git commit` 或 `git push`（由用户确认后决定）。

## Review Focus

1. **切页丢稿**：用户在「提示词」「规则集」或「Skill」编辑中途切回「补丁」再切回来时，已编辑未保存内容不得丢失（需以 `hidden` 保留挂载并保持 `PurgifySection` 共享 `override` 状态）。
2. **浮动窗小尺寸裁切**：Dock 被拖至最小宽度 `380px–519px` 或默认 `620px` 时，8 步流程条、顶栏按钮与演练台宽表不得横向截断或把按钮挤出可视区（容器查询 `@container` + 流程条 8 列/`4×2` 双档）。
3. **弹窗层叠与焦点逃逸**：卸载确认弹窗在 Dock 内部渲染时不得因 `z-index` 低于 Dock 被遮挡，且全部 5 类弹窗打开期间按 `Tab`/`Shift+Tab` 焦点不得穿透到宿主聊天框、关闭后归还触发元素。
4. **演练台非破坏性构建同步**：改动 [lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js) 后必须重新执行 `npm run build:client`，确保 [client.js](file:///j:/Harness/dsh-purge/client.js) 标记区字节一致且 `tests/client-build.test.mjs` 全绿。
5. **非鼠标键盘全链路可达**：清洗 4 子页与演练台 10 页签必须为原生 `<button role="tab">` 并支持 `ArrowLeft`/`ArrowRight`/`Home`/`End`；拖拽调宽必须有顶栏一键宽度档位按钮替代；粘性表头不得遮挡键盘聚焦行。

---

### Task 1: 建立 UI 重构契约测试基线（TDD 红灯）

**Files:**
- Create: `tests/ui-refactor.test.mjs`

**Interfaces:**
- Consumes: `client.js`, `lib/redteam/client.js`
- Produces: 静态结构与 CSS/无障碍契约自动化断言（覆盖 Spec 全部核心条款与 5 项 Review Focus）

- [ ] **Step 1: 编写失败测试 `tests/ui-refactor.test.mjs`**
  - 断言 `client.js` 包含：双主题分离按钮填充 Token（`--dshp-accent-fill`、`--dshp-on-accent`、`--dshp-scrim`）、间距阶梯（`--dshp-sp-1`）、容器查询（`container-type:inline-size` / `@container`）、8 步流程条等分网格（`repeat(8,minmax(0,1fr))`）与窄窗降级（`repeat(4,minmax(0,1fr))`）、`ModalFrame` Portal + 焦点锁定（`Tab` / `focus` 归还）+ 5 类弹窗全部含 `aria-labelledby`、无 `z-index:80` 低于 Dock 的模态、无硬编码 `#999`、内联 SVG 图标函数 `SvgIcon`、清洗 4 二级页签原生 `<button` + `role: "tab"` + `ArrowRight` 漫游焦点 + `hidden` 保态、顶栏一键宽度切换按钮（`aria-pressed`）。
  - 断言 `lib/redteam/client.js` 包含：无 `backdrop-filter:blur(12px)` 毛玻璃卡片、无裸 `outline:none`（若出现仅限配对 `:focus-visible` 的组件且输入框禁止裸 `outline:none`）、单行横滑 `.rt-tabs`（`flex-wrap:nowrap` + `overflow-x:auto`）、`scroll-padding-top`、原生 `<button` + `role: 'tab'` + `ArrowRight` 键盘漫游 + `scrollIntoView`、嵌入态恢复刷新按钮、内联 `RtIcon` 且 UI 渲染中清除结构性 `⚠️`/`⚠`/`▾`/`▸`/`▲`/`▼`/`▶` 字符。
- [ ] **Step 2: 运行 `node --test tests/ui-refactor.test.mjs` 确认红灯**
  - Expected: FAIL（旧代码尚未重构）。

---

### Task 2: 统一设计系统 CSS、内联 SVG 图标与 `ModalFrame` 焦点闭环（[client.js](file:///j:/Harness/dsh-purge/client.js)）

**Files:**
- Modify: `client.js`（`PURGE_CSS`、中英文补充词条、`SvgIcon`、`ModalFrame`、`noticeNode`、`RestartAsk`、`WelcomeNotice`、`AuthGate`、`EnvAdaptSendGate`、卸载确认弹窗）

**Interfaces:**
- Produces:
  - `SvgIcon({ name, size = 14, className, label })`：统一 `1.75px` 描边内联 SVG，支持 `chevronDown / chevronRight / lock / expand / refresh / close / alert / check / width / shield / menu`；无 `label` 时固定 `aria-hidden="true"`。
  - `ModalFrame({ titleId, onClose, dismissible = true, zTier = "modal", maxWidth = 440, theme, children })`：统一 Portal 至 `document.body`、分主题 `--dshp-scrim`、打开记录并移入焦点、拦截 `Tab`/`Shift+Tab` 锁焦点、可取消型响应 `Esc` 与遮罩点击、卸载归还焦点。
  - `handleTabListKeyDown(e, ids, current, onSelect)`：支持 `ArrowLeft`/`ArrowRight`/`Home`/`End` 切换并聚焦目标原生 Tab 按钮。

- [ ] **Step 1: 补充中英文词条（顶栏宽度切换、版本弹层、白名单折叠、双线索状态说明）**
- [ ] **Step 2: 重写 `PURGE_CSS`**
  - 落实 3 级实体表面、双主题对比度达标色表（含 `--dshp-accent-fill` / `--dshp-on-accent` / `--dshp-danger-fill` / `--dshp-scrim`）、4/8px 间距阶梯、圆角、Z-Index 阶梯、6 态交互矩阵、容器查询 `@container dshp`、8 步 `ApplyFlow` 三档防裁切布局、隐形化拖拽热区与收敛宿主入口按钮。
- [ ] **Step 3: 实现 `SvgIcon`、`ModalFrame`、`handleTabListKeyDown` 与语义化 `noticeNode`**
- [ ] **Step 4: 将 `RestartAsk`、卸载确认、`WelcomeNotice`、`AuthGate`、`EnvAdaptSendGate` 统一迁移至 `ModalFrame`**
  - 清除所有硬编码 `#999` 样式，补全全部 5 类弹窗 `aria-labelledby`，保留所有倒计时与滚动阅读锁逻辑。
- [ ] **Step 5: 运行语法检查 `npm run check:syntax` 与 `node --test tests/apply-progress.test.mjs`**
  - Expected: PASS。

---

### Task 3: 悬浮窗壳体与「清洗」4 二级子页重构（[client.js](file:///j:/Harness/dsh-purge/client.js)）

**Files:**
- Modify: `client.js`（`ApplyFlow`、`PatchGroups`、`HooksDenySection`、`PurgifySection`、`RulesSection`、`SkillsSection`、`SettingsRoot`、`PurgeDock`）

**Interfaces:**
- Consumes: Task 2 的 `SvgIcon`、`ModalFrame`、`handleTabListKeyDown`、`PURGE_CSS`
- Produces:
  - `PurgeDock` 单行合体顶栏（含一级分段、清洗版本胶囊、演练全面浏览、一键宽度切换 `620px <-> 920px`、收起）与状态联动 props 传递给 `SettingsRoot`。
  - `SettingsRoot({ t, versionOpen, onCloseVersion, onCleanMeta })`：4 个原生按钮二级子页（`补丁` / `提示词` / `规则集` / `Skill`），以 `hidden` 保态，按 `skillUiAllowed` 控制 Skill 页签可见性。

- [ ] **Step 1: 升级 `ApplyFlow`、`PatchGroups`、`HooksDenySection`**
  - `ApplyFlow` 使用紧凑 8 列等分网格（保留 `.dshp-flow-wire.is-done` 与 `.dshp-flow-wire.is-run > i` 契约）；`PatchGroups` 使用 `SvgIcon({ name: "chevronRight" })` 旋转指示；`HooksDenySection` 收拢为紧凑底部开关条。
- [ ] **Step 2: 改造 `PurgifySection` 支持 `activeSubTab` (`"patch" | "prompt"`) 与外部触发版本弹层**
  - 「补丁」面板顶部合并紧凑状态带（`applied / total`、`shim` 双线索胶囊、备份状态）+ 置顶「应用 / 还原 / 卸载」操作条；版本与通道切换收进紧凑弹层（`Esc` 与点外部关闭）。
  - 「提示词」面板顶置保存/恢复默认工具条 + 铺满高度编辑器 + 底部可折叠「自己的服务器」白名单区；保存失败保留全部输入。
- [ ] **Step 3: 改造 `RulesSection` 与 `SkillsSection`**
  - `RulesSection` 采用 `@container dshp (min-width: 680px)` 左右分栏 / 窄窗紧凑提示，顶部单行策略条，底部本地规则区；新建/保存失败不清空输入。
  - `SkillsSection` 将「导入压缩包」「导入文件夹」上提至顶部工具条；列表与编辑器采用同款容器查询响应式分栏。
- [ ] **Step 4: 重构 `SettingsRoot` 与 `PurgeDock`**
  - `PurgeDock` 实现单行合体顶栏 + 一键宽度档位按钮（`620px <-> 920px`，自动 clamp 至视口，`aria-pressed`）+ 隐形拖拽柄；`SettingsRoot` 承载 4 二级页签与 `hidden` 面板保态。
- [ ] **Step 5: 运行 `npm run check:syntax && node --test tests/apply-progress.test.mjs`**
  - Expected: PASS。

---

### Task 4: 「演练台」控制台同步重构（[lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js)）

**Files:**
- Modify: `lib/redteam/client.js`

**Interfaces:**
- Consumes: 宿主主题变量与 `.dshp-dock` 共享表面 Token
- Produces:
  - 统一实体表面与语义色 CSS（单行横滑 `.rt-tabs`、容器查询、`scroll-padding-top`、弹性表格滚动包裹、全量 `:focus-visible`）
  - `RtIcon({ name, size = 13, className, label })` 轻量内联 SVG 图标集（替换全文件结构性 `⚠️`/`⚠`/`▾`/`▸`/`▲`/`▼`/`▶`）
  - 改造后的 `Panel` 与 `VersionBar`（嵌入态单行顶栏 + 恢复刷新按钮 + 原生 `<button role="tab">` 方向键漫游 + 原子未读提示 + 焦点闭环弹窗）

- [ ] **Step 1: 重写 `lib/redteam/client.js` 的 `CSS`**
  - 去除 `.rt-card` 的 `48%` 毛玻璃、统一 `color-mix` 语义色、清除所有输入框裸 `outline: none`、加 `container-type: inline-size`、为 `.rt-table` / `.rt-pane` 加 `scroll-padding-top`、将 `.rt-tabs` 改为单行横滑（`flex-wrap: nowrap; overflow-x: auto; scroll-snap-type: inline proximity;` + `@property` 滚动边缘渐隐与渐进降级）、收敛 `.rt-foot`、统一 `.rt-modal` 至 `z-index: 10100` 与 `--dshp-scrim`。
- [ ] **Step 2: 新增 `RtIcon` 并全量替换渲染中的结构性字符图标（`⚠️`/`⚠`/`▾`/`▸`/`▲`/`▼`/`▶`）**
- [ ] **Step 3: 重构 `Panel` 顶栏、10 页签与 `VersionBar` 模态**
  - 嵌入态顶栏单行显示 `靶标选择器` + **恢复「刷新」按钮** + 轻量关键统计胶囊（`white-space: nowrap`）；
  - 10 页签改为原生 `<button type="button" role="tab">`，加入 `ArrowLeft`/`ArrowRight`/`Home`/`End` 键盘漫游、`scrollIntoView({ block: 'nearest', inline: 'nearest' })`、按钮合并未读可读名与单一原子化 `role="status" aria-atomic="true"`；
  - `VersionBar` 弹窗补齐 `role="dialog" aria-modal="true" aria-labelledby`、Focus Trap、焦点归还与 `Esc` 关闭，保留 `clearCountdown()` 与 `onClick: closeModal`。
- [ ] **Step 4: 运行 `npm run build:client` 并验证 `npm run check:client && node --test tests/client-build.test.mjs`**
  - Expected: PASS。

---

### Task 5: 全量验证、契约转绿与本机桌面端同步

**Files:**
- Sync target: `C:\Users\19952\.dsh\profiles\desktop\node_modules\dsh-purge\client.js`, `C:\Users\19952\.dsh\profiles\desktop\node_modules\dsh-purge\lib\redteam\client.js`

- [ ] **Step 1: 运行 `npm run build:client` 确保 [client.js](file:///j:/Harness/dsh-purge/client.js) 与 [lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js) 字节级同步**
- [ ] **Step 2: 运行 `npm run check`（含 `check:syntax`、`check:client`、全部 `node --test` 含 `tests/ui-refactor.test.mjs`、`tests/apply-progress.test.mjs`、`tests/client-build.test.mjs`）**
  - Expected: 全部 PASS，0 FAIL。
- [ ] **Step 3: 校验 [client.js](file:///j:/Harness/dsh-purge/client.js) 模块工厂可执行性（沙箱加载检验无 ReferenceError/语法错）与双主题 CSS 完整度**
- [ ] **Step 4: 同步改动至本机 `C:\Users\19952\.dsh\profiles\desktop\node_modules\dsh-purge` 并校验文件哈希一致**
- [ ] **Step 5: 记录架构重构决策至 `memory-service`（打标 `project:dsh-purge`、`project:dsh-purge-jayceoncynical`、`architecture`）**
