CREATE TABLE `catalogue_cleanup_backup` (
	`activity_id` text NOT NULL,
	`batch` text NOT NULL,
	`before_json` text NOT NULL,
	`audit_json` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`activity_id`, `batch`)
);
--> statement-breakpoint
ALTER TABLE `group_settings` ADD `youngest_age` integer;