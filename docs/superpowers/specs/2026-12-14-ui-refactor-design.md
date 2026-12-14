# dsh-purge 全站 UI 重构设计文档（方案 A · v2）

- 日期：2026-12-14（经 `ui-ux-pro-max` 审计优化）
- 适用文件：[client.js](file:///j:/Harness/dsh-purge/client.js)、[lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js)（经 `npm run build:client` 同步内嵌片段）
- 目标宿主：官方 DeepSeek Harness 桌面端（Electron 44 / Chromium）与 `dsh web`，严格跟随宿主浅色（`white`）/ 深色（`dusk`）主题自适应

---

## 1. 背景与目标

当前 `dsh-purge` 的前端覆盖 **5 大区域、16+ 个视图**，结合界面走查与 `ui-ux-pro-max` 审计，存在以下核心体验、视觉与无障碍缺陷：

1. **三层玻璃套娃发脏**：外层悬浮窗（52% 透底）→ 外层面板（74% 透底 + 边框）→ 内层指标/卡片/列表（再次 74% 透底 + 边框 + 模糊），浅色与深色模式下均易透出宿主背景杂纹、对比度模糊。
2. **顶栏重复、核心操作沉底**：「清洗」页叠了 3 层头部，首屏 1/3 被低频的“正式版/测试版”更新下拉框占满，核心「应用 / 还原 / 卸载」按钮沉在补丁列表下方；「规则集」「Skill」「提示词」「自己的服务器」全拼在一条超长单页里，难以直达。
3. **浮动窗口响应失效与流程条裁切**：源码使用视口 `@media (max-width: 640px)`，在桌面大屏下无法感知浮动 Dock 的实际宽度；默认 620px 宽时 8 步应用流程条横向溢出并裁切第 7、8 步。
4. **演练台样式与交互割裂**：嵌入模式下叠了 4 层头部且隐藏了「刷新」按钮；10 个功能页签用 `<div>` 拼装且窄窗折成 2~3 行、缺少方向键漫游焦点；输入框写死 `outline: none` 且无焦点替代环；固定列宽表格挤压截断；大量硬编码高饱和色块与 `⚠️`/`▾`/`▸`/`▲`/`▼`/`▶` 字符图标在浅/深色及跨平台字体下表现失控。
5. **弹窗三套样式与层级/焦点隐患**：`WelcomeNotice`、`AuthGate`、`EnvAdaptSendGate`、`RestartAsk`、卸载确认混用 3 套 CSS 与 4 套 `z-index`（卸载确认弹窗仅 `z-index: 80`，低于 Dock 的 `10050`）；缺少统一焦点锁定/归还，`WelcomeNotice`/`AuthGate`/`EnvAdaptSendGate` 缺少 `aria-labelledby`，且多处硬编码低对比 `#999`。

### 目标

- 建立**一套全站共享三层设计 Token 与实体表面层级**（定位：`App Shell` + `Minimalism & Swiss Style`，高密度 `8/10`、克制动效 `2/10`、低方差 `3/10`），覆盖壳体、清洗 4 大子页、演练台（嵌入 + 全屏）以及全部 5 类弹窗。
- **信息架构扁平化与容器级响应式**：把清洗拆成 4 个清晰的二级分段页签，核心操作上提，低频版本更新收进紧凑版本弹层；演练台 10 页签改为原生 `<button role="tab">` 单行横滑标签栏并恢复嵌入态刷新按钮；全站基于 **CSS Container Queries** 响应浮动 Dock 真实宽度。
- **双主题 WCAG AA 达标与键盘闭环**：浅色/深色独立满足正文与次级文本 `≥ 4.5:1`、非文本控件/焦点环 `≥ 3:1`；拖拽缩放配一键宽度切换按钮；全部模态弹窗统一焦点闭环与 Z-Index 体系；用统一描边内联 SVG 替换全部结构性 Emoji / Unicode 符号。
- **保持 100% 功能与 API 兼容**：不改动任何后端接口契约、不删减已有功能、不破坏 `scripts/build-client.mjs` 抽取边界与全部自动化测试。

### 非目标与架构取舍

- **零外部依赖与离线运行**：不引入任何外部前端框架、图标 npm 包、GSAP 或 Google Fonts CDN（保持零依赖手写 React + `window.__ModuleLoader__` 架构；字体栈优先调用本机已装开发字体并优雅回退系统字体，图标采用轻量内联 SVG，动效完全使用原生 CSS）。
- **跟随宿主双主题**：不强制锁定单深色模式，而是同步适配宿主 `white`（浅色）与 `dusk`（深色）并各自独立验证对比度。
- 不重构后端业务逻辑或修改红队 SQLite/工具层。

---

## 2. 方案对比与选定结论

| 方案 | 范围与策略 | 选定结论 |
| --- | --- | --- |
| **方案 A（已选定）** | 全站统一设计 Token（颜色/间距/圆角/Z-Index/6 态）+ 壳体与清洗信息架构重构（单行顶栏 + 一键宽度档位 + 紧凑版本弹层 + 4 二级子页 + 容器查询）+ 统一 `ModalFrame` 弹窗体系 + 演练台同步改造（原生按钮单行横滑 Tab + 补齐刷新按钮 + 响应式表格 + 内联 SVG 与语义色统一） | 一次性根治视觉套娃、布局裁切与无障碍短板，使整套插件成为统一的原生桌面工作台 |
| 方案 B（未选） | 仅微调 CSS 颜色与边距，保留单页长滚与多行折行 Tab | 无法解决首屏被占、规则/Skill 滚太远、Dock 响应失效和演练台窄窗折行问题 |

---

## 3. 统一设计系统（Token、图标与状态规范）

### 3.1 颜色与表面层级（告别多层半透明套娃，双主题 WCAG AA 达标）

外层悬浮窗（`.dshp-dock`）采用高不透明度实体表面（浅色 `96%` / 深色 `95%` + 轻度 backdrop-filter 与 crisp `1px` 边框 + 柔和阴影），内部彻底去掉 `74%` / `48%` 磨砂套娃，改为清晰的 **3 级实体表面**。

为解决深色模式下高亮强调色直接配白字对比度不足（如 `#ffffff` 在 `#4fa67d` 上仅 `2.97:1`）的问题，将品牌色拆分为**指示/文本强调色**（`--dshp-accent`）与**实心按钮填充色**（`--dshp-accent-fill` + `--dshp-on-accent`）：

| Token | 浅色（`white`） | 深色（`dusk`） | 用途与对比度基准 |
| --- | --- | --- | --- |
| `--dshp-surf-0` | `var(--dsw-alias-bg-layer-1, #faf9f6)` | `var(--dsw-alias-bg-layer-1, #191b1f)` | 悬浮窗主体与弹窗主表面 |
| `--dshp-surf-1` | `var(--dsw-alias-bg-layer-2, #f3f1ec)` | `var(--dsw-alias-bg-layer-2, #22252b)` | 顶部汇总带、分组表头、次级面板、输入底色 |
| `--dshp-surf-2` | `color-mix(in srgb, var(--dshp-ink) 5%, var(--dshp-surf-0))` | `color-mix(in srgb, var(--dshp-ink) 7%, var(--dshp-surf-0))` | 悬浮态、选中行、代码块底 |
| `--dshp-ink` | `var(--dsw-alias-label-primary, #161614)` | `var(--dsw-alias-label-primary, #f1efe9)` | 主文本（≥ `13:1`） |
| `--dshp-mute` | `var(--dsw-alias-label-secondary, #59554d)` | `var(--dsw-alias-label-secondary, #a1a8b5)` | 次级正文与元信息（在 `surf-1` 上 ≥ `6.3:1`，清除全站硬编码 `#999`） |
| `--dshp-line` | `color-mix(in srgb, var(--dshp-ink) 14%, transparent)` | `color-mix(in srgb, var(--dshp-ink) 16%, transparent)` | 细分割线与控件描边（双主题均清晰可见） |
| `--dshp-accent` | `var(--dsw-alias-brand-primary, #256347)` | `var(--dsw-alias-brand-primary, #52c487)` | 文本强调、选中下划线、焦点环（非文本 ≥ `3:1`，文本 ≥ `6:1`） |
| `--dshp-accent-fill` / `--dshp-on-accent` | `color-mix(in srgb, var(--dsw-alias-brand-primary, #256347) 92%, #0d1f16)` / `#ffffff` | `color-mix(in srgb, var(--dsw-alias-brand-primary, #3a9668) 78%, #0c1411)` / `#ffffff` | 实心主按钮底+字（兼容宿主蓝/绿品牌色，浅/深均确保 ≥ `4.8:1`） |
| `--dshp-ok` / `warn` / `bad` | `#1b6e40` / `#8a560b` / `#b42d2d` | `#52c487` / `#e3b35c` / `#f07171` | 语义状态文本色（浅深色在 `surf-1` 上均 ≥ `4.9:1`） |
| `--dshp-danger-fill` / `--dshp-on-danger` | `#b42d2d` / `#ffffff` | `#b93333` / `#ffffff` | 不可逆危险确认实心按钮（≥ `6.0:1`） |
| `--dshp-scrim` | `rgba(15, 23, 42, 0.42)` | `rgba(0, 0, 0, 0.65)` | 弹窗背景遮罩（按主题实测隔离前景） |

演练台（`.rt-dock` / `.rt-full`）同步复用同一套表面层级与语义色变量，浅/深色软背景统一通过 `color-mix(in srgb, var(--dshp-*) 12%~16%, var(--dshp-surf-0))` 自动派生，不再写死刺眼荧光块。

### 3.2 间距、圆角与 Z-Index 标尺（紧凑工作台 4/8px 韵律）

- **间距阶梯**：`--dshp-sp-1: 4px`、`--dshp-sp-2: 8px`、`--dshp-sp-3: 12px`、`--dshp-sp-4: 16px`、`--dshp-sp-5: 20px`、`--dshp-sp-6: 24px`（禁用随意零散像素如 `7px / 11px / 13px / 18px` 混用）。
- **圆角阶梯**：`--dshp-rad-sm: 6px`（标签/小按钮/行选中）、`--dshp-rad-md: 8px`（常规按钮/输入框/分组容器）、`--dshp-rad-lg: 12px`（浮动窗与模态弹窗）。
- **Z-Index 层级表**（修复旧版 `dshp-modal-bg: 80` 低于 Dock 的层叠错乱）：
  - `10`：面板内 Sticky 表头（`.rt-row.head`）
  - `10040`：宿主右下角启动悬浮钮（`.dshp-launch`）
  - `10050`：主悬浮窗壳体（`.dshp-dock`）
  - `10080`：壳体内弹层（版本/通道选择弹层）
  - `10100`：常规模态弹窗（卸载确认、`RestartAsk`、`WelcomeNotice`、`AuthGate`、演练台版本弹层，全部统一经 Portal 挂入 `document.body`）
  - `10200`：发送阻断级门禁弹窗（`EnvAdaptSendGate`）

### 3.3 排版、数字纪律与结构化内联 SVG 图标

- **字体栈（零外部 CDN，本地优先回退）**：
  - 正文 `--dshp-sans`：`"IBM Plex Sans", "PingFang SC", "Microsoft YaHei UI", "Hiragino Sans GB", "Source Han Sans SC", system-ui, sans-serif`（移除面板内混用的衬线大标题 `.dshp-display` 造成的复古割裂感）；
  - 等宽 `--dshp-mono`：`"JetBrains Mono", "Cascadia Mono", "Sarasa Mono SC", ui-monospace, monospace`（仅用于路径、补丁 ID、版本号、数字计数、代码与提示词编辑器）。
- **字号与标题层级**：
  - 3 级正文阶梯：主标题 `15px / 600`、正文与控件 `13px / 400–500`、辅助与元信息 `12px / 400`；所有计数与进度数字强制 `font-variant-numeric: tabular-nums`。
  - 严格顺序标题层级：面板根 `h2` → 子区块 `h3` → 分组/卡片 `h4`；弹窗内统一 `h2` → `h3`，不跳级。
  - 长文阅读行宽限制：弹窗说明、合规条款与引导正文限制 `max-width: 65ch`，避免宽屏下文字从左拉通到右。
- **结构图标规范（禁用 Emoji / 杂散 Unicode 字符）**：
  - 在 [client.js](file:///j:/Harness/dsh-purge/client.js) 与 [lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js) 中各自内置极简**轻量内联 SVG 图标辅助函数**（统一尺寸 `14px`/`16px`、`viewBox="0 0 16 16"`、`stroke="currentColor"`、`strokeWidth="1.75"`、`strokeLinecap="round"`、`strokeLinejoin="round"`，`fill="none"`），替换全站所有结构性符号（`⚠️`/`⚠`/`▾`/`▸`/`▲`/`▼`/`▶` 等）。
  - 严格按上下文赋予无障碍语义：文字旁装饰图标固定 `aria-hidden="true"`；独立图标按钮必须提供 `aria-label` 并同步暴露 `aria-expanded` / `aria-pressed`。

### 3.4 交互 6 态矩阵、动效与无障碍准则

- **按钮主次与 6 态规范（浅/深色对等可见）**：
  - 主按钮（`.dshp-btn-primary` / `.rt-btn-primary`）：`--dshp-accent-fill` 实心底 + `--dshp-on-accent` 白字；
  - 次按钮（`.dshp-btn-ghost` / `.rt-btn`）：细边框 + `--dshp-surf-1` 实体浅底；
  - 危险按钮：线框红字（还原/删除），仅确认弹窗内的不可逆操作用 `--dshp-danger-fill` 实心红底。
  - 全站交互控件统一覆盖 6 态：`default` → `hover`（轻微底色/边框变深 + `cursor: pointer`）→ `focus-visible`（统一 `2px solid var(--dshp-accent)` + `outline-offset: 2px`，**全站禁止裸 `outline: none`**）→ `active`（仅色度/微压暗反馈，不改变布局尺寸防抖动）→ `disabled`（`opacity: 0.48; cursor: not-allowed` + 原生 `disabled` 属性）→ `loading`（`aria-busy="true"` + 明确忙碌文案）。
- **禁止仅用颜色传达状态**：所有状态胶囊（`shim` 状态、`补丁状态`、严重级别、演练台未读提示、表单校验错误）均采用「文本/图形特征 + 语义色」双线索。
- **粘性区域不遮挡焦点（WCAG 2.2 AA）**：所有含粘性表头或固定顶栏的滚动容器统一声明 `scroll-padding-top: 40px`（按实际表头高度匹配），确保键盘 `Tab` 浏览时焦点行完整可见。
- **动效纪律**：仅对关键交互显式声明过渡属性（`background-color`, `border-color`, `color`, `opacity`, `transform`），时长 `150ms–200ms`，禁用 `transition: all`；完整尊重 `@media (prefers-reduced-motion: reduce)`（关闭过渡、骨架屏扫光与运行脉冲动画）。

---

## 4. 五大区域重构细则

### 4.1 悬浮窗壳体与宿主挂载入口（`PurgeDock` / `PurgeLauncher` / 宿主按钮）

- **单行合体顶栏**：
  - 左侧：品牌名 `dsh-purge` + 一级模式分段控件（`清洗` | `演练台`，未授权时以紧凑 SVG 锁图标 + 简短“未授权”标识提示，不再拉长成超宽文字）；
  - 右侧：
    - 「清洗」态：紧凑版本入口胶囊（如 `v3.0.2` + 内联 SVG 下箭头，有更新时带语义圆点与文本提示，点击展开版本/通道弹层，`aria-expanded` 联动）；
    - 「演练台」态：「全面浏览」按钮（带内联 SVG 展开图标）；
    - **一键宽度切换按钮**（`标准 620px ↔ 宽屏 920px`，带 `aria-pressed` 与提示，作为边缘拖拽缩放的 WCAG 2.2 AA `2.5.7 Dragging Movements` 单点替代，同时方便一键查看演练台宽表与规则集分栏）；
    - 最右固定「收起」按钮。
- **隐形化拖拽柄**：去掉左侧一直发绿的 `10px` 宽实色条与右下角突兀绿三角，改为透明热区 + 右下角克制的极细斜纹抓手（hover/focus 时才淡现）。
- **宿主入口按钮（`.dshp-hbtn` / `.dshp-hero-chip-btn` / `.dshp-launch`）**：收敛描边饱和度，与 DeepSeek Harness 宿主自带按钮高度、圆角和边框密度对齐，补齐 `:focus-visible` 焦点环。

### 4.2 「清洗」工作台重构（4 个二级页签 + 容器级响应式）

在 `.dshp-dock-body` / `.dshp-root` 上声明 `container-type: inline-size; container-name: dshp;`，以 **`@container dshp (...)`** 替代旧版视口 `@media`，真正响应浮动 Dock 的实时宽度（窄 `< 520px` / 标准 `520–679px` / 宽 `>= 680px`）。

顶栏下方提供紧凑二级分段条（原生 `<button type="button" role="tab">`，支持左右方向键漫游焦点）：**`补丁` · `提示词` · `规则集` · `Skill`**（如果 `skillUiAllowed` 为假则自动隐藏 `Skill` 项），附带 `white-space: nowrap` 轻量状态数字（如 `补丁 65/68`）。

1. **「补丁」子页**：
   - **顶部紧凑操作条**（合并原三格大卡片 + 底部按钮）：
     - 左侧一行呈现核心状态：`65 / 68`（`跳过 3`，总分母与列表实际条目一致、进度条只计真正已应用的项）+ `shim` 精简状态胶囊（每项带明确状态文本/图标提示，不靠纯色点）+ `备份状态`；
     - 右侧直接置顶主操作：**实心主按钮「应用」** + 线框次按钮「还原」+ 危险项「卸载」；Dock `< 520px` 时自动优雅折行对齐。
   - **8 步流程条 & 原生 `<progress>` 进度区**：
     - 保持上一轮落地的真实 `/dsh-purge/progress` 细粒度进度、静态完成态（`.dshp-flow-wire.is-done`）与单段运行脉冲；
     - **三档防裁切布局**：`>= 520px` 时改为 8 列等分网格（`grid-template-columns: repeat(8, minmax(0, 1fr))` + 顶部紧贴简短标签），默认 620px 宽下每步约 72px，**8 步完整呈现零截断**；`< 520px` 极限窄窗自动切为紧凑 `4×2` 网格，彻底消灭横向裁切；
     - 进度文字区保持单一原子化 `role="status" aria-live="polite" aria-atomic="true"`。
   - **紧凑补丁分组手风琴**：去掉外层套娃卡片，改为干净列表容器 + 内联 SVG 展开箭头（平滑旋转）+ 补丁表格（列宽自适应、状态胶囊双线索）。
   - **Hooks 拦截行**：收拢为底部的紧凑开关条（标题 + 勾选开关 + 简明说明）。
   - **版本与通道弹层**：由顶栏版本胶囊展开（在独立设置页中作为头部折叠条），保留全部正式版/测试版切换、版本下拉、检测更新与立即更新能力，支持 `Esc` 关闭与点击外部收起。

2. **「提示词」子页**：
   - 顶部工具条（标题 + 保存状态 `role="status"` + 「恢复默认」 + 实心「保存」），主体为铺满可用高度的等宽提示词编辑器。
   - 下方用清晰可折叠区块放置 **「自己的服务器」白名单**（含 IP/主机名输入框与保存名单按钮），默认不挤压主提示词编辑视野。
   - **表单校验与失败保留**：保存/校验失败时保留全部已输入内容（不清空表单），错误以 `role="alert"` + 图标+红字提示，避免聚焦即报错。

3. **「规则集」子页**：
   - 顶部紧凑一行控制条：「工作区基线策略」下拉 + 右侧「还原出厂」。
   - 中部采用**容器查询响应式两栏布局**（`@container dshp (min-width: 680px)` 左右分栏：左规则库列表+底栏新建，右规则编辑器；`< 680px` 自动上下堆叠且未选中时仅展示紧凑提示条而非 320px 大空盒）。
   - 底部独立紧凑区：「当前工作区本地规则（`AGENTS.md` / `CLAUDE.md`）」扫描与勾选列表。

4. **「Skill」子页**：
   - 顶部工具条直接提供「导入压缩包」主按钮 + 「导入文件夹」次按钮 + 提示说明，告别藏在列表最底下的旧入口。
   - 主体采用与「规则集」一致的容器查询响应式列表 + 编辑器布局，清晰展示 `/名称` 与模型调用状态。

### 4.3 「演练台」控制台同步重构（[lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js)）

- **压缩顶栏 & 恢复嵌入态刷新**：
  - 嵌入模式下顶栏精简为紧凑单行：`靶标选择器`（带清晰 `aria-label`）+ **恢复「刷新」按钮**（带内联 SVG 刷新图标）+ 轻量关键统计胶囊（如 `资产 N · 漏洞 M`，`white-space: nowrap`）；
  - 独立/全屏模式保留标题、版本条与「退出全面浏览」。
- **10 页签改原生按钮单行横滑栏**（遵循 Modern Web Guidance `tabs` + WCAG 键盘规范）：
  - 将旧 `<div role="tab">` 全部替换为原生 **`<button type="button" role="tab">`**，支持 **`ArrowLeft` / `ArrowRight` / `Home` / `End` 漫游焦点（Roving TabIndex）**；
  - 单行 `display: flex; flex-wrap: nowrap; overflow-x: auto; scroll-snap-type: inline proximity;` + 隐藏滚动条 + 边缘渐隐提示（`@property` + scroll-driven mask，带渐进降级）；
  - 切换页签时自动调用 `el.scrollIntoView({ block: 'nearest', inline: 'nearest' })` 确保选中页签完整可见；
  - 选中态用 `aria-selected="true"` 驱动伪元素 `border-block-end` 强调色线（不改字重防抖动）；
  - **未读与紧凑徽章语义**：页签未读红点合并进按钮可读名称（如 `漏洞战果（有新内容）`），全栏仅维护单一原子化汇总提示，避免多个未读点互相争抢 live region；所有胶囊强制 `white-space: nowrap; min-width: 0`，仅对长靶标/长标题截断并支持键盘/点击展开披露而非 hover-only `title`。
- **表面、表格、图标与渲染纪律**：
  - 去掉 `.rt-card` 的 `48%` 透底毛玻璃，改用与外层一致的实体表面 `--dshp-surf-1` / `--dshp-surf-0` 与细线描边；
  - 统一严重级别、主被动标签、得分徽章与秘钥块在浅/深色下的 `color-mix` 软底配高对比文字；所有 `⚠️`/`⚠`/`▾`/`▸`/`▲`/`▼`/`▶` 替换为统一描边内联 SVG；
  - 全量移除 `.rt-input`/`.rt-textarea` 的裸 `outline: none`，补齐统一 `:focus-visible` 焦点环；
  - `.rt-table` 外包横向安全滚动容器 + 弹性 `minmax(...)` 列宽 + `scroll-padding-top` 防粘性表头遮挡焦点行；在 `.rt-dock` 上启用容器查询配合窄/宽自适应；
  - 底部状态栏（`.rt-foot`）精简排版与间距，避免折成杂乱两行；保持动态列表稳定唯一 `key`（不滥用 index key 或盲目全量 memo）。

### 4.4 全套 5 类模态弹窗统一（`ModalFrame`）

将 `WelcomeNotice`、`AuthGate`、`EnvAdaptSendGate`、`RestartAsk`、卸载确认（及演练台 `VersionBar` 弹窗）收敛至同一套 `.dshp-modal-mask` / `.dshp-modal-card` 视觉与交互规范：

- **统一 Portal 与 Z-Index**：所有模态弹窗（含卸载确认）均经 `react-dom.createPortal(..., document.body)` 挂载，使用标准 Z-Index（常规 `10100` / 发送门禁 `10200`）与分主题 `--dshp-scrim` 遮罩。
- **统一视觉骨架**：圆角 `12px`、高对比实体表面 `--dshp-surf-0`、清晰 `1px` 边框、统一排版层级（`h2` 标题 `16px / 600` → 正文 `13px / 1.6` 且 `max-width: 65ch` → 双线索警示条 → 底部右对齐操作区：次按钮取消 + 实心主/危险按钮）。
- **完整焦点闭环与无障碍（WCAG 2.2 AA）**：
  - 全部补齐 `role="dialog" aria-modal="true" aria-labelledby="..."`（补全 `WelcomeNotice` / `AuthGate` / `EnvAdaptSendGate` 缺失的 `aria-labelledby`）；
  - 打开时记录触发元素并将焦点移入弹窗内部（标题 `tabIndex=-1` 或首个可交互控件）；
  - 打开期间拦截 `Tab` / `Shift+Tab` 将焦点锁在弹窗内（Focus Trap，防止焦点穿透到宿主聊天框）；
  - 关闭时将焦点归还给原触发控件（若已卸载则回退至 Dock 容器）；
  - 可取消型弹窗支持 `Esc` 关闭（`WelcomeNotice` 等强制确认型保留合规倒计时与滚动阅读锁逻辑，不因误按 `Esc` 绕过）。

---

## 5. 约束核对与验收标准

1. **构建与单测零回归**：
   - `npm run build:client` 重新生成 [client.js](file:///j:/Harness/dsh-purge/client.js) 内嵌演练台片段后，`npm run check:client` 必须通过；
   - `npm run check:syntax`、`npm test`（含 [tests/client-build.test.mjs](file:///j:/Harness/dsh-purge/tests/client-build.test.mjs)、[tests/apply-progress.test.mjs](file:///j:/Harness/dsh-purge/tests/apply-progress.test.mjs)）全部通过。
2. **源码契约保护**：
   - 保留 [lib/redteam/client.js](file:///j:/Harness/dsh-purge/lib/redteam/client.js) 中 `const api = ...` / `let ui = ` 边界、`clearCountdown()`、`onClick: closeModal`、`URL.revokeObjectURL(url)`；
   - 保留 [client.js](file:///j:/Harness/dsh-purge/client.js) 中原生 `<progress className="dshp-bar">`、`/dsh-purge/progress` 轮询与 `.dshp-flow-wire.is-done` 静态连线；
   - 保留补丁总计 `applied / total`（如 `65 / 68`）及分组实际总数显示。
3. **UI/UX 与无障碍专项验收（`ui-ux-pro-max` 清单）**：
   - 双主题对比度：浅色（`white`）与深色（`dusk`）下主文本、次级文本、实心主按钮、危险按钮与语义状态色均 ≥ `4.5:1`，边框/图标/焦点环 ≥ `3:1`；
   - 零结构性 Emoji / 杂散符号图标（全部使用统一描边内联 SVG 且正确设置 `aria-hidden` / `aria-label`）；
   - 键盘闭环：清洗 4 页签与演练台 10 页签均支持 `ArrowLeft`/`ArrowRight`/`Home`/`End`；5 类弹窗均支持焦点移入/锁定/归还；Sticky 表头不遮挡聚焦行；拖拽缩放有顶栏一键宽度切换按钮替代；
   - 容器响应与本机同步：同步至本机 `C:\Users\19952\.dsh\profiles\desktop\node_modules\dsh-purge`，在窄窗（`420px`）、默认窗（`620px`）、宽窗（`920px`）与浅/深双主题下均无重叠、无裁切（含 8 步流程条）、无透底发灰。
