# Commission Index

Don't look. Personal use only.

## Workspaces

|                     |                                            |
| ------------------- | ------------------------------------------ |
| `apps/web`          | Astro 7 static site (crystallize.cc)       |
| `apps/admin`        | React 19 + Vite SPA (admin.crystallize.cc) |
| `apps/admin-worker` | Cloudflare Worker — D1/R2 CRUD + admin API |
| `packages/domain`   | Shared types and domain helpers            |

## Dev

```bash
pnpm run dev            # web (4321)
pnpm run dev:admin      # admin worker (8787) + frontend (4174), remote D1/R2
pnpm run preview        # export fact source, clean-build apps/web, then serve dist/ locally
```

## Build

```bash
pnpm run build          # Astro → apps/web/dist/
pnpm run build:admin    # admin SPA (Vite) → apps/admin/dist/; Wrangler bundles the Worker at deploy
pnpm run build:all      # web, then admin
pnpm run typecheck      # TS check all workspaces
```

## Quality

```bash
pnpm run lint           # ESLint, zero warnings
pnpm run lint:fix
pnpm run test
pnpm run test:watch
```

## Setup (fresh machine)

```bash
mise install
pnpm install            # from repo root only
```

## Deploy

```bash
pnpm run deploy:web     # → commission-index-web
pnpm run deploy:admin   # → commission-index-admin
```

Deploys run from GitHub Actions CI — each worker owns its `wrangler.jsonc`.

## 配置位置

全仓共享配置集中在 `config/`（ESLint、Vitest、跨项目 Playwright、TypeScript base），命令由根 `package.json` 显式指定配置。应用专用配置留在各自 workspace；后台 fixture 测试使用 `apps/admin/playwright.ui.config.ts`。Renovate 位于 `.github/renovate.json`。包管理器、mise、Git 与 hooks 需要自动发现的入口保留在根目录。

## License

[MIT + No Capture License (`MITNC-1.1`)](LICENSE) (`LicenseRef-MITNC-1.1`).
