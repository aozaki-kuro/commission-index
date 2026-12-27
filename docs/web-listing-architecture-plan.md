# Web 列表架构演进计划（双路由拆分、数据驱动模型与 React 列表接管）

> **状态：** Planned（已完成 `gpt-6.3-astra` High 两轮外审与 `Gemini Carbon` High 独立二审，双方核心路线完全收敛；尚未开始代码实施）
> **范围：** `apps/web`（`crystallize.cc` 静态公开站点），不涉及 `apps/admin` 与 `apps/admin-worker` 接口契约变更

---

## 1. 外审收敛裁决与长期目标

经两轮独立架构审查、源码核验、Brotli 压缩模拟与搜索微基准，本计划确立以下收敛决策：

| 议题                                                                            | 最终裁决                                         | 核心理由                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 拆分 `/timeline/` 独立静态路由（含多语言共 6 入口）                             | **批准（主线 PR 2）**                            | 消除首页双面板 288 个重复 DOM ID、减少约 34% HTML 解析量与一半图片节点、为时间线提供独立首图 LCP 预加载                                                                                                  |
| 建立数据驱动列表模型 + 纯数据搜索/导航状态解耦                                  | **批准（主线 PR 3）**                            | 消除“甜甜圈空洞”双轨税：统一 `CommissionDisplayModel` / `ListingProjection` / `ListingResult`，让搜索与侧栏/移动导航脱离 DOM 抓取和可变 `entry.element` 引用                                             |
| React 接管列表渲染（策略 A：`renderToString` + 外置哈希目录并发 `hydrateRoot`） | **确立为明确目标（PR 4 原型过门禁 → 正式切入）** | `vendor-react`（217 KB）与 `vendor-ui`（155 KB）已为 5 个周边岛加载；统一列表渲染器可彻底删除约千行双轨 `.astro` 模板与命令式 DOM 修补脚本，并为 400–1,000+ 条目与卡片新交互铺平道路                     |
| 原生 DOM 节点跨分组重排（策略 C）                                               | **移出主线 / 否决作为过渡阶段**                  | 两份外审独立证实其为高风险一次性沉没成本：Character 与 Timeline 数据集不对称（Timeline 排除无日期作品；Character 独有空角色 `toBeAnnounced` 与归档容器），且单条作品还伴生 141 个兄弟旧日期锚点 `<span>` |
| 策略 B1（Astro SSR + React `createRoot` 覆盖挂载）                              | **否决**                                         | `createRoot` 首次渲染清空原有 DOM，破坏已有图片节点、元素引用、焦点与滚动几何                                                                                                                            |
| 将 Archived 50 条移出 `/` 首屏 SSR HTML                                         | **暂缓（移入 PR 5B，规模 > 400 条再评）**        | 当前仅省约 6.7 KB Brotli，却会打破 `home-navigation.spec.ts` 已验证的“阻断全部外部脚本仍首帧展开归档深链”契约                                                                                            |
| 单条作品 `content-visibility: auto`                                             | **移入 PR 5A 独立实验**                          | 需在 Chromium + WebKit 实测布局/INP 收益与滚动条稳定性，通过基准才保留                                                                                                                                   |
| 引入 `Uint32Array` BitSet 倒排索引                                              | **否决（当前不引入）**                           | `packages/domain/src/search.ts` 已有倒排索引与缓存，147 条匹配 P50 为 `0.011 ms`（5,880 条仍仅 `0.044 ms`）                                                                                              |

> **演进哲学：** 以 **静态 6 路由（PR 2）** 为随时可独立发布和长期停留的稳定里程碑，以 **纯数据模型（PR 3）** 为共同底座，直通 **React 列表接管（PR 4）**——**全程零一次性中间层代码**，每个 PR 均可独立上线与回退。

---

## 2. 经核实的现状基线与演进拐点

### 2.1 数据与构建产物口径

