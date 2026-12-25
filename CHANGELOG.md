# Changelog

## [Unreleased]

### Added
- Stripe Elements card checkout via the order orchestrator (Stripe checkout Phase E): a new `src/config/stripe.ts` loads Stripe.js from `VITE_STRIPE_PUBLISHABLE_KEY`, and the checkout page collects card details through Stripe Elements, tokenizes them client-side into a PaymentMethod (`pm_…`), and submits the order through the order orchestrator — raw card data never reaches any backend. When the publishable key is unset, `stripePromise` is `null` and Elements is disabled (no build break). Spec: `docs/plans/` Phase E Stripe Elements checkout via orchestrator.
- `.github/workflows/dependabot-automerge.yml`: auto-merge Dependabot minor/patch version updates and all security updates (any semver, via `alert-lookup`) with `gh pr merge --auto --squash` once required CI checks pass; **non-security** major bumps stay open for review (`dependabot/fetch-metadata` pinned to v2.3.0; `pull_request_target` scoped to `main`, job-level least-privilege permissions, gated on the PR author, no PR-head checkout)
- `.github/dependabot.yml`: Dependabot scheduled version updates for npm packages, Docker base images, and GitHub Actions (weekly; minor/patch grouped, majors separate). Repository-level Dependabot security updates (immediate advisory-triggered PRs) are enabled separately as a repo setting — together they close the first-mile CVE gap so a flagged app dependency opens an update PR that CI builds into a clean image
- `.githooks/pre-push`: pre-push hook to block accidental direct pushes from feature branches to main; bypass with `ALLOW_MAIN_PUSH=1`
- `Dockerfile` / `.github/workflows/ci.yml`: wire `VITE_STRIPE_PUBLISHABLE_KEY` into the image build so Stripe Elements is enabled in the published frontend. Added the build `ARG` and passed it in both CI build-args blocks (build + publish jobs) from the `VITE_STRIPE_PUBLISHABLE_KEY` repository variable — the publishable key (`pk_test_…`) is client-visible by design, so it is a `vars.` value, not a secret. When unset, the build-arg is empty and the frontend falls back to Elements-disabled (no build break).

### Changed
- `nginx.conf`: `/api/products` forwards reads only (`GET`, `HEAD`); the pages never send anything else there.
- Tailwind CSS 3.4 → 4.3 (PostCSS plugin now `@tailwindcss/postcss`; CSS entry `@import "tailwindcss"`; v4 utility renames applied by `@tailwindcss/upgrade`; `autoprefixer` removed). Clears GHSA-rj75-hqrm-r3gf (postcss-selector-parser < 7.1.6). Raises the browser floor to Safari 16.4 / Chrome 111 / Firefox 128.
- `.github/dependabot.yml` — defer breaking/CI-blocking bumps via `ignore` rules (each needs a dedicated migration; minor/patch still flow). **npm: all majors** deferred via `dependency-name: "*"` (`version-update:semver-major`) — a per-package list (`typescript`, `react-oidc-context`, `tailwindcss`, `@typescript-eslint/*`, `eslint`) proved too narrow when a weekly run opened nine framework majors it didn't cover (React 19, react-router-dom 7, zustand 5, oidc-client-ts 3, tailwind-merge 3, lucide-react 1.x, jsdom 30, eslint-plugin-react-hooks 7 — PRs #74–#82); plus `eslint-plugin-react-refresh` minor (0.5.x requires eslint 9). docker: `node` major (stay on LTS 22; nginx minor still flows). github-actions: all majors (review each manually; minor/patch incl. security still flow). Clears the CI-failing/behind major PRs from the backlog until those upgrades are scheduled.
- Upgrade Prettier `^3.1.1` → `^3.9.6` and reformat `src/components/layout/ProtectedRoute.tsx` + `src/types/index.ts` (3.9 collapses short union types onto one line). Pinning the newer formatter and pre-formatting these two files clears the recurring `npm-minor-patch` Dependabot group Lint failure, where the group's Prettier bump reformatted files that were clean under the old version. Issue: `docs/issues/2026-08-02-npm-minor-patch-group-lint-prettier-drift.md`.
- Upgrade Node.js 20 → 22 in CI workflow (all 6 setup-node steps) and Dockerfile build stage
- `.gitignore` — ignore `vite.config.js` so the `tsc -b` build artifact (a transpiled copy of `vite.config.ts`) is never committed; a stale tracked copy would shadow the `.ts` config since Vite resolves `.js` first.
- `k8s/base/deployment.yaml`: add explicit `strategy: RollingUpdate` with `maxSurge: 0` / `maxUnavailable: 1` so rollouts complete on the single-node hostinger cluster instead of wedging with an unschedulable surge pod (previously relied on the Kubernetes default surge)

