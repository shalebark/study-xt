CREATE TABLE pages (id TEXT PRIMARY KEY, parent_id TEXT, section TEXT NOT NULL CHECK (section IN ('student', 'teacher')), title TEXT NOT NULL, content TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE reviews (id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id), status TEXT NOT NULL CHECK (status IN ('marked', 'reviewed')), snapshot TEXT NOT NULL, snapshot_text TEXT NOT NULL, snapshot_hash TEXT NOT NULL, sources TEXT NOT NULL, corrections TEXT NOT NULL DEFAULT '[]', submitted_at INTEGER NOT NULL, completed_at INTEGER, summary TEXT);
--> statement-breakpoint
CREATE INDEX reviews_queue ON reviews(status, submitted_at);