当前快照下 `apps/web/data/commissionData.ts` 会过滤掉 `Hidden` 作品。**任何把公开作品数写成 148 条的计划或断言都会意外要求泄露 Hidden 数据。**

| 指标                                   |  当前实测值 | 说明                                              |
| -------------------------------------- | ----------: | ------------------------------------------------- |
| 原始 fact-source 作品                  |         148 | 含 1 条 `Hidden`                                  |
| 公开 Active 作品                       |          97 | 5 个角色                                          |
| 公开 Archived 作品                     |          50 | 8 个角色                                          |
| **公开作品总数 & 搜索索引条目**        |     **147** | 必须与过滤后 fact-source 严格一致                 |
| Character / Timeline `<img>` 数量      |   147 / 147 | 同页双份共 294 个 `<img>`                         |
| 单份角色列表元素 / 旧日期锚点 `<span>` | 1,819 / 141 | 卡片并非单个可孤立移动的 DOM 节点                 |
| 同页双面板造成的重复 DOM ID            |     **288** | 主要历史包袱来源                                  |
| 已生成 WebP 变体                       |         441 | `768 / 1080 / 1280` 三档                          |
| `dist/_astro/` 原始 JPG/PNG 泄露数     |           0 | 由 `hidden-source-image-stub` + `getImage()` 保证 |
| 同角色同日额外作品（旧日期锚点去重）   |           6 | 真实存在的边界数据                                |

### 2.2 传输体积模拟（Node `zlib` 内存实测）

| HTML 形态（未计入新增脚本） | 原始字节 |   gzip | Brotli Q5 |
| --------------------------- | -------: | -----: | --------: |
| 当前首页（双面板）          |  691,328 | 82,772 |    54,637 |
| 移除 Timeline 面板          |  453,333 | 59,937 |    52,632 |
| 再移除 Archived 区块        |  368,875 | 51,708 |    45,887 |

- 两套重复模板极易压缩，拆 Timeline 仅省约 2 KB Brotli，但砍掉 **约 34% HTML 解析量、一半图片节点与 288 个重复 ID**；再移出 Archived 仅多省约 **6.7 KB Brotli**。
- 主性能指标聚焦 **DOM 节点数、主线程 HTML 解析耗时、布局/交互延迟（INP）、独立首图 LCP、实际网络请求数**。

### 2.3 未来规模与交互复杂度拐点（线性外推，待实测校准）

| 公开作品数 | 单份列表 HTML | 列表元素数 | 架构判断                                        |
| ---------: | ------------: | ---------: | ----------------------------------------------- |
|        147 |        242 KB |      1,819 | 单份静态 SSR 完全健康                           |
|        400 |     约 657 KB |   约 4,950 | 重新评估移动端布局与交互成本；触发归档/分段评估 |
|      1,000 |    约 1.64 MB |  约 12,370 | 需启用分段渲染、`content-visibility` 或延迟归档 |
|      2,000 |    约 3.29 MB |  约 24,750 | 不应继续无条件维持全量常驻 DOM                  |

- **规模增长 ≠ React 迁移**：1,000 条 React SSR 全量水合与 1,000 条 Astro SSR 具有同量级 DOM；规模问题靠“哪些内容常驻 DOM（PR 5）”解决，**React 解决的是交互复杂度与双轨维护税**（当前每新增一个卡片字段/交互，都要同时改 Astro 模板、`clientLocaleSwitch.ts` 的 5 个 DOM 修补循环、`commissionSearchDomSync.ts` 与 `syncHiddenSectionLinkAvailability.ts`）。

### 2.4 搜索匹配微基准（Node 26，16 种查询 × 10 次重建）

| 条目规模（复用当前真实数据缩放） | 建索引 + Fuse P50 | 匹配 P50 | 匹配 P95 |
| -------------------------------: | ----------------: | -------: | -------: |
|                              147 |           0.21 ms | 0.011 ms |  0.55 ms |
|                            1,470 |           1.55 ms | 0.033 ms |  4.21 ms |
|                            5,880 |           5.55 ms | 0.044 ms | 16.72 ms |

