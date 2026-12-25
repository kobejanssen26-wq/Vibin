-- Back-ups (Fase 9): snapshots of the database tables, kept in the database itself in two tables the app never shows to anyone.
-- A snapshot is made of parts: one or more per table, each a gzip'd block of rows sealed with AES-256-GCM under ENCRYPTION_KEY,
-- so what is stored here is useless without that key. See src/worker/lib/backup.ts and docs/backups.md.
CREATE TABLE `backup_parts` (
	`snapshot_id` text NOT NULL,
	`table_name` text NOT NULL,
	`part` integer NOT NULL,
	`rows` integer NOT NULL,
	`sha256` text NOT NULL,
	`data` blob NOT NULL,
	PRIMARY KEY(`snapshot_id`, `table_name`, `part`),
	FOREIGN KEY (`snapshot_id`) REFERENCES `backup_snapshots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `backup_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`uid` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`finished_at` integer,
	`created_by` text,
	`manifest` text,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`error` text,
	`verified_at` integer,
	`verify_ok` integer,
	`note` text
);
--> statement-breakpoint
CREATE INDEX `backup_snapshots_created_idx` ON `backup_snapshots` (`created_at`);--> statement-breakpoint
CREATE INDEX `backup_snapshots_uid_idx` ON `backup_snapshots` (`uid`);