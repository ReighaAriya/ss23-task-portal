# SS23 Admin Management and Theme Implementation Plan

> **For agentic workers:** Implement task-by-task in this workspace using test-driven development. Each task is verified before moving on.

**Goal:** Add owner-controlled, single-use administrator invitations and browser-persisted Light/Dark appearance to the existing SS23 portal.

**Architecture:** Keep the current React + TypeScript + Vite frontend, Cloudflare Workers API, and D1 database. Add a forward-only D1 invitation migration, server-side owner authorization, one-time activation URLs with tokens in URL fragments, and a small client-side theme provider using CSS custom properties.

**Tech Stack:** React 19, TypeScript, Vite, React Router, Cloudflare Workers, Cloudflare D1, Web Crypto, Node built-in test runner, Python sqlite3 for migration integration tests.

**Spec:** `docs/superpowers/specs/2026-12-04-ss23-admin-management-and-theme-design.md`

## Global Constraints

- Keep `M0403261071` as the immutable primary owner, determined server-side from `env.ADMIN_NIM`.
- Keep additional administrators unable to grant/revoke administrator privileges.
- Use single-use cryptographically random invitation tokens with 24-hour expiry; store only SHA-256 token hashes in D1.
- Revoke additional admins by demoting their existing `users` row to `student`, clearing password metadata, and deleting sessions; preserve student/task rows.
- Do not edit `0001_initial.sql` or `0002_remove_legacy_guide_file_columns.sql`; add only `0003_admin_invitations.sql`.
- Do not change `wrangler.jsonc`, D1 IDs, `ADMIN_NIM`, compatibility date, Worker name, domain, or `PASSWORD_PEPPER`.
- Do not add R2, another storage service, external auth, or npm dependencies.
- Theme choices are exactly `light` and `dark`, stored in `localStorage` under `ss23-theme`; default to `light`.
- Theme must be applied before React renders to avoid a theme flash.
- Preserve existing task CRUD, password KDF (PBKDF2-HMAC-SHA256, 600,000 iterations in browser), HMAC pepper, login throttling, and session cookie behavior.

## Review Focus

- Invitation activation replay/concurrency: a token must activate at most one account; test two activations and a replay.
- Revoked/expired/used invitation handling: activation must fail without changing user role/password; test all invalid states.
- Non-owner direct API calls: additional admins must receive 403 for every administrator-management endpoint; test API routes rather than only hidden UI.
- Revoked admin sessions: an existing session must stop authorizing admin APIs after demotion and session deletion; test old cookie after revocation.
- Theme initialization and persistence: invalid localStorage values fall back to light and valid choices survive reload; test normalization and early document initialization behavior.

---

### Task 1: D1 invitation schema

**Files:**
- Create: `migrations/0003_admin_invitations.sql`
- Test: `tests/admin-migration.test.mjs`

**Interfaces:**
- Produces `admin_invitations(id, token_hash, nim, invited_by_nim, created_at, expires_at, used_at, revoked_at)` with foreign keys to `users(nim)`.
- Produces indexes for token hash lookup and pending invitation lookup; enforce at most one unused, unrevoked invitation per NIM with a partial unique index.

- [x] Write a migration test that applies 0001, 0002, and 0003 to SQLite, preserves seeded users/tasks, and verifies the invitation table/indexes.
- [x] Run the migration test and confirm it fails because 0003 does not exist.
- [x] Implement 0003 only; do not alter previous migrations.
- [x] Run the migration test and full existing test suite.

### Task 2: Worker authentication and invitation APIs

**Files:**
- Modify: `src/worker/index.ts`
- Test: `tests/admin-management.test.mjs`
- Reuse: `src/worker/password.ts`

**Interfaces:**
- `GET /api/admin/login-config?nim=...` returns salt/iterations for any enabled `role='admin'` account, not just `ADMIN_NIM`.
- `GET /api/admin/me` returns `{ admin: { nim, name, isOwner } }`.
- `GET /api/admin/administrators` is owner-only and returns safe admin/invitation summaries.
- `GET /api/admin/students?q=...` is owner-only, requires at least two query characters, and returns at most 20 student matches.
- `POST /api/admin/administrator-invitations` is owner-only and returns one raw activation URL once; database stores only token hash.
- `POST /api/admin/administrator-invitations/preview` validates a token and returns invited student's NIM/name.
- `POST /api/admin/administrator-invitations/activate` atomically consumes an eligible token and promotes exactly one student to admin using the existing password verifier + pepper.
- `DELETE /api/admin/administrator-invitations/:id` revokes an unused invitation; owner-only.
- `DELETE /api/admin/administrators/:nim` demotes only additional admins, clears password fields, revokes invitations, deletes sessions; owner-only and cannot target `ADMIN_NIM`.
- `requireOwner()` authorizes by comparing the authenticated admin NIM to `env.ADMIN_NIM`; UI visibility is not an authorization boundary.

