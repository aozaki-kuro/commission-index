# .github

CI and release workflows. Workspace, build-script and Cloudflare deploy rules live in the root `AGENTS.md`.

## CI（PR 校验；master 发布）

1. PR/master 并行执行四个校验 job（`Lint` 跑不带缓存的 `pnpm run lint:ci`、`Typecheck & Build`、`Unit Tests`，以及仅 PR 运行的 `Admin UI Tests`），再由轻量聚合 job `Validate & Build` 门禁。`Admin UI Tests` 走 `apps/admin/playwright.ui.config.ts`（API fixture，无生产数据或凭证），在 CI 下单 job 以 `--workers=2` 并行（构建后通过 `vite preview` 托管避免 Vite dev server 争抢 CPU），只安装 headless shell（`playwright install chromium --only-shell`）并按 `@playwright/test` 版本缓存 `~/.cache/ms-playwright`（key 为 `playwright-chromium-shell-${{ runner.os }}-<version>`；`push: master` 在 `Lint` 末尾先用 `lookup-only: true` 查缓存，miss 时预热写入 `master` 供所有新 PR 命中，PR 侧在版本升级未合入前兜底保存；跳过 `apt-get --with-deps`，因 `ubuntu-latest` 已带 Chromium 共享库且 spec 使用内置 Web 字体）。只在 PR 上跑：master push 的合并组合由 lint/typecheck/单测覆盖，省下发布等待
2. 四个并行校验 job 与发布 job 共用 `.github/actions/setup`（`actions/setup-node` + `pnpm/setup@v3`；`node-version-file: false`、`cache: true`、`require-lockfile: true`）；除 `Lint` 与 `rebuild` 外所有 job（含 `web` 与 `admin` 部署）均传入 `save-cache: 'false'`，避免同一 push 下重复写 store cache
3. `Typecheck & Build` 用 `writeOfflineFactSource.ts` 把与视觉测试相同的离线 fixture 写入 `FACT_SOURCE_DIR=generated-fixture`（无生产凭证）；PR 上同一 step 直接带 `FACT_SOURCE_PLACEHOLDER_IMAGES=1` 生成确定性占位 PNG（写入干净检出中不存在的 `apps/web/generated/source-images/`，因为 registry 只从那里 glob；该目录已有其他文件时脚本拒绝写入），供 `check:astro` 与 PR 上的 `astro build` 共用，再执行 admin build。PR 的 `astro build` 后另断言 `apps/web/dist` 不含 HEAD / PR head 的 commit SHA，并断言 fixture 里 Hidden 作品的图片和 publicId 都不出现在产物中（同时要求至少一张公开图已产出，避免空过）
4. master 部署 job（`web` / `admin`）直接依赖 `lint` / `typecheck-build` / `unit-tests`，避免等待 `Validate & Build` 聚合 runner 冷启动（`Validate & Build` 仍并行运行以维持 PR 门禁与 `rebuild.yml` 校验复用）；Web 获得共享环境锁后只导出一次，记录 SHA/revision 与公开图片内容哈希（`WEB_VISIBLE_IMAGES_HASH`）
5. Astro check 与 Wrangler custom build 使用相同快照；当 `validate-code == 'true'` 且上游 `Validate & Build` 尚未复用通过时才在锁内跑 `check:astro`（因 `generatedFactSource.ts` 通过 `fs.readFileSync` 读 JSON、`sourceImageRegistry.ts` 用类型化 `import.meta.glob`，同 SHA 的 `Validate & Build` 已覆盖完全相同的 TS/Astro 输入）。部署前核对当前 master SHA，过期候选跳过。跳过不算失败（job 仍为
   success），但每处跳过（composite 的候选检查与部署前复核、`ci.yml` admin 部署）都必须写 step summary 并发
   `::notice::`，注明候选被哪个 master SHA 取代、未部署任何内容
6. `ci.yml` web job 与 `rebuild.yml` 的候选校验/导出/校验/条件 Astro check/构建部署序列统一放在
   `.github/actions/deploy-web-snapshot` 复合动作中，作为 step 运行在调用方 job 内（composite 而非 reusable
   workflow），因此 job 级 `concurrency` 锁仍覆盖整个 export->deploy 窗口；`rebuild` 无上游 build job，用
   `validate-code: true` 在锁内自校验，`ci.yml` 留默认 `false`。composite 无 `secrets` 上下文，两个 Cloudflare
   secret 通过 `with:` 以 input 传入
7. 实际部署后（`deployed=true`）冒烟检查生产 origin（取自 `apps/web/wrangler.jsonc` 的 route `pattern`，不另写域名）：
   `/admin`、`/admin/aliases`、`/api/admin/bootstrap`、`/api/admin/health` 必须 404，`/build-info.json` 的
   `dataRevision` 必须等于本 run 的 `WEB_BUILD_CACHE_TOKEN`；最多 6 轮、线性退避，单请求 10 s 超时（最坏约 6 分钟，
   期间仍持有发布锁），失败即 job 失败。它排在缓存 save 之后，误报不会阻止缓存写入
8. 每个 job 都设 `timeout-minutes`（`lint` 10、`typecheck-build` 15、`unit-tests` 15、`admin-ui` 15、`build` 5、web 30、rebuild 35、admin 10）：没有上限时卡住的 step 可占发布锁 6 小时；
   web/rebuild 的值按冷缓存全量下载图片留余量