- Node 微基准已证明搜索匹配本身开销极低；实测阶段应优先通过浏览器 trace 验证 DOM 写入、布局重排与动画竞争是否为首要瓶颈，当前不引入 BitSet。

---

## 3. 目标架构与强制契约

### 3.1 分层总图（零中间沉没层）

```text
Generated fact source (filtered: 0 Hidden)
        │
        ▼
Public listing model (shared SSR + client)
  ├── CommissionDisplayModel   (publicId, anchors, raw display fields, safe links, optimized image descriptors)
  ├── ListingProjection        (character / timeline ordered groups & counts, reusing @commission-index/domain)
  └── Search index             (publicId, searchText, suggestions — no fileName)
        │
        ▼
Pure listing derivation (zero DOM reads / zero HTMLElement refs)
  ├── ListingResult            (matchedPublicIds, visibleSectionIds, hiddenArchivedMatchedCount, nav availability)
  └── homeUiStore              (single source of truth for locale, viewMode, archivedVisible, query, availability)
        │
        ├── PR 2 稳定里程碑：Astro 6 静态路由（单份 DOM，真实 <a href> 切换）
        └── PR 4 长期目标：React <CommissionListView />（renderToString SSR + 哈希目录并发 hydrateRoot + 原地视图切换）
```

### 3.2 六静态路由拆分与兼容策略

生成 6 个独立静态入口（每页仅渲染**单份作品面板**，页内 ID 全局唯一）：

- Character 视图（SSR 全部 147 条公开作品，Archived 默认折叠）：`/`, `/zh-tw/`, `/ja/`
- Timeline 视图（SSR 全部**有日期的公开作品**，遵循 `packages/domain/src/timeline.ts` 的日期倒序 + 内部 ID 倒序打破同日平局并排除无日期作品；暂不分页）：`/timeline/`, `/zh-tw/timeline/`, `/ja/timeline/`

强制规则：

1. **独立 LCP 首图与预加载**：
   - 改造 `apps/web/src/lib/home/homePriorityImage.ts`，按双视图真实顺序分别确定第一/第二张公开作品（覆盖首个分组仅 1 条作品的情况）。
   - 每页严格保证 **1 张 `fetchpriority="high"` + `<link rel="preload" as="image">`（与真实 `srcset/sizes` 一致）、第 2 张 `loading="eager"`、其余 `loading="lazy"`**。
2. **旧链接 `/?view=timeline` 向后兼容**：
   - `apps/web/public/_redirects` 不支持 query string 重定向；在角色页最早可执行的内联 `<head>` 脚本中检测 `?view=timeline`，通过 `location.replace()` 导向对应语言的 `/<locale>/timeline/`，仅移除 `view` 参数并保留其余 query（如 `?q=`）与 `#hash`。
   - 新路径优先于冲突的旧参数，严禁重定向循环。
3. **缓存与元数据头（`apps/web/public/_headers`）**：
   - 为 `/timeline/`、`/zh-tw/timeline/`、`/ja/timeline/` 增补 `Cache-Control: no-cache`。
   - 所有内容哈希 JSON 产物配置 `Cache-Control: public, max-age=31536000, immutable`，版本指针配置 `Cache-Control: no-cache`。
   - 虽有 `robots.txt` (`Disallow: /`) 与 `X-Robots-Tag: noindex`，各静态页与客户端切换仍须维护正确的 `canonical`、`og:url`、`<title>` 与多语言链接，且不得将其视作访问控制。
4. **`modulepreload` 关键路径隔离**：
   - `apps/web/server/modulePreload.ts` 遍历静态导入图；关键入口保持纯 TS（仅导入 `homeUiStoreCore.ts`），React、Base UI、Fuse、完整语言包及列表 hydration 控制器只能动态 `import()`，禁止进入首屏 `<link rel="modulepreload">`。

