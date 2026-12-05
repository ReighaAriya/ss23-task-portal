PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  nim TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin')),
  password_hash TEXT,
  password_salt TEXT,
  password_iterations INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  course_name TEXT NOT NULL,
  due_date TEXT NOT NULL,
  assignment_type TEXT NOT NULL CHECK (assignment_type IN ('Individu', 'Kelompok')),
  guide_label TEXT,
  guide_url TEXT,
  submission_label TEXT,
  submission_url TEXT,
  guide_file_key TEXT,
  guide_file_name TEXT,
  guide_file_type TEXT,
  guide_file_size INTEGER,
  is_published INTEGER NOT NULL DEFAULT 1 CHECK (is_published IN (0, 1)),
  created_by_nim TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (created_by_nim) REFERENCES users(nim) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  nim TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (nim) REFERENCES users(nim) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key TEXT PRIMARY KEY,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  window_started_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_public_due ON tasks(is_published, due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_course ON tasks(course_name);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
