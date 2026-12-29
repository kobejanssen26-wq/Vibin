CREATE TABLE `milestone_seen` (
	`user_id` text NOT NULL,
	`milestone_id` text NOT NULL,
	`seen_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`user_id`, `milestone_id`)
);
--> statement-breakpoint
CREATE TABLE `milestones` (
	`id` text PRIMARY KEY NOT NULL,
	`metric` text NOT NULL,
	`threshold` integer NOT NULL,
	`value` integer NOT NULL,
	`silent` integer DEFAULT 0 NOT NULL,
	`reached_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `milestones_metric_threshold_uq` ON `milestones` (`metric`,`threshold`);--> statement-breakpoint
CREATE INDEX `milestones_reached_idx` ON `milestones` (`reached_at`);