### 3.3 统一路由、历史记录与滚动恢复契约

收口 `viewModeState.ts`、`homeUiStoreCore.ts`、`localeSwitchTrigger.ts`、`SearchSpotlightIsland.tsx`、`MobileNavCapsuleAndMenu.tsx`、`clientLocaleSwitch.ts` 的分散地址读写，统一经 `parseHomeLocation` / `buildHomeLocation` 与单一导航事务处理：

| 用户操作        | History 行为        | 状态与滚动契约                                                                                                                                                                                                   |
| --------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 切换语言        | `pushState`         | 保留当前视图、查询、有效 hash 与滚动位置                                                                                                                                                                         |
| 切换视图        | `pushState`         | 先处理未提交的防抖 `?q=` 防止污染新历史项；行内 Tabs 或共享区仍在视口内时保持当前 `scrollY`（0px 漂移），已深入列表时归位到 `#commission-search` 入口；历史项快照仍写入 `history.state` 供 Back/Forward 精确恢复 |
| 输入搜索        | 防抖 `replaceState` | 保留 `pathname`、其余参数与 `history.state`                                                                                                                                                                      |
| 清空搜索        | 立即 `replaceState` | 取消待执行防抖计时器                                                                                                                                                                                             |
| 仅 `#hash` 变化 | 原生或统一处理      | 保留未提交输入                                                                                                                                                                                                   |
| Back / Forward  | 不新增历史项        | URL 决定语言、视图与已变化的 `?q=`                                                                                                                                                                               |
| BFCache 恢复    | 不重复挂载          | 保留现有监听、不重复埋点、不错误覆盖滚动                                                                                                                                                                         |

补充约束：

- `pushState` 后主动提交统一 store 状态，不依赖浏览器触发 `popstate`；所有异步请求（locale、搜索索引、展示目录）共用递增导航序号，迟到结果作废。
- 跨视图切换时：**作品级 `#hash` 可保留**，角色分组 `#<sectionId>` 与年份 `#timeline-year-YYYY` 不盲目带入另一视图。
- 当 `?q=` 排除了显式 `#hash` 目标时：保留查询并展示明确提示（“目标已被筛选隐藏，清除筛选以查看”），禁止静默丢失目标或跳到错误作品。
- **滚动恢复 5 级优先级**：
  1. 存在且可解析的显式 `#hash`
  2. Back/Forward 历史项快照
  3. 同 `pathname` + `search` 的 reload 快照（含 `view`、`locale`、`query`、`archivedVisible`、`anchorPublicId`、相对视口偏移与绝对 `x/y`）
  4. 首次进入带 `?q=` 时的搜索栏自动定位
  5. 目标视图上次位置或顶部
- 保留 `HomePage.astro` 的 1.5s 显示保险（`home-scroll-restore-failsafe`）与覆盖列表及 Footer 的 `[overflow-anchor:none]`；用户一旦滚轮/触屏/键盘主动滚动，立刻取消迟到的自动滚动恢复。

### 3.4 全量锚点兼容矩阵（7 类格式）与 Hash 状态机

| 锚点格式                         | 必须保留的行为                                                              |
| -------------------------------- | --------------------------------------------------------------------------- |
| `#<sectionId>`                   | 角色分组                                                                    |
| `#title-<sectionId>`             | 角色标题                                                                    |
| `#<sectionId>-<shortHash>`       | 现行作品锚点（含 `/rss.xml` 永久链接，短码可能超过 7 位）                   |
| `#<sectionId>-commission-<uuid>` | 旧版 UUID 链接（角色改名后按 `publicId` 回退）                              |
| `#<sectionId>-YYYYMMDD`          | 旧版日期链接（同角色同日多作品按确定顺序命中第一条，覆盖现存 6 条冲突数据） |
| `#timeline-year-YYYY`            | 时间线年份分组                                                              |
| `#title-timeline-year-YYYY`      | 时间线年份标题                                                              |

