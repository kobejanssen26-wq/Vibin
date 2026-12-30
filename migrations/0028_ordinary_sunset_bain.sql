CREATE TABLE `guest_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`email` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `guest_tokens_hash_unq` ON `guest_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `guest_tokens_user_idx` ON `guest_tokens` (`user_id`);--> statement-breakpoint
ALTER TABLE `activity_votes` ADD `via` text;--> statement-breakpoint
ALTER TABLE `date_votes` ADD `via` text;--> statement-breakpoint
ALTER TABLE `group_members` ADD `joined_via` text;--> statement-breakpoint
ALTER TABLE `group_members` ADD `last_via` text;--> statement-breakpoint
ALTER TABLE `group_members` ADD `last_active_at` integer;--> statement-breakpoint
ALTER TABLE `group_members` ADD `first_swipe_at` integer;--> statement-breakpoint
ALTER TABLE `group_members` ADD `counted_at` integer;--> statement-breakpoint
ALTER TABLE `group_members` ADD `done_at` integer;--> statement-breakpoint
ALTER TABLE `group_settings` ADD `expected_members` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `is_guest` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `contact_email` text;--> statement-breakpoint
ALTER TABLE `users` ADD `contact_email_verified_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `converted_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `converted_via` text;