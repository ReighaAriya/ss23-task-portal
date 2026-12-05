PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admin_invitations (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  nim TEXT NOT NULL,
  invited_by_nim TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY (nim) REFERENCES users(nim) ON DELETE CASCADE,
  FOREIGN KEY (invited_by_nim) REFERENCES users(nim) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_invitations_token_hash
  ON admin_invitations(token_hash);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_invitations_pending_nim
  ON admin_invitations(nim)
  WHERE used_at IS NULL AND revoked_at IS NULL;