- **Hash 清理状态机**：重构 `hashAnchor.ts` 与 `DesktopSidebarNavIsland.tsx`（修复桌面断点判断前就触发清理的隐患），区分 `pending`（禁止清理）、`resolved`（落位校正后恢复越界清理）、`unknown`（确认不存在后清理）、`failed`（保留链接并提供重试）。
- **`scrollSpy.ts` 刷新**：视图切换、归档状态变化、筛选变化后重新获取标题节点引用。

### 3.5 数据产物边界与 Astro 7 图片管线硬约束

按用途分离轻量化公开产物，禁止把全量展示数据塞入 `<astro-island props="...">`：

| 产物                                                   | 内容                                                      | 加载时机                                    |
| ------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------- |
| SSR HTML                                               | 当前路由单视图卡片、标题、图片（无冗余 catalog props）    | 首屏请求                                    |
| 搜索索引（`home-search-entries.<v>.json`）             | `publicId`、搜索词、建议词、归档归属标记（无 `fileName`） | 首次搜索意图或 `?q=`                        |
| 展示目录（`home-display-catalog.<v>.json`，PR 4 引入） | 跨语言无关的精简展示模型（~10–15 KB Brotli，`immutable`） | `client:idle` 或首次视图/语言/归档/投票交互 |

Astro 7 图片管线约束（`astro/dist/assets/internal.js`）：

1. 必须在 Astro 预渲染页面或静态 `.json.ts` endpoint 的图片收集上下文中调用 `getImage()`，禁止在独立 Node 脚本、模块顶层或 `astro:build:done` 中生成图片。
2. 显式提取 `src`、`srcSet.attribute`、`width`、`height` 原始值，避免直接序列化惰性 getter 对象。
3. **所有公开作品（含归档与无日期作品）均须经过 `getImage()` 转换**，配合 `hidden-source-image-stub` 确保零原图泄露。
4. `@data/*`、`sourceImageRegistry`、Node `fs`、`astro:assets` 严禁进入客户端 bundle；保留 `cachedOutsideDev.ts` 与 `assetsPipelineAstro.ts` 开发期失效行为；外链保留 `linkDisplay.ts` 的 HTTP(S) 白名单校验。

### 3.6 React 列表接管（PR 4）硬性设计契约

为避免 hydration 陷阱、图片闪烁与部署漂移，PR 4 必须满足全部硬约束：

1. **零 `<astro-island props>` 双写**：服务端在 `.astro` 中通过 `renderToString(<CommissionListView ... />)` 吐出标准 React SSR HTML，绝不使用 `<CommissionListIsland client:idle entries={all147} />`。
2. **React 19 重复 preload 防护**：实测 React 19.3.1 的 `renderToString` 会为 `fetchPriority="high"` 与 `loading="eager"` 图片额外吐出 `<link rel="preload" as="image">`。必须在服务端包装层验证并避免其与 `BaseLayout.astro` 的 `<head>` 预加载重复或抢占带宽，由 `dist/` 断言强制把关。
3. **确定性首帧快照与零 `suppressHydrationWarning`**：
   - `homeUiStoreCore.ts` 为每条 SSR 路由提供独立不可变初始快照（禁止 `getServerSnapshot()` 永远返回英文 + Character + 归档收起）。
   - 调用 `hydrateRoot` 前一刻，从当前 DOM 采样预水合状态并注入初始水合 props：`initialArchivedVisible`（来自预绘脚本 `dataset.archivedVisibility`）、`initialLoadedPublicIds`（来自 `imageFadeIn.ts` 已标记的 `[data-loaded]`，随后平滑移交并释放 vanilla 监听器）、当前路由 `locale` 与 `viewMode`。
   - `unpublishedInterest` 服务端固定未记录态，水合完成后读取持久化状态；早期点击单独按 `publicId` 去重记录，storage 被禁时降级内存态，analytics 仅发一次。
   - 严禁使用 `suppressHydrationWarning`，严格记录 `onRecoverableError` 与开发期 hydration warning。
