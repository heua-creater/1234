CREATE TABLE plans (id TEXT PRIMARY KEY, title TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, priority INTEGER NOT NULL, goal TEXT NOT NULL, minutes INTEGER NOT NULL, previous_id TEXT REFERENCES plans(id), improvement TEXT NOT NULL DEFAULT '');
--> statement-breakpoint
CREATE TABLE plan_versions (id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), at TEXT NOT NULL, snapshot TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE tasks (id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id), title TEXT NOT NULL, due TEXT NOT NULL, priority INTEGER NOT NULL, tag TEXT NOT NULL, minutes INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, cycle INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE runs (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), started TEXT NOT NULL, ended TEXT NOT NULL, minutes INTEGER NOT NULL, blocker TEXT NOT NULL, completion_cycle INTEGER);
--> statement-breakpoint
CREATE UNIQUE INDEX completion_per_cycle ON runs(task_id, completion_cycle) WHERE completion_cycle IS NOT NULL;
--> statement-breakpoint
CREATE TABLE reviews (plan_id TEXT PRIMARY KEY REFERENCES plans(id), improvement TEXT NOT NULL, updated_at TEXT NOT NULL);
