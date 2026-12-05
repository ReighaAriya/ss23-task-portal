# SS23 Admin Management and Appearance Themes — Design

## Status

**Design proposal — awaiting user approval.** No application code or database migration for these features has been implemented yet.

## Intent

Extend the existing SS23 task portal with (1) secure, owner-controlled invitations for additional administrators and (2) a user-selectable light/dark appearance. Keep the current React + TypeScript + Vite frontend, Cloudflare Workers API, and Cloudflare D1 database. Do not add Cloudflare R2 or another hosting/storage service.

The original administrator remains the primary owner. Additional administrators can manage assignments but cannot grant/revoke administrator privileges.

## Current implementation findings

- `users` already has `role` constrained to `student` or `admin`.
- `ADMIN_NIM` is currently used as a hard restriction in both `/api/admin/login-config` and initial `/api/admin/setup`; this prevents any other admin from logging in.
- `getAdmin()` already authorizes sessions by looking up a user whose role is `admin`.
- Existing password authentication derives PBKDF2-HMAC-SHA256 (600,000 iterations) in the browser and applies a Worker-only HMAC-SHA256 pepper using `PASSWORD_PEPPER`.
- Existing sessions are stored as token hashes in D1 and expire after eight hours.
- The owner identity is configured as `ADMIN_NIM=M0403261071` in `wrangler.jsonc`.
- The frontend currently has `/`, `/admin`, and `/admin/setup` routes. Admin login/dashboard are combined in `AdminPage`.
- `src/styles.css` is predominantly hard-coded for light appearance, so a complete dark theme requires introducing shared CSS design tokens rather than only changing the page background.

## Goals

### Administrator management

- Keep `M0403261071` as the immutable primary owner, determined server-side from `env.ADMIN_NIM`.
- Permit login for any account whose D1 role is `admin`, while keeping the first-owner setup endpoint restricted to `ADMIN_NIM`.
- Allow only the primary owner to search eligible students, create/revoke invitations, and revoke additional administrators.
- Allow invited students to activate their own administrator account and choose their own password.
- Use single-use, cryptographically random invitation tokens that expire after 24 hours.
- Store only a SHA-256 hash of each invitation token in D1; return the raw token/link once to the owner.
- Revoke an administrator by demoting their existing `users` row back to `student`, clearing their password hash/salt/iteration fields, and deleting their active sessions. Preserve their student record and all task records.
- Keep all administrator-management authorization checks in the Worker; hiding UI controls is not an authorization boundary.

### Appearance

- Provide a clear menu with **Light** and **Dark** choices.
- Apply the selected theme consistently to public pages, admin login, initial owner setup, invitation activation, admin dashboard, and administrator management.
- Persist the choice in the current browser using `localStorage`.
- Default to Light when no preference is saved.
- Avoid a visible light-to-dark flash on page load by applying the saved theme before React renders.
- Do not require a user account or database write for theme preferences.

## Non-goals

- Multiple owner accounts or a configurable owner hierarchy.
- Letting additional admins invite, promote, or revoke administrators.
- Uploading documents to the portal or adding R2.
- Changing task CRUD permissions for existing admins.
- Changing the student roster, task content, deadlines, or existing passwords.
- Synchronizing appearance preferences between browsers/devices.
- Adding a third theme such as system/automatic in this iteration.

## Approaches considered

### Administrator access

1. **Owner-issued invitation links (selected):** the owner selects a student, the Worker creates a one-time 24-hour invitation, and the student creates their own password. This provides a convenient flow without sharing passwords and keeps privilege assignment controlled by the owner.
2. **Manual D1 role edits:** the owner updates `users.role` directly through Wrangler. This is smaller to implement but requires database commands and does not provide an in-product onboarding flow.

### Appearance

1. **CSS design tokens + saved user choice (selected):** refactor theme-sensitive colors to CSS custom properties, set `data-theme` on the document root, and persist `light`/`dark` in `localStorage`. This works across the current custom CSS application without adding dependencies.
2. **OS preference only:** use `prefers-color-scheme`. This cannot reliably satisfy the explicit requirement that users choose a mode in the website and retain that choice.

## Selected design

### 1. Owner identity and role-based login

