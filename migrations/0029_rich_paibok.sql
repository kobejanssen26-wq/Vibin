CREATE TABLE `outbox` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`group_id` text,
	`channel` text NOT NULL,
	`kind` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`expires_at` integer,
	`claimed_at` integer,
	`sent_at` integer,
	`skipped_at` integer,
	`skip_reason` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outbox_dedupe_unq` ON `outbox` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `outbox_open_idx` ON `outbox` (`sent_at`,`skipped_at`);--> statement-breakpoint
CREATE INDEX `outbox_user_idx` ON `outbox` (`user_id`,`sent_at`);--> statement-breakpoint
CREATE INDEX `outbox_group_idx` ON `outbox` (`group_id`);--> statement-breakpoint
CREATE TABLE `web_push_subs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `web_push_subs_endpoint_unq` ON `web_push_subs` (`endpoint`);--> statement-breakpoint
CREATE INDEX `web_push_subs_user_idx` ON `web_push_subs` (`user_id`);--> statement-breakpoint
ALTER TABLE `group_settings` ADD `round_size` integer;--> statement-breakpoint
ALTER TABLE `group_settings` ADD `rounds` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `group_settings` ADD `deadline_at` integer;--> statement-breakpoint
ALTER TABLE `group_settings` ADD `majority_wins` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `group_settings` ADD `finale_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `lang` text;