# Deployment — Admin Management & Light/Dark Theme

This is an additive update for an already deployed SS23 portal.

## Preserve existing Cloudflare configuration

Do not overwrite or regenerate `wrangler.jsonc`. Preserve the existing:

- `database_id` for the current `ss23-db` D1 database
- `ADMIN_NIM` (`M0403261071`)
- Worker name (`ss23-task-portal`)
- compatibility date
- Workers domain/custom domain

Do not rotate or delete `PASSWORD_PEPPER`. No new Cloudflare secret is required for invitations. The one-time `ADMIN_SETUP_TOKEN` is not used by this feature.

## Apply the update

1. Back up the current project folder.
2. Extract the update patch into the existing project root and overwrite matching application files.
3. Confirm `wrangler.jsonc` still contains your actual D1 `database_id` and the settings listed above.
4. Apply the new additive migration to the existing remote database:

   ```powershell
   npx wrangler d1 migrations apply ss23-db --remote
   ```

   Migration `0003_admin_invitations.sql` adds `admin_invitations` and indexes only. It does not update or delete users/tasks and does not require re-seeding.

5. Run tests and deploy:

   ```powershell
   npm test
   npm run typecheck
   npm run deploy
   ```

## Invite an administrator

1. Log in at `/admin` as the primary owner `M0403261071`.
2. Open **Kelola administrator**.
3. Search by student name or NIM (at least two characters).
4. Click **Undang** beside the correct student.
5. Copy the activation URL shown once and send it privately to that student. The token is placed in the URL fragment, expires after 24 hours, and is stored only as a SHA-256 hash in D1.
6. The invited student opens `/admin/activate#TOKEN`, creates a password of at least 12 characters, and then logs in at `/admin` using their own NIM/password.

If the link is lost or expired, revoke the pending invitation or issue a replacement. Issuing a replacement invalidates any earlier pending invitation for that NIM.

## Revoke an administrator

Only the primary owner can revoke an additional administrator. Revocation:

- changes their existing `users.role` from `admin` to `student`
- clears `password_hash`, `password_salt`, and `password_iterations`
- deletes all active sessions for that NIM
- revokes any outstanding invitation for that NIM
- preserves the student row and all task data

The primary owner cannot be revoked through the application.

## Theme selector

The **Tampilan** menu offers **Terang** and **Gelap** on public, login, setup, invitation activation, dashboard, and administrator-management pages. The selection is saved in the current browser under `localStorage` key `ss23-theme`; first-time visitors default to Light. Preferences are not synchronized between browsers/devices.

## Deployment boundary

Local tests do not deploy to Cloudflare. Confirm the migration output and perform a real owner login, invitation creation, invite activation, additional-admin login, revocation, and theme refresh test on the deployed Worker after deployment.