- `env.ADMIN_NIM` remains the sole primary-owner identifier.
- `GET /api/admin/login-config?nim=...` accepts any NIM that exists in `users` with `role='admin'`, and returns only that account's password salt and iteration count.
- `/api/admin/login` continues to verify the account role and HMAC-peppered verifier as it does today.
- `GET /api/admin/me` returns the authenticated admin plus an `isOwner` boolean calculated by the Worker (`admin.nim === env.ADMIN_NIM`).
- `/api/admin/setup-status` and `/api/admin/setup` remain restricted to the original owner and retain the current `ADMIN_SETUP_TOKEN` bootstrap procedure.
- Every owner-only endpoint checks the authenticated session and compares the authenticated NIM to `env.ADMIN_NIM` on the server.

### 2. D1 invitation records

Add a forward-only migration, `0003_admin_invitations.sql`, without editing migrations already deployed.

Proposed `admin_invitations` columns:

- `id TEXT PRIMARY KEY` — random UUID used by the owner UI for listing/revoking.
- `token_hash TEXT NOT NULL UNIQUE` — SHA-256 of the raw invitation token; never store the raw token.
- `nim TEXT NOT NULL` — invited existing student; foreign key to `users(nim)`.
- `invited_by_nim TEXT NOT NULL` — owner NIM; foreign key to `users(nim)`.
- `created_at TEXT NOT NULL`.
- `expires_at TEXT NOT NULL` — created 24 hours after issue.
- `used_at TEXT` — set on successful activation.
- `revoked_at TEXT` — set when the owner revokes/replaces an invitation.

Add indexes for invitation lookup by token hash and for pending invitations by NIM/status. A new invitation for a student revokes any earlier unused invitation for that same student before inserting the replacement. No student rows are deleted or duplicated.

### 3. Owner-only administrator APIs

- `GET /api/admin/administrators` — owner only; returns active administrators and pending/recent invitations with safe display fields (NIM, name, timestamps, status). Never returns password hashes, salts, token hashes, or raw tokens.
- `GET /api/admin/students?q=...` — owner only; searches existing `role='student'` records by NIM/name, requires a useful query, and returns a small capped result set (maximum 20). No public student directory is added.
- `POST /api/admin/administrator-invitations` — owner only; accepts a student NIM, validates that the student exists and is not already an admin, revokes an older pending invite for that NIM, creates a 32-byte random token, stores only its SHA-256 hash, and returns the raw activation URL exactly once.
- `POST /api/admin/administrator-invitations/preview` — accepts a token in the JSON body; validates its hash, unused/unrevoked state, and expiry, then returns the invited student's display name and NIM for the activation screen.
- `POST /api/admin/administrator-invitations/activate` — accepts the token, password salt, and browser-derived PBKDF2 verifier; validates the invitation and `PASSWORD_PEPPER`; changes the invited user's role from `student` to `admin`, stores the HMAC-peppered verifier and password metadata, and consumes the invitation. The update must be guarded by the invitation's unused/unrevoked/unexpired state and by `users.role='student'` so replay or concurrent requests cannot reset an already activated account.
- `DELETE /api/admin/administrator-invitations/:id` — owner only; revokes an unused invitation.
- `DELETE /api/admin/administrators/:nim` — owner only; rejects attempts to revoke `ADMIN_NIM`, demotes only an additional admin, clears that account's password metadata, revokes any outstanding invitation for the NIM, and deletes all sessions for that NIM.

All mutating routes retain same-origin checks and parameterized SQL. Owner authorization is enforced server-side for every route, including direct API calls.

### 4. Invitation link and activation experience

- Add `/admin/administrators` for owner management and `/admin/activate` for invite activation.
- The invitation link is built from `window.location.origin`, so it automatically uses the current Cloudflare `workers.dev` subdomain or a later custom domain.
- Put the token in the URL fragment (`/admin/activate#<token>`), not a query parameter. URL fragments are not sent in HTTP requests. The activation page reads the fragment, immediately removes it from browser history/address bar, then sends the token in a JSON POST to preview/activate endpoints.
- The owner sees the complete invitation URL once with a copy action. The database stores only the token hash. If the link is lost, the owner revokes/reissues the invitation; the raw token is not recoverable.
- Activation requires a password of at least 12 characters and confirmation, using the existing browser PBKDF2 600,000-iteration function and Worker `PASSWORD_PEPPER` HMAC flow.
- Successful activation consumes the token and directs the new admin to `/admin` to log in with their NIM and newly created password.
- Invalid, expired, revoked, and already-used invitations produce clear non-sensitive messages.