4. **精确版本锁（禁止混合版本 hydrate）**：
   - HTML 根节点携带 `data-catalog-version` 与 `data-catalog-schema-version`；客户端**仅请求精确匹配该版本的 `immutable` 目录**，绝不用最新指针的 v2 目录去 hydrate v1 HTML。
   - 若精确版本 404 或断网：跳过 `hydrateRoot`，保持已有 SSR HTML 100% 可读，视图切换 `<a href>` 自然降级为静态路由导航（需要时可提供防循环保护的刷新提示）。
5. **搜索过滤与切视图的图片节点稳定性**：
   - 搜索过滤在已挂载卡片上采用非破坏性隐藏（`.hidden`），避免每次键入卸载/重建 `<img>` 节点。
   - 跨视图切换（Character ↔ Timeline）时不能仅凭跨父节点 `key={publicId}` 假定保留 DOM 节点；须在 `useLayoutEffect` 中检查 `img.complete` 免除重复淡入，并把切视图图片表现与帧时列为独立验收项。
   - **保留 Spotlight 关闭时的 1-rAF 保护**：因 `homeUiStore` 基于 `useSyncExternalStore`，外部 store 变更可能使 Transition 退回阻塞模式，须待真实浏览器帧时证实后才可评估移除。
6. **独立浮层与早期交互解耦**：
   - `ImageCopyrightNotice` 保持独立浮层与 `HomeClientScript.astro` 的同步 `preventDefault()` + 首事件捕获，不绑死在列表水合上。
   - Age Gate 保持首帧静态 shield 与焦点/防穿透约束；侧栏、汉堡与视图切换始终保留真实 `href`（完整支持 `Ctrl/Cmd`/中键新标签页）。

---

## 4. 分阶段实施计划（PR 0 → PR 5）

| 阶段           | 职责                                                                                                                | 可独立上线           |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------- |
| **PR 0**       | 行为基线、生产 `dist/` 硬断言、WebKit/生产服务测试、147/400/1,000 规模 fixture                                      | 是                   |
| **PR 1**       | 统一 URL/历史事务、5 级滚动恢复、Hash 清理状态机                                                                    | 是                   |
| **PR 2**       | 拆分 6 个静态路由（单份列表 SSR，保留 Archived，独立 LCP，旧 `?view=timeline` 兼容）                                | 是（**稳定里程碑**） |
| **PR 3**       | 共享展示模型（`CommissionDisplayModel` / `ListingProjection` / `ListingResult`）+ 纯数据搜索与侧栏可用性 store 解耦 | 是                   |
| **PR 4A**      | React `<CommissionListView />` 最小原型（在 147 / 400 / 1,000 三档上验收水合、LCP、INP 与图片稳定性）               | 实验门禁             |
| **PR 4B**      | React 正式接管列表、上线无刷新站内视图切换、删除全部旧双轨 `.astro` 与命令式 DOM 修补脚本                           | 过门禁后上线         |
| **PR 5A / 5B** | 独立规模实验：`content-visibility: auto`（5A）；超 400 条后的 Archived / 年份延迟加载（5B）                         | 各自独立             |

### 各阶段详细范围

- **PR 0（零行为变更）**：
  - 补齐 7 类锚点、UUID 改名回退、同日 6 条多作品、无日期作品、空分组与 Hidden 隔离 fixture；覆盖 `?q=` 自动定位与 `#hash` 竞争用例。
  - 新增 `dist/` 硬断言校验脚本；补充生产构建产物服务器 + WebKit Playwright 项目；记录压缩体积、DOM 数、首图请求、搜索与切视图帧时基线。
- **PR 1（暂保留双面板）**：
  - 引入 `parseHomeLocation` / `buildHomeLocation` 与统一导航事务，消除 6 处分散地址写入竞争。
  - 落地 5 级滚动恢复快照、递增导航序号防竞态、Hash 4 态状态机。
