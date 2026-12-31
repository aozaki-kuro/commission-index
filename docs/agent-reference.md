# Agent Deep Reference

On-demand technical reference split out from root `AGENTS.md` so always-on prompt context stays lean while every contract and guardrail remains intact.

## Configuration Layout

- `config/` holds shared ESLint, Vitest, cross-workspace Playwright, and TypeScript base configuration. Root scripts pass explicit config paths; workspace `tsconfig.json` files extend the shared base. VS Code ESLint uses `config/eslint.config.ts`; other integrations must pass the same explicit path. In `config/eslint.config.ts`, React lint rules cover `packages/ui/**/*.{ts,tsx}`, `apps/web/**/*.{ts,tsx}`, and `apps/admin/**/*.{ts,tsx}` (leaving `.astro` files to Astro rules), with `react-refresh/only-export-components` disabled for `packages/ui/src/**/*.{ts,tsx}` (which co-exports CVA variant builders, class tokens, and toast managers).
- `apps/admin/playwright.ui.config.ts` owns frontend-only API-fixture tests and matches `*.spec.ts` while excluding `admin-*.spec.ts` screenshot specs owned by cross-workspace Playwright. The cross-workspace admin project matches only `admin-*.spec.ts`, so each spec file has exactly one owning config.
- The web visual server always runs against the committed fixture (`apps/admin-worker/scripts/webVisualFixture.ts`, written to git-ignored `apps/web/generated-fixture/` and selected via `FACT_SOURCE_DIR`); it never reads D1/R2 or `apps/web/generated/`. Web baselines are fixture screenshots: never refresh them from live data. Web visual specs must call `expectFixtureData` (`apps/web/test/visual/fixtureGuard.ts`) before layout checks or screenshots so an orphan real-data server fails loudly. `VISUAL_OFFLINE=1` only skips the admin project (it needs the admin Vite server). Admin visual specs are fixture-backed (`mockAdminApi` in `apps/admin/test/visual/helpers.ts` answers every `/api/admin/**` request; no worker starts). Cross-workspace Playwright uses repository-root paths for servers, snapshots, and output; moving a config must preserve these roots.
- `.github/renovate.json` is the Renovate entry. Vite, Astro, Wrangler, and app-specific settings stay with their workspace; admin design context is `apps/admin/.impeccable.md`.
- Keep discovery-required package, lockfile, workspace, mise, Git, and hook entry files at root. When moving a config, verify test collection and snapshot paths as well as builds.

## Data Flow

1. Admin writes explicit commission ID/date/creator metadata to remote D1 and immutable source-image objects to R2 via `apps/admin-worker`; dates/authors are never encoded in new internal asset keys.
2. `exportWebFactSource.ts` 只读导出 D1/R2 -> `apps/web/generated/*`，不回写生产 metadata；单个 D1 SELECT 读取结构化快照，下载图片必须匹配该快照的 hash/size；每条作品必须有 `source_images` 行，缺失即中止导出。
3. content 与 source-image manifest 的 `meta.revision` 共同标识内容版本，排除 `exportedAt`；Astro 从这份固定输入生成 HTML，无运行时 D1/R2 访问。
4. `exportedAt` 在 D1 快照读取之前采样（不参与 `revision`），因此 admin 能拒绝一份早于发布请求读取的快照。
5. `apps/web/wrangler.jsonc` and `apps/admin-worker/wrangler.jsonc` bind the same D1 database and R2 bucket; the export is read-only because it only runs SELECTs and object gets, not because of the binding.

## Testing & Visual Regression