### Fixed
- Product images now carry a 5-minute Cache-Control so refreshed art reaches the storefront without a CDN purge.
- **Dependabot auto-merges now build an image.** Auto-merge was enabled with `GITHUB_TOKEN`, so the merge
  was made as `github-actions`, and GitHub starts no workflow for that push: dependency and base-image fixes
  reached `main` but no image. Auto-merge is now enabled with a GitHub App installation token
  (`AUTOMERGE_APP_CLIENT_ID` / `AUTOMERGE_APP_PRIVATE_KEY`), whose merge push runs the normal build.
- `nginx.conf` — set `Cache-Control: no-cache` on the SPA document and fallback routes so returning browsers revalidate `index.html` after deploys; add an nginx container check for document security/cache headers and immutable assets.
- `src/pages/LoginCallback.tsx`: a login that never completes no longer leaves the user on an endless "Completing login..." spinner. When Keycloak or its database is briefly unavailable (for example while a node restarts), the token exchange can hang without ever producing a result or an error. After 15 seconds the page now says the login took too long and offers "Try again" (a fresh `signinRedirect()`) and "Return to Home". A `/callback` load with no `code` or `error` (a bookmarked or reloaded callback URL) now goes straight home instead of spinning. Covered by `src/pages/LoginCallback.test.tsx`.
- `.github/workflows/ci.yml` (deploy step): the `publish` job no longer pushes the manifest bump directly to protected `main` (which failed with GH006). It now commits the `k8s/base/kustomization.yaml` image-tag bump to a `ci/frontend-image-sha-<sha>` branch, opens a PR authenticated with the existing shared `PACKAGES_TOKEN`, and enables auto-merge (`--squash --delete-branch`) so it lands once required checks pass. Adds `pull-requests: write` to the job and a loop guard (`!startsWith(github.event.head_commit.message, 'ci(deploy):')`) so the resulting deploy commit does not re-trigger the pipeline. `PACKAGES_TOKEN` already exists in this repo (used across the backend repos for manifest-bump git pushes) so no new secret is needed; it does not bypass branch protection — the deploy PR still passes all required checks before auto-merge. Specs: `docs/plans/frontend-deploy-gh006-pr-flow.md`, `docs/plans/frontend-deploy-reuse-packages-token.md`.
- Checkout contract alignment with the basket service: checkout now collects and validates a shipping address (`street/city/state/postalCode/country`) on a new protected `/checkout` page and sends it as `{ shippingAddress }`, fixing the HTTP 400 the basket returned for the previous empty-body POST. Basket checkout is asynchronous (returns `{ message, cart }`, no `orderId`), so on success the app navigates to the orders list (`/orders`) instead of `/orders/${orderId}` — removing the `/orders/undefined` dead-end. Frontend-only; no backend change. Spec: `docs/plans/checkout-contract-alignment.md`.
- `vite.config.ts` — add `rewrite` to the `/api/cart` dev proxy so `vite dev` rewrites `/api/cart` → `/api/v1/cart`, matching basket-service's Gin `/api/v1` group and the production `nginx.conf` proxy_pass. Previously the dev proxy forwarded `/api/cart` verbatim → basket 404, so the cart page failed only under `vite dev` (production via nginx was already correct). The rewrite anchors on a segment boundary (`/`, `?`, or end) so sibling paths like `/api/cartoon` are not rewritten.

## [0.1.2] - 2026-05-25