- **PR 2（消除 288 个重复 ID）**：
  - 生成 6 个静态入口（Character 147 条含折叠 Archived；Timeline 147 条有日期作品）；分别计算双视图独立首图 LCP 与 preload。
  - 更新 `public/_headers`、canonical、多语言切换链接、真实 `<a href>` 视图链接与 `<head>` 旧 `?view=timeline` 重定向脚本；删除双面板重复 ID 查找与旧预绘面板切换脚本。
  - 可按需评估渐进增强 `@view-transition { navigation: auto; }` 改善静态 MPA 切换观感（注意其仍为文档导航，不替代原地状态保留）。
- **PR 3（消除 DOM 数据依赖）**：
  - 抽取统一展示推导与分组投影，消除 `CommissionEntries.astro`、`IllustratorInfo.astro`、`clientLocaleSwitch.ts` 的重复计算。
  - 改造 `commissionSearchIndex.ts` / `commissionSearchModel.ts` 为纯 `publicId` 选择器（清除 `WeakMap` 可变 `entry.element` 写入、移出 Fuse 启动与 analytics 副作用），并把 `visibleSectionIds` / `archivedVisible` 发布到 `homeUiStore`，让侧栏与移动菜单声明式计算 `aria-disabled`。
  - 补齐生产搜索索引 404/断网与 Fuse 失败的可重试恢复，禁止缺失 DOM 属性时误报零结果。
- **PR 4A → PR 4B（统一 React 列表与大扫除）**：
  - **PR 4A 原型工程预算（待 PR 0 实测校准）**：
    - 零新增首屏 React / UI 关键 `<link rel="modulepreload">`；
    - 零 hydration mismatch、零 `onRecoverableError`、零 `suppressHydrationWarning`；
    - LCP 相对 PR 2 同路由静态基线退化 ≤ 5%；
    - 中端移动设备筛选输入至结果绘制 P95 ≤ 100 ms，记录 > 50 ms 主线程长任务、hydration CPU、JS heap、DOM 数与额外下载字节；
    - 归档链接、语言切换、投票、切视图图片稳定性和滚动恢复全部通过。
  - **PR 4B 正式切入并同 PR 清理旧代码**：
    - 上线 `<CommissionListView />`（`CharacterSections` / `TimelineSections` / `CommissionCard` / `ProtectedCommissionImage` / `IllustratorInfo` / `InterestButton` / `ArchivedDisclosure`），支持无刷新原地视图切换与 `?q=` / `scrollY` 保留。
    - 同 PR 删除：`Listing.astro`、`TimelineView.astro`、`CommissionEntries.astro`、`IllustratorInfo.astro`、`ProtectedCommissionImage.astro`、`commissionViewModeDomSync.ts`、`commissionSearchDomSync.ts`、`archivedCharactersToggle.ts`、`unpublishedInterestClient.ts`、`syncHiddenSectionLinkAvailability.ts` 及 `clientLocaleSwitch.ts` 中的 5 个卡片 DOM 修补循环。
- **PR 5A / PR 5B（独立规模实验，不阻塞 PR 0–PR 4）**：
  - **5A（单条 `content-visibility: auto`）**：仅作用于非首屏、非显式目标的单条 `[data-commission-entry][data-defer-layout]`（禁止加在最大 41 条的整个角色组上），按 `1280×525` 列宽 + 断点行高估算 `contain-intrinsic-block-size: auto <est>`，在 Chromium 与 WebKit 上验证收益与焦点/滚动/blur 表现，无明确收益即放弃。
  - **5B（延迟加载归档 / 旧年份）**：待公开作品突破 ~400 条且明确批准变更“阻断全部外部脚本仍首帧展开归档深链”契约后启动；前置要求为导航拆清“目录可访问 / 请求展开 / DOM 已提交可滚动”三态，并提供构建期锚点映射、冷启动高优拉取、失败重试与静态兜底入口。

