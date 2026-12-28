# 未决事项

仍然未决或需持续关注的事项。每条动手前须重新对照代码核实。

## Worker + Data

- **未验证：R2 故障注入 / 真实运行时**：生产等价的隔离 D1/R2 并发创建；R2 get/put/cleanup 各阶段故障注入。原因：需要 Cloudflare 运行时，本地 SQLite + R2 mock 不构成证明。
- **本机 `dev:admin` DNS rebinding**：`dev:admin` 在本机起一个无鉴权、连着远端 D1/R2 的 worker，普通跨站已由 `Origin` 校验拦截，DNS rebinding 仍未覆盖。

## CI + Release

- **CI 复合动作 / 缓存需真实运行核验**：`deploy-web-snapshot` 复合动作与源图片缓存的并发锁覆盖、过期候选跳过、缓存命中语义只能在真实 GitHub Actions 运行中确认（包括触发一次 `rebuild`，确认 step summary 出现「跳过验证」，且源图缓存命中同一可见图哈希时跳过 save）。
- **`web` 与 `build` 并行优化**：先量真实发布耗时，再决定是否值得引入轮询 job 结论的复杂度。
- **admin dev 改用 `@cloudflare/vite-plugin`**：未开始、未决定；收益是单进程单端口，可删掉本地 CORS 与 `scripts/devAdminRemote.ts`。

## Verification gaps

- **Playwright 无移动端 project**：`config/playwright.config.ts` 默认视口 1440×1600、无 `deviceScaleFactor`、只有 `web` / `admin` 两个 project；移动端只靠个别 spec 内 `setViewportSize`（320 / 390 等），不模拟 DPR 与触屏。
- **web 视觉无暗色与年龄门首帧用例**：web 视觉 spec 都不切 `colorScheme`（配置固定 light），且都预写 `hasConfirmedAge` 跳过年龄门。
- **真实浏览器 / 无障碍实测缺口**：读屏、200% 文字缩放、reduced motion 的完整验收；真机性能实测（DPR 3 iPhone 冷缓存下 LCP 图宽度与字体预加载先后、Chrome 4× CPU 下滚动到底后的 pulse 动画与图层数、无交互会话里搜索 controller/索引拉取及点击关键词的 INP）；真实 GitHub push/rebuild 并发下的最终 Worker revision。
- **WebKit 下 popover 关闭无淡出**（help popover 与桌面 browse popover）：WebKit 不支持 `overlay`，`hidePopover()` 后第一帧即 `display: none`，Chromium 按 `allow-discrete` 正常淡出（相关 WebKit bug [299081](https://bugs.webkit.org/show_bug.cgi?id=299081)）。移动端全屏 browse 面板已由 `browsePopoverClose.ts` 接管关闭；桌面两个小弹层只有 120ms，且桌面 browse 还有 light dismiss 路径，暂不修。
- **Linux 基线与 CI 视觉回归**：目前只有 `-darwin` 基线，CI 不跑 `test:visual`。补 `-linux` 基线并在 CI 运行 `test:visual` 需要 Playwright docker 镜像（保证字体与渲染一致）。

## 仍需 owner 决定 / 操作

- **删除 `source_images.commission_file_name` 回退与运行时 DDL**：源图读取与角色级联删除仍兼容旧 `commission_file_name` 行，worker 运行时 DDL 仍保留（缺迁移 0004 的部分唯一索引）。保留至生产 D1 确认 `SELECT count(*) FROM source_images WHERE commission_id IS NULL` 为 0 且远端 schema 与迁移对齐。
- **R2 孤儿清点脚本首次运行**：离线脚本 `pnpm -C apps/admin-worker run r2:list-orphans`（默认 dry-run，`--delete` 才删；agent 不得运行）。owner 先在 dry-run 结果里挑一个 key 验证，再考虑 `--delete`。
- **平台与安全设置核实**：Cloudflare Access cookie 的 SameSite 与 binding cookie、Access 策略是否覆盖 `/api/admin/*`、Cloudflare API token 是否拆分为 web 与 admin 两个最小权限 token、dispatch token 范围、外部贡献者工作流审批策略、GitHub secret scanning 与 push protection。

## 已关闭的决定（防误回退）

- **未来日期规则**：一律拒绝未来日期，按 UTC+14 比较（见 `docs/admin-worker-reference.md`）。`PATCH /commissions/:id` 是整行替换且同样校验日期；编辑表单的日期字段只在输入、选择或失焦时做同一校验，预填值不预先提示。
- **branch protection**：master 由 ruleset `protect-master` 保护（必须经 PR、必需检查 `Validate & Build`），设置与核验命令见 `docs/ci-deploy-reference.md`。
- **已核实非缺陷**：D1 `batch()` 是事务（失败整体回滚）；`fuse.js` 按需加载（`vendor-search` 分块）是有意设计；`/admin` 与 `/api/admin/*` 的 404 由 `assets.not_found_handling = "404-page"` 保证；作者别名大小写敏感是有意契约。
