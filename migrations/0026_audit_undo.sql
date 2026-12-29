CREATE TABLE `audit_undo` (
	`audit_id` text PRIMARY KEY NOT NULL,
	`undone_by` text,
	`undone_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`undone_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