---

## 5. 自动化验证与验收门禁

### 5.1 标准串行检查（禁止同 checkout 并行跑 pnpm 命令）

```bash
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm -C apps/web exec astro check .
pnpm -C apps/web run build
env VISUAL_OFFLINE=1 pnpm exec playwright test -c config/playwright.config.ts --project web
```

须补充针对 `apps/web/dist` 生产产物的 Playwright + WebKit 验收项目（现有 `config/playwright.config.ts` 仅覆盖 Astro dev server + Chromium，无法代替生产 LightningCSS、资源预加载与 Safari 验证）。

### 5.2 构建产物硬断言（`dist/`）

- 6 个静态 HTML 入口全部存在，每页仅含 1 个作品面板，页内全部 DOM `id` 全局唯一。
- 公开作品集合与过滤后的 fact-source 严格一致（当前快照：角色页 147 条，时间线按有日期集合 147 条；若未来启用 5B 则初始 97 条）。
- 零泄露：`Hidden` 记录、原始 JPG/PNG、内部整数 `id`、原始 manifest、本地路径与仓库标识均不出现在公开产物中。
- 所有引用到的 WebP URL 均有对应实体文件（当前快照 441 个有效变体）。
- 每页仅 1 张 `fetchpriority="high"` 图片，`<link rel="preload" as="image">` 与实际 `srcset/sizes` 一致且无 React 19 产生的重复 preload。
- React、Base UI、Fuse、完整语言包、列表水合模块不进入首屏关键 `<link rel="modulepreload">`。
- HTML 嵌入版本号、搜索索引、展示目录及版本指针严格一致，无全量 catalog 的重复 `<astro-island props>` 序列化。
- `/_astro/*` 与哈希 JSON 为 `immutable`，6 个 HTML 路由与版本指针为 `no-cache`；公开部署 `/admin` 与 `/api/admin/*` 仍返回 `404`。

### 5.3 E2E 必测场景矩阵

| 场景                                               | 验收标准                                                    |
| -------------------------------------------------- | ----------------------------------------------------------- |
| 3 种语言 × 2 种视图                                | 首帧视图、选中态、`<title>`、`canonical`、`og:url` 全部正确 |
| 归档短码 / UUID / 旧日期 / 分组 / 年份锚点         | 冷启动、重复点击、侧栏、移动菜单均精准落位                  |
| 旧 `/?view=timeline`（含语言、`?q=`、`#hash`）     | 无损跳转目标时间线路径，无重定向循环                        |
| 搜索后切换视图与切换语言                           | `?q=`、可见结果、计数、侧栏可用性全程一致                   |
| 快速连续 Back / Forward                            | 无迟到异步覆盖、无重复 history 写入                         |
| Archived 深处 reload                               | 保持既有 `±40px` 落点精度（`home-navigation.spec.ts`）      |
| 页底展开 Archived                                  | 保持既有 `≤2px` 滚动漂移（`home-navigation.spec.ts`）       |
| 目录/索引旧版本 404、新指针、断网                  | 绝不混合版本 hydrate，静态列表可读且支持降级导航或重试      |
| 禁用 `localStorage` / `sessionStorage`             | 年龄确认、Want this 投票、语言切换、滚动恢复均不报错        |
| 接管前早期点击（投票、右键版权、展开归档、切视图） | 每次意图仅执行一次，无丢失、无双发埋点                      |
| 快速滚动与图片加载失败                             | 无永久透明图片、无已加载图片重复淡入                        |
| 搜索 IME、关闭中反向打开、归档自动展开             | 无错帧闪烁、无焦点丢失、无延迟回写污染 URL                  |
| BFCache 返回                                       | 无重复监听器、无重复埋点、无错误滚动覆盖                    |
| WebKit 移动端                                      | 玻璃遮罩、滚动锁、虚拟键盘、菜单交互与滚动恢复正常          |