9. Renovate 通过 `helpers:pinGitHubActionDigests` 把第三方 action pin 到 commit digest；不要手改 SHA。已有的
   minor/patch/digest automerge 规则同样覆盖这些 digest 更新

## master 保护（Ruleset `protect-master`）

GitHub 仓库设置（Settings → Rules，id 24860148），不随代码版本化；改动后在此同步。

- 规则：禁删除、禁 non-fast-forward、必须经 PR（所需批准数 0，单人仓库无法自审）、必需检查 `Validate & Build`
  （`strict_required_status_checks_policy: false`，不强制分支基于最新 master）
- bypass：仓库 admin 角色，`pull_request` 模式——只能在 PR 里强合，**不能直接 push master**
- 日常合并：创建非草稿 PR（或解决冲突重新推送）后默认自动启用 squash auto-merge（`pull_request_merge` `method: "squash", auto: true` 或 `gh pr merge <PR> --auto --squash`；若 `Validate & Build` 已绿则直接 squash merge），除非用户明确要求暂缓或提草稿；仓库已开 `allow_auto_merge` 与 `delete_branch_on_merge`。auto-merge 等到 `Validate & Build` 通过才合，合并后的 push 才触发 `web` / `admin` 部署
- 必需检查的 context 必须与 `ci.yml` 中 `build` job 的 `name:` 逐字一致；改名会让 PR 永远停在 "Expected"，
  需同步改 ruleset
- `Web — Snapshot & Deploy` / `Admin — Deploy` 只在 push master 运行（`if: github.event_name == 'push'`），
  不得设为必需检查，否则 PR 永远不可合并
- `GITHUB_TOKEN` 不在 bypass 名单内：新增 workflow 不得直接 push master，须走 PR 或显式加 bypass actor

## CI gotchas

- CI Web 与 rebuild 使用相同 concurrency group `release-web-production`；在锁内导出新数据，避免旧队列项携带
  旧数据快照覆盖新发布。Admin 使用独立的 `release-admin-production`
- required checks / 分支保护不在代码里，工作流文件本身不代表已启用；以下方「master 保护」为准，并用 `gh api repos/{owner}/{repo}/rulesets` 核验
- 内联脚本（`node --input-type=module` / heredoc / `-e`）的裸模块说明符从 cwd 解析；根 `package.json` 不依赖
  workspace 包，因此导入 `@commission-index/*` 的内联脚本必须把 `working-directory` 设到声明了该依赖的包
  （如 `apps/admin-worker`）
- Workflows sharing one `actions/cache` key must not run concurrently from the same push and each save —
  release workflows use their own cache namespace under the shared concurrency group
- 源图片缓存（`web-source-images-v2-vis-*`）只放在 `deploy-web-snapshot` 里、只由发布路径存取，namespace 与其它 job 隔离；
  restore key 是本 run id、以 `web-source-images-v2-` 前缀命中最新缓存，save key 是公开可见图片（`Hidden == false`）的 `relativePath` + `sha256` 哈希（`web-source-images-v2-vis-<hash>`），使仅修改文字/元数据的发布无需重新上传约 41 MB 原图缓存；当 restore 命中的
  key 已等于该可见图哈希 key 时跳过 prune/save（否则只会与已有 key 冲突）。复用的本地图片仍逐个按 D1 快照的 size/sha256 校验、
  不匹配即重下，manifest 之外的旧文件会被删除，绝不信任缓存字节
- 缓存只存公开构建会渲染的图片：save 前按 allowlist（manifest 中所属作品显式 `Hidden: false` 的文件）删掉其余条目。
  save 放在部署之后，因为构建内的冻结快照校验会重新哈希 manifest 里的每个文件，在那之前不能删；部署失败的 run 不写
  缓存。改变缓存内容规则时同时升级 key 前缀，否则旧 revision key 会精确命中而跳过 save
- Astro 优化图产物缓存（`web-astro-assets-v1-<pipeline-hash>-<assets-hash>`）缓存 `apps/web/.astro/assets`：Astro 自身按源图与变换参数哈希命名，不会因 `astro.config.ts` 的 Sharp 参数或 `astro`/`sharp` 版本升级而失效，因此先对这三项算 `pipeline-hash` 隔离缓存；部署后按 `apps/web/dist/_astro/` 实际产出的文件名裁剪 `.astro/assets`（确保已删除或 `Hidden: true` 作品以及废弃宽度的 WebP 不会留在缓存中），并以裁剪后文件名列表哈希作为精确 save key，未变化则跳过 save
- 不要在 `push: master` 上按 `before..sha` 路径 diff 跳过 `web` 或 `admin` 部署：与过期候选跳过机制叠加时，若前一个修改了 web 的提交被紧随其后的仅改 admin 的提交取代，后者按单次 diff 跳过 web 部署会导致前一提交的 web 改动丢失
- `web` 与 `admin` 部署 job 直接依赖 `lint` / `typecheck-build` / `unit-tests`（三者在 `push: master` 上均无条件执行，不受跳过的 `admin-ui` 影响）；不要在未补回 `always() && !cancelled() && needs.build.result == 'success'` 时改回依赖 `build`（否则 GitHub Actions 会因 `admin-ui` 被跳过而传递跳过部署），同时保持 `build`（`Validate & Build`）在 `push: master` 运行以供 `rebuild.yml` 复用校验结果