- Vitest 使用根配置通过两个 project 收集各 workspace 的 `*.test.ts(x)`：`unit`（`packages/*`、`apps/admin-worker`、`apps/web` 与 `apps/admin` 的 `*.test.ts`）开启 `isolate: false` 复用 worker（单测不得泄漏模块级 mock 或全局状态到同进程后续文件）；`ui-tsx`（`packages/ui`、`apps/web` 与 `apps/admin` 的 `*.test.tsx`）保持 `isolate: true`（React 组件/hook 单测存在互相冲突的模块级 `vi.mock()` 与 Portal/DOM 副作用）。默认 Node，需要 DOM 的测试按文件声明 `@vitest-environment jsdom`（`jsdom` 声明在根 `package.json` `devDependencies`），不设置全局 cwd 或加载 matcher 扩展。
- 保留领域规则、API 输入/输出、数据守恒/回滚和异步竞态测试；不以源码字符串、Tailwind 拼写或当前生产数据中的特定记录代替行为断言。
- 不写防御性样板与过度测试：不为纯 re-export、样式/文案映射表、已被 DB/schema 约束排除的不可达分支或“断言 mock 返回刚写死的值”编写用例；不要按单个 helper 拆出仅 1–3 条用例的碎文件，合并到所属模块的行为测试中。
- Playwright 不做 `viewport × theme × motion × action` 笛卡尔积；每条规则只在最严视口验证一次（如 `320px` 验溢出、`1280/2560px` 验多列），保留严格超集用例（如阻断图片加载后再走完裁图）并删除弱化重复项；需复用的额外断言放到 `toHaveScreenshot` 之后，避免污染基线。
- 精简测试不可删丢核心回归面：不能用“cleanup 后事件监听”替代“在途 Promise 在 soft-nav 换页后才 resolve 的竞态测试”，也不能只用空库 `createSQLiteD1()` 替代带存量数据的表升级/回填守恒测试（须保留升级前数据播种与前后行数、约束核对）。
- Worker API/persistence 共用 `apps/admin-worker/test/sqliteD1.ts` 执行真实 SQL 与事务回滚；R2 保留边界 mock。不要用 SQL 字符串匹配再实现一套数据库。
- 异步 DOM 测试使用 `vi.waitFor` 等待可观察结果，不以固定次数的 Promise/timer 循环猜测完成时间；真实布局、滚动和动画交给 Playwright。
- 根配置在每个测试前自动还原 `vi.spyOn` 间谍、`vi.stubGlobal` 与 `vi.stubEnv`，并通过 `config/vitest.setup.ts` 在 `afterEach` 同样清理（防止 `isolate: false` 下末条用例的 stub 泄漏到同 worker 下一个文件的顶层导入），测试里不要手写这些还原；跨用例共享的间谍在 `beforeEach` 中创建，不放在模块顶层或 `beforeAll`。
- 合并测试与 jsdom 常见陷阱：同一文件既 `vi.mock('./sibling')` 又要测真实 `./sibling` 时用 `await vi.importActual(...)`；jsdom 默认无 `HTMLElement.prototype.animate` / `scrollIntoView`，需 `Object.defineProperty` 并在 `afterEach` 清理而非 `vi.spyOn`；mock `ensureHomeSearchEntriesPromise` 返回 `[]` 会把 `externalEntries` 设为非空并屏蔽 DOM 索引，测试 DOM 过滤需返回对应条目或 reject；在已有 `vi.spyOn(window, 'requestAnimationFrame')` 的用例里使用假时钟时必须传 `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`，否则 `vi.useRealTimers()` 后 `vi.restoreAllMocks()` 会把已卸载的假 `requestAnimationFrame` 还原到全局，导致 `isolate: false` 同 worker 后续文件永久挂起。
- Tests depending on `apps/web/generated/*` must guard behind an existence check and lazy import — CI may collect tests before export. Importing `apps/web/data/commissionData.ts` transitively loads `commissionRecords.ts` and reads the snapshot at module evaluation time: mock `@data/commissionRecords` in synthetic unit tests and verify with `FACT_SOURCE_DIR=/tmp/nonexistent pnpm run test`.
- Visual baselines live under `test/visual/`; never replace them with `playwright-report/` or `test-results/` output. Confirm visual deltas on both desktop and mobile before updating snapshots.
- Base UI `ToastRoot` renders `role="dialog"` with `data-slot="toast-root"`; Playwright specs targeting modal dialogs must scope selectors as `[role="dialog"]:not([data-slot="toast-root"])`.
- A change under `apps/admin/src/**`, `apps/admin/test/**`, or `packages/ui/**` must pass `pnpm run test:admin-ui` (CI-enforced) and `pnpm exec playwright test -c config/playwright.config.ts --project admin` (local only; darwin baselines) before merge.

## Dependencies, pnpm & Build Scripts