- [x] Add Worker tests for admin login config, owner identity, non-owner 403s, student search, invitation issue/preview/activation, raw-token non-storage, expiry, revocation, replay, owner protection, and session invalidation.
- [x] Run the new tests and confirm expected failures against current Worker behavior.
- [x] Implement owner authorization and role-based login-config lookup.
- [x] Implement invitation list/search/create/preview/activate/revoke and admin demotion endpoints using parameterized SQL and D1 batch semantics.
- [x] Run new Worker tests and full suite; verify old password setup/login/task endpoints still pass.

### Task 3: Frontend API and administrator management experience

**Files:**
- Modify: `src/lib/api.ts`
- Modify: `src/types.ts`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`
- Test: `tests/admin-api-client.test.mjs` (API boundary behavior)

**Interfaces:**
- `Admin` includes `isOwner: boolean`.
- API client adds typed methods for admin list, student search, invitation creation/revocation, and admin revocation.
- `/admin/administrators` displays owner-only management UI.
- `/admin/activate` consumes token from URL fragment, removes it from browser history immediately, previews invitation, and activates with the existing browser PBKDF2 flow.

- [x] Add API-client tests for the new endpoint methods and request payloads.
- [x] Run API-client tests and confirm they fail because methods do not exist.
- [x] Implement API types and methods.
- [x] Implement owner-only navigation, searchable students, one-time copyable activation URL, pending invitation list/revoke, active admin list/revoke with confirmation, and invite activation screen.
- [x] Run API/Worker tests and isolated typechecks; additional-admin owner API authorization is covered. Full React typecheck is blocked by missing installed dependencies in this environment.

### Task 4: Light/Dark theme system

**Files:**
- Create: `src/lib/theme.ts`
- Create: `src/components/ThemeProvider.tsx`
- Modify: `src/main.tsx`
- Modify: `index.html`
- Modify: `src/App.tsx`
- Modify: `src/styles.css`
- Test: `tests/theme.test.mjs`

**Interfaces:**
- `Theme = 'light' | 'dark'`.
- Theme storage key is `ss23-theme`.
- `normalizeTheme(value)` returns `dark` only for the exact supported value; otherwise `light`.
- `ThemeProvider` exposes current theme and setter to every route.
- Theme selector offers explicit Light and Dark options on public, login, setup, activation, dashboard, and administrator-management pages.

- [x] Add tests for theme normalization, storage fallback, persistence, and early theme application.
- [x] Run theme tests and confirm they fail because theme support does not exist.
- [x] Implement theme helpers/provider and pre-React inline initialization.
- [x] Refactor theme-sensitive CSS to design tokens and add dark token values while preserving teal branding and status contrast.
- [x] Add theme selectors to all required screens.
- [x] Run theme tests and full test suite; theme/core TypeScript and TSX syntax checks pass. Full React typecheck/build are blocked because npm dependencies could not be installed in this environment.

### Task 5: Deployment handoff and final verification

**Files:**
- Modify: `README.md`
- Create: `docs/deployment-admin-management-and-theme.md`
- Create: final deployment ZIP from this project (exclude secrets, `node_modules`, `.dev.vars`, and local state).

- [x] Document remote migration command and deployment order; explicitly warn not to rotate `PASSWORD_PEPPER` or overwrite the user's `wrangler.jsonc`.
- [ ] Run `npm test`, `npm run typecheck`, and `npm run build`.
- [x] Apply all migrations to a fresh local SQLite test database and verify existing data preservation for migration 0003.
- [x] Inspect final file list and ensure no R2 bindings, extra dependencies, secrets, or placeholder changes to `wrangler.jsonc` are introduced.
- [x] Package the update patch and document that live Cloudflare migration/deployment remains the user's action.
