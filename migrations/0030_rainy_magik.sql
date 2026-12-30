CREATE TABLE `reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`group_id` text NOT NULL,
	`activity_id` text NOT NULL,
	`user_id` text NOT NULL,
	`outcome` text NOT NULL,
	`thumb` text,
	`labels` text DEFAULT '[]' NOT NULL,
	`comment` text,
	`hidden` integer DEFAULT 0 NOT NULL,
	`via` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `groups`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`activity_id`) REFERENCES `activities`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_plan_user_unq` ON `reviews` (`plan_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `reviews_activity_idx` ON `reviews` (`activity_id`);--> statement-breakpoint
CREATE INDEX `reviews_group_idx` ON `reviews` (`group_id`);