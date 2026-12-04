-- Cloudflare D1 schema for os-pawel-sync (incremental delta sync + tombstones)

CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	login TEXT NOT NULL,
	name TEXT,
	avatar_url TEXT,
	sync_seq INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
	user_id TEXT NOT NULL,
	key TEXT NOT NULL,
	data_json TEXT,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER,
	server_seq INTEGER NOT NULL,
	PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_notes_user_seq ON notes (user_id, server_seq);

CREATE TABLE IF NOT EXISTS cards (
	user_id TEXT NOT NULL,
	key TEXT NOT NULL,
	data_json TEXT,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER,
	server_seq INTEGER NOT NULL,
	PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_cards_user_seq ON cards (user_id, server_seq);

CREATE TABLE IF NOT EXISTS revlogs (
	user_id TEXT NOT NULL,
	rev_key TEXT NOT NULL,
	data_json TEXT NOT NULL,
	review_at INTEGER NOT NULL,
	server_seq INTEGER NOT NULL,
	PRIMARY KEY (user_id, rev_key)
);

CREATE INDEX IF NOT EXISTS idx_revlogs_user_seq ON revlogs (user_id, server_seq);

CREATE TABLE IF NOT EXISTS kv (
	user_id TEXT NOT NULL,
	key TEXT NOT NULL,
	data_json TEXT NOT NULL,
	updated_at INTEGER NOT NULL,
	server_seq INTEGER NOT NULL,
	PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_kv_user_seq ON kv (user_id, server_seq);