### Added
- nginx proxy block (`location ^~ /minio/`) to route browser image requests to MinIO without hardcoded node IPs
- Wire `q` search param through `productService.ts` to `GET /api/products?q=<term>` for full-text search

### Fixed
- `src/services/cartService.ts` — unwrap basket-service response envelope in cart/checkout methods (`getCart`, `addItem`, `updateItem`, `removeItem`, `checkout`) by returning `response.data.data` instead of `response.data`; `clearCart` unchanged (204 No Content); fixes "Failed to add to cart" error where `cart.items.reduce()` threw TypeError because `cart` was the wrapper object `{ success, data }`, not the `Cart` type; adds `Wrapped<T>` type alias for compile-time safety
- `src/services/productService.ts` — fix `pageSize` → `page_size` query param so `GET /api/products?page_size=<n>` returns all product categories (prior hardcoded `pageSize` mismatched backend snake_case, causing only laptops to be returned from the seeding order)
- `src/services/productService.ts` — fix `getProductById` field mapping to recast backend response `{quantity → stock, image_url → imageUrl, created_at → createdAt, updated_at → updatedAt}` so product detail correctly shows stock status and images
- `nginx.conf` — fix `proxy_pass` for `/api/cart` to rewrite to `http://basket-service.shopping-cart-apps.svc.cluster.local:8083/api/v1/cart` (backend Gin group routes are under `/api/v1`; missing the version prefix caused all add-to-cart requests to 404)
- `e2e/cart.spec.ts`, `e2e/orders.spec.ts`, `e2e/products.spec.ts`: resolve OIDC `localStorage` key to match `VITE_KEYCLOAK_URL` — hardcoded `http://localhost:8080` prefix caused all authenticated Playwright tests to fail in CI when `VITE_KEYCLOAK_URL=https://keycloak.3ai-talk.org`
- `src/services/productService.ts`: map backend `{items, total, page_size, pages, image_url, quantity}` response to frontend `PaginatedResponse<Product>` type
- `src/services/orderService.ts`: add `customerId` to query params; wrap plain `Order[]` response in `PaginatedResponse` shape
- `src/hooks/useOrders.ts`: extract Keycloak `sub` as `customerId`; gate query on `!!customerId` — eliminates 400 Bad Request on order fetch before auth
- `.github/workflows/ci.yml` — pass `VITE_KEYCLOAK_URL=http://keycloak.shopping-cart.local` as `build-args` to reusable workflow so the Keycloak URL is baked into the image at build time; update SHA pin to `8c581840` (the infra commit that added `build-args` support)
- `nginx.conf` — replace `http://keycloak.identity.svc.cluster.local:8080` with `http://keycloak.shopping-cart.local` in CSP `connect-src` so browser OIDC requests to Keycloak are not blocked
- Add `nginx-cache` emptyDir volume at `/var/cache/nginx` so nginx (uid 101) can create cache subdirectories at startup; remove erroneous `conf.d` emptyDir that was hiding the packaged nginx config; restore containerPort/probes/targetPort to 8080 + `/health` (consistent with nginx.conf)

## [0.1.1] - 2026-03-21

### Fixed
- Run nginx as non-root (UID 101) on port 8080; fix `CrashLoopBackOff` caused by permission denied on `/var/cache/nginx` and inability to bind port 80 without `CAP_NET_BIND_SERVICE`

### Changed
- Reduce deployment replicas from 2 to 1 for dev/test environment; HPAs not applicable on single-node cluster (will reintroduce in v1.1.0 EKS)

## [0.1.0] - 2026-03-14

### Added
- React 18 + TypeScript + Vite single-page application
- Pages: Home, Products, ProductDetail, Cart, Orders, Login, LoginCallback
- Keycloak OIDC integration (react-keycloak-web)
- Zustand cart store
- React Query for data fetching
- Vitest + React Testing Library unit tests
- Dockerfile (multi-stage, nginx)
- Kubernetes manifests (Deployment, Service, ConfigMap)
- GitHub Actions CI: ESLint + TypeScript check + Vitest + Trivy + ghcr.io push
- Branch protection (1 required review + CI status check)