### 5. Admin management UI

- Add an owner-only **Manage Administrators** navigation item in the dashboard.
- Provide a search box for eligible students by NIM/name, an invite action, a one-time copyable activation URL, a list of current admins, and a list of pending invitations with expiry/revoke controls.
- Allow the owner to revoke an additional admin with a confirmation step explaining that their active sessions will be invalidated and their account returned to student role.
- Additional admins can manage assignments as before but do not see owner controls. Direct navigation/API access is still rejected by the Worker.
- On small screens, navigation and theme controls remain reachable; do not rely solely on a desktop sidebar item.

### 6. Theme implementation

- Add a small theme context/provider (no new dependency) initialized from `localStorage` key `ss23-theme`.
- Accepted values are `light` and `dark`; invalid/missing values resolve to `light`.
- Apply `document.documentElement.dataset.theme` before React paints using a small guarded inline initialization in `index.html`; keep React state synchronized when the user selects a theme.
- Add an accessible theme menu with explicit Light and Dark choices to the public header and all admin screens (login/setup/activation/dashboard/admin management).
- Refactor the existing CSS to shared tokens for page background, surface, elevated surface, primary text, muted text, borders, input surfaces, soft accent surfaces, and shadows. Preserve the existing teal brand accent and status colors, adjusting contrast for dark mode.
- Ensure form fields, tables, cards, dialogs, dropdowns, focus rings, links, and empty/loading states remain readable in both themes.
- Theme selection is local to the browser and does not affect other visitors.

## Data and compatibility constraints

- Do not edit `0001_initial.sql` or `0002_remove_legacy_guide_file_columns.sql`; add `0003_admin_invitations.sql` only.
- Do not change `wrangler.jsonc` values, especially the user's existing D1 `database_id`, `ADMIN_NIM`, compatibility date, Worker name, or domain.
- Do not replace or rotate `PASSWORD_PEPPER`.
- Do not require a new Cloudflare secret for normal invitations.
- Do not seed additional admins or modify the 90 existing student rows until the owner issues invitations through the UI.
- Existing admin sessions remain valid after deployment unless that account is revoked. A revoked admin's sessions are deleted immediately.

## Testing and acceptance criteria

### Database

- Applying all migrations to a fresh SQLite/D1-compatible database creates `admin_invitations` and its indexes.
- Applying migration 0003 to a database that already has migrations 0001 and 0002 preserves all users/tasks and does not require reseeding.
- Raw invitation tokens are never stored; only SHA-256 hashes are persisted.

### Authentication and authorization

- The original owner can still log in and access all existing task-management functions.
- An invited student can activate exactly once and then log in with their own NIM/password.
- Any active `role='admin'` account can obtain login config and authenticate; a student cannot.
- A non-owner admin cannot list students, create/revoke invitations, or revoke admins, even when calling APIs directly.
- Only `ADMIN_NIM` can create/revoke admin invitations or revoke additional admins.
- The primary owner cannot be revoked or demoted.
- Expired, revoked, used, malformed, and replayed invitation tokens are rejected.
- Revoking an additional admin demotes them, clears password metadata, and deletes active sessions while preserving their student record.
- Existing password hashing, pepper usage, login rate limiting, session cookie properties, and task CRUD continue to work.

### Appearance

- Theme menu appears on public, login, setup, activation, dashboard, and admin-management screens.
- Selecting Light or Dark updates the whole interface immediately.
- The selected theme persists after refresh and navigation.
- First-time visitors receive Light mode by default.
- No theme flash occurs before React loads.
- Both themes remain readable and responsive on desktop and mobile.

### Build and deployment

- `npm test`, `npm run typecheck`, and `npm run build` pass.
- No R2 binding, storage service, or additional npm dependency is introduced.
- Deployment uses the existing Worker and D1 database. The owner applies migration 0003 remotely before or as part of the documented deployment sequence.
- Actual Cloudflare deployment and browser verification are reported separately from local tests; do not claim live deployment without access to the user's Cloudflare account.

## Decisions left to the builder

- Exact layout details for the invitation table, student search suggestions, and theme menu, while preserving the current visual identity.
- Exact SQL ordering/conditional strategy to ensure invitation activation is one-time under concurrent requests; it must be tested for replay and race conditions.
- Reasonable API error wording and accessible loading/empty states.
