CREATE TABLE `db_change_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`table_name` text NOT NULL,
	`status` text NOT NULL,
	`file_name` text,
	`file_sha256` text,
	`summary` text DEFAULT '{}' NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`applied_at` integer,
	`undone_at` integer,
	`undone_by` text,
	`error` text
);
--> statement-breakpoint
CREATE INDEX `db_change_sets_table_idx` ON `db_change_sets` (`table_name`,`created_at`);--> statement-breakpoint
CREATE INDEX `db_change_sets_sha_idx` ON `db_change_sets` (`table_name`,`file_sha256`);--> statement-breakpoint
CREATE TABLE `db_changes` (
	`set_id` text NOT NULL,
	`row_id` text NOT NULL,
	`old_json` text NOT NULL,
	`new_json` text NOT NULL,
	`conflict` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`set_id`, `row_id`),
	FOREIGN KEY (`set_id`) REFERENCES `db_change_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