- Before upgrading all deps to latest, check peer ranges of framework checkers, parsers, and the lint toolchain; upgrade in stages and pin back only packages with a real peer conflict or failing gate.
- Keep TypeScript on 6.x until both `@astrojs/check` and `typescript-eslint` publish TypeScript 7-compatible peer ranges; never bypass the mismatch with peer overrides.
- Keep `@types/node` on the runtime major pinned in `.mise.toml` (`node = "26"`), not npm `latest`. Move the runtime only to an Active LTS line, and bump `.mise.toml`, `node-version` in `.github/actions/setup/action.yml`, and `@types/node` in one change.
- Do not adopt Vite+ (`vite-plus`) or replace ESLint/prettier with oxlint/oxfmt: the 2026-10-11 evaluation found `vp dev/build` unusable with Astro, ~0 gain for admin build/tests, and lint/format losing `.astro`, pnpm-policy, and markdown rules; owner ruled not to switch.
- Keep pnpm workspace policy lint-clean: retain `minimumReleaseAgeExcludePrune: true` and canonical key order/blank lines; target workspaces with `pnpm -C <dir> run <script>`, not `pnpm run --cwd <dir> <script>` (pnpm 11+ incompatible).
- pnpm 12 records the pinned package manager as a separate first YAML document in `pnpm-lock.yaml`; keep it when updating the lockfile and verify with a repeated `pnpm install --frozen-lockfile`.
- `@commission-index/ui` (`packages/ui`) exports raw TypeScript/TSX via explicit subpath exports (no barrel `index.ts`). `apps/admin/src/styles/globals.css` must declare `@source '../../../../packages/ui/src/**/*.{ts,tsx}';` (4 levels up from `apps/admin/src/styles/`) so Tailwind v4 emits shared component utilities (`apps/web` uses pure Afterlight semantic CSS with zero Tailwind or `@commission-index/ui` dependency). Because Vite does not automatically pre-bundle transitive dependencies inside workspace source packages, `apps/admin/vite.config.ts` lists `'@commission-index/ui > <dep>'` entries in `optimizeDeps.include` (`@base-ui/react/*`, `class-variance-authority`, `clsx`, `tailwind-merge`, plus `@tabler/icons-react` and `cropperjs`); update this list whenever `packages/ui` adds a new third-party or `@base-ui/react/*` subpath import to avoid dev-time re-optimization reloads.
- Root build/check scripts are plain pnpm (no task runner). Local `pnpm run lint` uses ESLint `--cache` (`.eslintcache`, git-ignored); CI runs uncached `pnpm run lint:ci`. Web build and `check` run `apps/web`'s `fact-source:export` with `FACT_SOURCE_WRANGLER_CONFIG=../web/wrangler.jsonc`; release (`.github/actions/deploy-web-snapshot`) runs root `web:fact-source:export` (`apps/admin-worker/wrangler.jsonc`) and reuses the snapshot via `FACT_SOURCE_USE_EXISTING_SNAPSHOT=1`. `typecheck` is `pnpm -r run typecheck` followed by `typecheck:tools`.
- A prerequisite owned by one workspace (e.g. `apps/web`'s `fact-source:export`) must stay wired into the script that needs it, not hoisted into a shared recursive task.
- A Cloudflare API `7403` ("account is not valid or is not authorized") from `fact-source:export` with valid local credentials has been transient; retry once before debugging auth.

## Cloudflare Deploy

- No repo-root `wrangler.jsonc` — each Worker owns its config. GitHub Actions CI is the only deploy path; Cloudflare Workers Builds is not used, and Workers receive only the final built artifact.
- Call repo-local `node_modules/.bin/wrangler`; extra runner wrappers have broken `d1 execute --command` argument parsing in Cloudflare Builds.
- 发布只导出一次，将 `meta.revision` 传入 `WEB_BUILD_CACHE_TOKEN`，并设置 `FACT_SOURCE_USE_EXISTING_SNAPSHOT=1`；后续 export 依赖仅校验两份 revision 和本地图片 hash，不再访问远端。
- 不预先 `build:web`；Wrangler custom build 是正式构建入口。工作流允许显式导出和 Astro check，二者必须绑定上述固定快照。
- The public deployment is static-only: `/admin` and `/api/admin/*` must return 404 in production (post-deploy check in `docs/web-architecture.md`).

## Images

- Source images: `apps/web/generated/source-images/*.{jpg,jpeg,png}`.
- 新上传的 R2 `objectKey` 唯一规范为 `source-images/<sha256>-<UUIDv4>.jpg|png`：不含作品名目录，相同字节每次上传仍有独立 UUID。读取把 D1 `source_images.object_key` 当作不透明身份，不按文件名探测桶根；`commissions.file_name` 仍作内部资产键并保留校验/持久化。日期/作者只能从显式字段读取，本地 `relativePath` 以该内部键映射，不能把远端 key 当成本地路径。
- 旧 R2 布局（根 key / 作品目录 key）已清除且**不可回滚**；新代码不得按旧布局推测 key。
- `sourceImageRegistry.ts` resolves a commission's image by integer `id` through the generated manifest only (exact match, no filename/stem fallback); a missing image renders as missing. User-visible identity and search never parse `fileName`.
- Listing widths: inline `<img>` and LCP preload `768/1080/1280` (width 1280; 1080 serves 390px phones at DPR 3, 92vw × 3 ≈ 1077px); sizes `(max-width: 768px) 92vw, 640px`.
- Image resizing in `apps/web/astro.config.ts` uses Sharp with `kernel: 'lanczos3'` and `webp: { quality: 92, smartSubsample: true, effort: 6 }`.
- The registry resolves images only for visible commissions: `Hidden: true` originals are kept out of the module graph by `hidden-source-image-stub` in `apps/web/server/assetsPipelineAstro.ts`.

## Database Migrations (D1)

- 无查询需求不拆表：keyword 暂留在 `commissions` 列中；不引入 EAV 或通用 `owner_type/owner_id` 表。
- 不要在有数据的 D1 上盲目 `migrations apply`；`migrations list` 不能代替检查远端真实 schema。远端命令不属于本地验证。
- 表重建必须验证带数据升级：父表 `DROP TABLE` 可触发子表 `ON DELETE CASCADE`，`defer_foreign_keys` 只延迟检查，不阻止级联动作。空库迁移通过与 `foreign_key_check` 为空均不证明业务数据守恒。
- 迁移前后核对稳定 ID 集、逐行内容摘要、父子关系、索引和自增序列；先确认线上已应用版本，不重跑历史迁移。D1 恢复不会恢复 R2，恢复方案须同时覆盖 R2 对象保留及已读取旧 metadata 的在途导出。
